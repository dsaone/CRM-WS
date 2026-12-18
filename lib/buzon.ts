import { leerModoPrueba } from "./modo-prueba";
import { randomUUID } from "node:crypto";
import { borrarPendientesDe, guardarPendiente, leerPendientes, registrarMensaje, retirarPendientes } from "./bd";
import { logError } from "./log";
import type { Entrante, Lote } from "./tipos";

// Junta los mensajes seguidos de un número y cancela lo que se estaba contestando si entra otro.
// Los turnos pendientes viven en la base de datos. El consumidor vive en globalThis porque Next puede
// cargar este módulo varias veces, una por cada ruta, y todas tienen que ver el mismo buzón.

const SILENCIO_MS = 1_500;
// El puente identifica sus mensajes con este prefijo, incluso al usar @lid.
const silencioQr = () => (leerModoPrueba()?.pausaSegundos ?? 4) * 1000;
const MENSAJE_VIEJO_MS = 120_000;
const REINTENTO_MS = 15_000;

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
  procesadorRecuperado?: Procesador;
}

export class Buzon {
  hilos = new Map<string, Hilo>();
  // Map conserva el turno original si el mismo cliente añade otro mensaje.
  // Solo se retira una entrada al empezar su atención o borrar la conversación.
  private pendientes = new Map<string, Procesador>();
  private ocupado = false;
  /** Los mensajes entran de uno en uno: mientras se apunta uno en la base de datos, el siguiente espera. */
  entrada: Promise<unknown> = Promise.resolve();
  /** Cambia con cada reinicio: lo que estaba entrando en ese momento ya no cuenta. */
  generacion = 0;

  private recuperado = false;
  private procesadorRecuperado?: Procesador;

  private enOrden<T>(operacion: () => Promise<T>): Promise<T> {
    const turno = this.entrada.then(operacion);
    this.entrada = turno.catch(() => {});
    return turno;
  }

  recuperar(procesar: Procesador): Promise<void> {
    this.procesadorRecuperado = procesar;
    return this.enOrden(() => this.cargar(procesar));
  }

  private async cargar(procesar: Procesador): Promise<void> {
    if (this.recuperado) return;
    const generacion = this.generacion;
    const pendientes = await leerPendientes();
    if (generacion !== this.generacion) return;
    for (const { mensaje, listoEn } of pendientes) this.encolar(mensaje, procesar, listoEn, true);
    this.recuperado = true;
    this.atenderSiguiente();
  }

  /** Devuelve false si es un duplicado o un reintento antiguo de Meta. */
  recibir(mensaje: Entrante, procesar: Procesador): Promise<boolean> {
    const generacion = this.generacion;
    return this.enOrden(() => this.admitir(mensaje, procesar, generacion));
  }

  private async admitir(mensaje: Entrante, procesar: Procesador, generacion: number): Promise<boolean> {
    if (this.procesadorRecuperado) await this.cargar(this.procesadorRecuperado);
    if (generacion !== this.generacion) return false;
    if (!Number.isFinite(mensaje.ts) || Date.now() - mensaje.ts > MENSAJE_VIEJO_MS) {
      await registrarMensaje(mensaje.wamid);
      return false;
    }
    const espera = mensaje.wamid.startsWith("wamid.prueba.") ? silencioQr() : SILENCIO_MS;
    const listoEn = Date.now() + espera;
    if (!(await guardarPendiente(mensaje, listoEn)) || generacion !== this.generacion) return false;
    this.encolar(mensaje, procesar, listoEn);
    return true;
  }

  private encolar(mensaje: Entrante, procesar: Procesador, listoEn: number, recuperado = false): void {
    const { telefono } = mensaje;
    const hilo = this.hilos.get(telefono) ?? { acumulado: [] };
    this.hilos.set(telefono, hilo);
    hilo.acumulado.push(mensaje);
    if (recuperado) hilo.procesadorRecuperado = procesar;

    // Si aún no se ha contestado, se cancela y se rehace con todos los mensajes juntos.
    if (hilo.ejecucion && !hilo.ejecucion.enviando) hilo.ejecucion.controlador.abort();

    this.pendientes.set(telefono, hilo.procesadorRecuperado ?? procesar);
    const espera = Math.max(0, listoEn - Date.now());
    if (recuperado && !espera) {
      clearTimeout(hilo.temporizador);
      hilo.temporizador = undefined;
    } else {
      this.programar(hilo, espera);
    }
  }

  private programar(hilo: Hilo, espera: number): void {
    clearTimeout(hilo.temporizador);
    hilo.temporizador = setTimeout(() => {
      hilo.temporizador = undefined;
      this.atenderSiguiente();
    }, espera);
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
      if (!ejecucion.enviando && !ejecucion.controlador.signal.aborted && this.hilos.get(lote.telefono) === hilo) {
        this.pendientes.set(lote.telefono, procesar);
        this.programar(hilo, REINTENTO_MS);
      }
    } finally {
      if (this.hilos.get(lote.telefono) === hilo && !hilo.acumulado.length) this.hilos.delete(lote.telefono);
      this.ocupado = false;
      this.atenderSiguiente();
    }
  }

  /** Retira el turno antes de enviar. Ante un corte con envío incierto no se duplica la respuesta. */
  async empezarEnvio(ejecucion: Ejecucion, lote: Lote): Promise<boolean> {
    if (ejecucion.controlador.signal.aborted) return false;
    ejecucion.enviando = true;
    const ids = lote.mensajes.map((m) => m.wamid);
    try {
      await retirarPendientes(ids);
    } catch (error) {
      ejecucion.enviando = false;
      throw error;
    }
    const hilo = this.hilos.get(lote.telefono);
    if (hilo?.ejecucion === ejecucion) {
      hilo.procesadorRecuperado = undefined;
      const contestados = new Set(ids);
      hilo.acumulado = hilo.acumulado.filter((m) => !contestados.has(m.wamid));
      if (!hilo.acumulado.length) this.pendientes.delete(lote.telefono);
    }
    return !ejecucion.controlador.signal.aborted;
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
    this.pendientes.set(telefono, hilo.procesadorRecuperado ?? procesar);
    this.atenderSiguiente();
  }

  /**
   * Se borran los datos de un cliente (RGPD): lo que quedaba por contestar de ese número se tira
   * sin procesarlo, porque procesarlo volvería a crear el lead y a guardar sus mensajes. A
   * diferencia de tomarControl, no se cierra un lote nuevo. Lo que ya se está enviando no se puede
   * deshacer: se deja terminar, y lo que intente guardar después no encuentra el lead y no hace nada.
   * Los demás números no se tocan.
   */
  olvidar(telefono: string): Promise<void> {
    this.descartar(telefono);
    return this.enOrden(async () => {
      this.descartar(telefono);
      await borrarPendientesDe(telefono);
    });
  }

  private descartar(telefono: string): void {
    const hilo = this.hilos.get(telefono);
    if (!hilo) return;
    clearTimeout(hilo.temporizador);
    if (hilo.ejecucion && !hilo.ejecucion.enviando) hilo.ejecucion.controlador.abort();
    this.pendientes.delete(telefono);
    this.hilos.delete(telefono);
  }

  reiniciar(trabajo?: () => Promise<void>): Promise<void> {
    this.vaciar();
    return this.enOrden(async () => {
      if (trabajo) await trabajo();
      this.recuperado = false;
    });
  }

  private vaciar(): void {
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
