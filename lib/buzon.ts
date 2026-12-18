import { leerModoPrueba } from "./modo-prueba";
import { randomUUID } from "node:crypto";
import { registrarMensaje } from "./bd";
import { logError } from "./log";
import type { Entrante, Lote } from "./tipos";

// Junta los mensajes seguidos de un número y cancela lo que se estaba contestando si entra otro.
// Solo guarda lo pasajero: los datos están en la base de datos. Vive en globalThis porque Next puede
// cargar este módulo varias veces, una por cada ruta, y todas tienen que ver el mismo buzón.

const SILENCIO_MS = 1_500;
// El puente identifica sus mensajes con este prefijo, incluso al usar @lid.
const silencioQr = () => (leerModoPrueba()?.pausaSegundos ?? 4) * 1000;
const MENSAJE_VIEJO_MS = 120_000;

export interface Ejecucion {
  controlador: AbortController;
  /** Ya se ha empezado a enviar: un mensaje nuevo no puede cancelarla. */
  enviando: boolean;
}

export type Procesador = (lote: Lote, ejecucion: Ejecucion) => Promise<void>;

interface Hilo {
  /** Mensajes de este número que aún no se han contestado. */
  acumulado: Entrante[];
  temporizador?: ReturnType<typeof setTimeout>;
  ejecucion?: Ejecucion;
}

class Buzon {
  hilos = new Map<string, Hilo>();
  // Map conserva el turno original si el mismo cliente añade otro mensaje.
  // Solo se retira una entrada al empezar su atención o borrar la conversación.
  private pendientes = new Map<string, Procesador>();
  private ocupado = false;
  /** Los mensajes entran de uno en uno: mientras se apunta uno en la base de datos, el siguiente espera. */
  entrada: Promise<unknown> = Promise.resolve();
  /** Cambia con cada reinicio: lo que estaba entrando en ese momento ya no cuenta. */
  generacion = 0;

  /** Devuelve false si es un duplicado o un reintento antiguo de Meta. */
  recibir(mensaje: Entrante, procesar: Procesador): Promise<boolean> {
    const generacion = this.generacion;
    const turno = this.entrada.then(() => this.admitir(mensaje, procesar, generacion));
    this.entrada = turno.catch(() => {});
    return turno;
  }

  private async admitir(mensaje: Entrante, procesar: Procesador, generacion: number): Promise<boolean> {
    if (!(await registrarMensaje(mensaje.wamid))) return false;
    if (generacion !== this.generacion) return false;
    if (Date.now() - mensaje.ts > MENSAJE_VIEJO_MS) return false;

    const { telefono } = mensaje;
    const hilo = this.hilos.get(telefono) ?? { acumulado: [] };
    this.hilos.set(telefono, hilo);
    hilo.acumulado.push(mensaje);

    // Si aún no se ha contestado, se cancela y se rehace con todos los mensajes juntos.
    if (hilo.ejecucion && !hilo.ejecucion.enviando) hilo.ejecucion.controlador.abort();

    this.pendientes.set(telefono, procesar);
    clearTimeout(hilo.temporizador);
    const espera = mensaje.wamid.startsWith("wamid.prueba.") ? silencioQr() : SILENCIO_MS;
    hilo.temporizador = setTimeout(() => {
      hilo.temporizador = undefined;
      this.atenderSiguiente();
    }, espera);
    return true;
  }

  /** Un turno por chat listo. Quien todavía escribe conserva su sitio sin bloquear al resto. */
  private atenderSiguiente(): void {
    if (this.ocupado) return;
    for (const [telefono, procesar] of this.pendientes) {
      const hilo = this.hilos.get(telefono);
      if (!hilo || hilo.temporizador !== undefined) continue;
      this.pendientes.delete(telefono);
      const lote: Lote = { loteId: randomUUID(), telefono, mensajes: [...hilo.acumulado] };
      const ejecucion: Ejecucion = { controlador: new AbortController(), enviando: false };
      hilo.ejecucion = ejecucion;
      this.ocupado = true;
      void this.ejecutar(lote, ejecucion, hilo, procesar);
      return;
    }
  }

  private async ejecutar(lote: Lote, ejecucion: Ejecucion, hilo: Hilo, procesar: Procesador) {
    try {
      await procesar(lote, ejecucion);
    } catch (error) {
      logError("al procesar un lote", error);
    } finally {
      if (this.hilos.get(lote.telefono) === hilo && !hilo.acumulado.length) this.hilos.delete(lote.telefono);
      this.ocupado = false;
      this.atenderSiguiente();
    }
  }

  /** Marca el punto sin retorno: lo que lleva este lote ya está contestado. */
  empezarEnvio(ejecucion: Ejecucion, lote: Lote): void {
    ejecucion.enviando = true;
    const hilo = this.hilos.get(lote.telefono);
    if (!hilo || hilo.ejecucion !== ejecucion) return;
    const contestados = new Set(lote.mensajes.map((m) => m.wamid));
    hilo.acumulado = hilo.acumulado.filter((m) => !contestados.has(m.wamid));
  }

  /**
   * Alguien del equipo coge la conversación desde el panel. Si el asistente le estaba contestando y
   * aún no ha enviado nada, se cancela, y esos mensajes se vuelven a procesar: se guardan y, como ya
   * los lleva una persona, no se contestan.
   */
  tomarControl(telefono: string, procesar: Procesador): void {
    const hilo = this.hilos.get(telefono);
    if (!hilo?.acumulado.length) return;
    if (hilo.ejecucion && !hilo.ejecucion.enviando) hilo.ejecucion.controlador.abort();
    clearTimeout(hilo.temporizador);
    hilo.temporizador = undefined;
    this.pendientes.set(telefono, procesar);
    this.atenderSiguiente();
  }

  /**
   * Se borran los datos de un cliente (RGPD): lo que quedaba por contestar de ese número se tira
   * sin procesarlo, porque procesarlo volvería a crear el lead y a guardar sus mensajes. A
   * diferencia de tomarControl, no se cierra un lote nuevo. Lo que ya se está enviando no se puede
   * deshacer: se deja terminar, y lo que intente guardar después no encuentra el lead y no hace nada.
   * Los demás números no se tocan.
   */
  olvidar(telefono: string): void {
    const hilo = this.hilos.get(telefono);
    if (!hilo) return;
    clearTimeout(hilo.temporizador);
    if (hilo.ejecucion && !hilo.ejecucion.enviando) hilo.ejecucion.controlador.abort();
    this.pendientes.delete(telefono);
    this.hilos.delete(telefono);
  }

  reiniciar(): void {
    this.generacion++;
    for (const hilo of this.hilos.values()) {
      clearTimeout(hilo.temporizador);
      hilo.ejecucion?.controlador.abort();
    }
    this.pendientes.clear();
    this.hilos.clear();
  }
}

const global_ = globalThis as unknown as { __buzon?: Buzon };

export const buzon = (global_.__buzon ??= new Buzon());
