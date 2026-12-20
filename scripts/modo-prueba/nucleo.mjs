// El corazón del puente del modo prueba: un servidor HTTP en 127.0.0.1 que hace de «Graph» para el
// CRM (lo poco que usa lib/whatsapp.ts) y que pasa al webhook, firmado, lo que llega por WhatsApp.
// No sabe si detrás hay un WhatsApp de verdad (WAHA en Docker, waha.mjs) o el de mentira de las
// pruebas (falso.mjs): los dos tienen la misma forma.
//
// Si la lista está activa, el puente filtra tanto los mensajes entrantes como los envíos.

import { createServer } from "node:http";
import {
  NO_DISPONIBLE,
  NO_PERMITIDO,
  accionDeGraph,
  autorizado,
  cuerpoWebhook,
  errorGraph,
  estaPermitido,
  firma,
  hostLocal,
  idDeWamid,
  mensajeMeta,
  esLid,
  idCorto,
  telefonoDeJid,
  unificar,
  wamidDe,
} from "./traducir.mjs";

const MAXIMO_CUERPO = 1_000_000;
const TIEMPO_WEBHOOK_MS = 10_000;
const REINTENTO_WEBHOOK_MS = 2_000;

/**
 * @typedef {{ fase: "conectando" | "qr" | "conectado" | "parado" | "error", qr: string | null, numero: string | null, error: string | null }} EstadoPuente
 * @typedef {{
 *   actividad?(telefono: string, estado: string, turno: string, ids: string[]): Promise<void>,
 *   voz?(telefono: string, datos: string, mime: string): Promise<string>,
 *   imagen?(telefono: string, file: object, caption: string): Promise<string | null>,
 *   enviar(telefono: string, texto: string): Promise<string>,
 *   leer(id: string, escribiendo: boolean): Promise<void>,
 *   descargar(id: string): Promise<{ datos: Buffer, mime: string } | null>,
 *   flujoAbierto?(): boolean,
 *   recuperar?(telefono: string, mensajes: { id: string; chat: string; mime?: string }[]): void,
 *   mimeDe(id: string): string | null,
 *   cerrarSesion(): Promise<void>,
 *   parar(): Promise<void>,
 *   control?: { vincular(numero: string): void, entrante(p: { de: string, texto?: string, nombre?: string, audio?: boolean }): Promise<void>, enviados(): unknown[] },
 * }} Conexion
 * @typedef {{
 *   alCambiar(parcial: Partial<EstadoPuente>): void,
 *   registrar?(evento: string): void,
 *   permitidos?(): string[],
 *   alAcuse?(acuse: { id: string, status: string }, telefono: string): Promise<void>,
 *   alMensaje(m: any, telefono: string | null, nombre: string): Promise<boolean>,
 * }} Eventos
 */

/**
 * Arranca el puente. `leerConfig` lee cada vez el secreto y la lista de números permitidos: si el
 * CRM cambia la lista, vale para el siguiente mensaje sin reiniciar nada.
 *
 * @param {{
 *   puerto: number,
 *   origenPublico?: string,
 *   urlWebhook: string,
 *   leerConfig: () => { secreto: string, permitidos: string[], limitarNumeros?: boolean } | null,
 *   crearConexion: (eventos: Eventos) => Promise<Conexion>,
 *   log: (texto: string) => void,
 *   alParar?: () => void,
 * }} o
 */
export async function arrancarNucleo(o) {
  /** @type {EstadoPuente} */
  const estado = { fase: "conectando", qr: null, numero: null, error: null };
  const secreto = () => o.leerConfig()?.secreto ?? "";
  const permitidos = () => o.leerConfig()?.permitidos ?? [];
  function admiteNumero(telefono) {
    const c = o.leerConfig();
    if (!c) return false;
    if (c.limitarNumeros === false) return typeof telefono === "string" && /^\d{6,15}$/.test(telefono);
    return estaPermitido(telefono, c.permitidos);
  }
  const recepcion = { eventos: 0, sinNumero: 0, fueraDeLista: 0, sinContenido: 0, aceptados: 0, rechazados: 0, sinAlta: 0, ultimo: null };
  function registrar(evento) {
    if (Object.hasOwn(recepcion, evento) && evento !== "ultimo") recepcion[evento]++;
    recepcion.ultimo = evento;
  }

  const enviarAlWebhook = (cuerpo) => fetch(o.urlWebhook, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": firma(cuerpo, secreto()) },
    body: cuerpo,
    signal: AbortSignal.timeout(TIEMPO_WEBHOOK_MS),
  });

  async function pasarAlWebhook(telefono, nombre, mensaje) {
    const cuerpo = JSON.stringify(cuerpoWebhook(telefono, nombre, mensaje));
    const enviar = async () => {
      const respuesta = await enviarAlWebhook(cuerpo);
      if (respuesta.status >= 500) throw new Error("El CRM aún no puede guardar el mensaje");
      return respuesta;
    };
    try {
      const r = await enviar().catch(async () => {
        // El CRM puede estar arrancando: un segundo intento antes de darlo por perdido.
        await new Promise((resolver) => setTimeout(resolver, REINTENTO_WEBHOOK_MS));
        return enviar();
      });
      if (!r.ok) o.log(`El CRM ha respondido ${r.status} a un mensaje de WhatsApp por QR`);
      if (r.ok && r.headers.get("X-CRM-Mensajes-Aceptados") === "0") return "sinAlta";
      return r.ok ? "aceptados" : "rechazados";
    } catch {
      o.log("El CRM no contesta: se ha perdido un mensaje de WhatsApp por QR. Escríbelo otra vez en un momento.");
      return "rechazados";
    }
  }

  /** @type {Eventos} */
  const eventos = {
    alCambiar(parcial) {
      Object.assign(estado, parcial);
    },
    registrar,
    permitidos,
    async alAcuse({ id, status }, telefono) {
      if (!admiteNumero(telefono)) return;
      const cuerpo = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: wamidDe(id), status }] } }] }] });
      // Un acuse puede llegar antes de que se guarde el mensaje enviado. Reintentar
      // el acuse solo actualiza su estado y jamás vuelve a enviar el mensaje.
      for (const espera of [0, 500, 1500, 4000]) {
        if (espera) await new Promise(resolve => setTimeout(resolve, espera));
        if (!admiteNumero(telefono)) return;
        const r = await enviarAlWebhook(cuerpo).catch(() => null);
        if (r && r.status < 500 && r.status !== 409) return;
      }
    },
    async alMensaje(m, telefono, nombre) {
      if (!admiteNumero(telefono)) {
        registrar("fueraDeLista");
        return false;
      }
      const mensaje = mensajeMeta(m, telefono);
      if (!mensaje) {
        registrar("sinContenido");
        return false;
      }
      const mime = mensaje.audio?.mime_type ?? mensaje.image?.mime_type;
      const waha = { id: m.id, chat: m.from, cuenta: estado.numero, ...(mime ? { mime } : {}) };
      const aceptado = await pasarAlWebhook(telefono, nombre, { ...mensaje, waha });
      registrar(aceptado);
      // Un duplicado ya admitido puede volver a traer el audio que el puente necesita.
      return aceptado !== "rechazados";
    },
  };

  const conexion = await o.crearConexion(eventos);

  const rechazo = (mensaje) => ({ error: { ...errorGraph(mensaje).error, rechazoConfirmado: true } });

  /** @returns {Promise<[number, unknown]>} */
  async function atenderGraph(cuerpo) {
    const accion = accionDeGraph(cuerpo);
    if (accion.tipo === "plantilla") return [400, errorGraph(NO_DISPONIBLE)];
    if (accion.tipo === "no-valida") return [400, errorGraph("WhatsApp por QR (WAHA) no sabe enviar ese mensaje")];
    if (estado.fase !== "conectado") return [503, rechazo("WhatsApp no está vinculado: escanea el QR en Ajustes → Conexiones")];
    if (accion.tipo === "leido") {
      const id = idDeWamid(accion.wamid);
      if (id) await conexion.leer(id, accion.escribiendo).catch(() => undefined);
      return [200, { success: true }];
    }
    if (!admiteNumero(accion.to)) {
      o.log("Bloqueado un envío a un número que no está en la lista de números permitidos");
      return [403, rechazo(NO_PERMITIDO)];
    }
    let id;
    try {
      id = await conexion.enviar(accion.to, accion.texto, accion.respondeA);
    } catch (error) {
      if (error?.rechazoConfirmado) return [422, rechazo("WAHA rechazó el mensaje antes de aceptar el envío")];
      return [502, errorGraph("WAHA no confirmó el envío")];
    }
    return [200, { messaging_product: "whatsapp", contacts: [{ input: accion.to, wa_id: accion.to }], messages: [{ id: wamidDe(id) }] }];
  }

  const servidor = createServer(async (req, res) => {
    const json = (status, cuerpo) => {
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(cuerpo));
    };
    const leerCuerpo = async (maximo = MAXIMO_CUERPO) => {
      let texto = "";
      for await (const trozo of req) {
        texto += trozo;
        if (texto.length > maximo) throw new Error("demasiado grande");
      }
      try {
        return texto ? JSON.parse(texto) : {};
      } catch {
        return null;
      }
    };

    try {
      if (!hostLocal(req.headers.host)) return json(404, errorGraph("No encontrado"));
      if (!autorizado(req.headers.authorization, secreto())) return json(401, errorGraph("Sin permiso"));
      const ruta = (req.url ?? "/").split("?")[0];

      if (req.method === "GET" && ruta === "/estado") return json(200, estado);
      if (req.method === "GET" && ruta === "/diagnostico") {
        return json(200, { fase: estado.fase, flujoAbierto: conexion.flujoAbierto?.() ?? null, permitidos: permitidos().length, recepcion });
      }

      if (req.method === "POST" && ruta === "/graph/recuperar") {
        const d = await leerCuerpo();
        if (!d || !admiteNumero(d.telefono) || !Array.isArray(d.mensajes)) return json(403, errorGraph(NO_PERMITIDO));
        if (estado.fase !== "conectado") return json(503, errorGraph("Sin conexión"));
        for (const m of d.mensajes) {
          const telefono = telefonoDeJid(m?.chat);
          if (!idCorto(m?.id) || m.id.length > 256 || !(esLid(m.chat) || (telefono && unificar(telefono) === unificar(d.telefono)))) return json(400, {});
          if (m.cuenta && unificar(m.cuenta) !== unificar(estado.numero)) return json(409, {});
        }
        conexion.recuperar?.(d.telefono, d.mensajes);
        return json(200, { ok: true });
      }

      if (req.method === "POST" && ruta === "/graph/imagen") {
        const d = await leerCuerpo(3_350_000);
        if (!d || !admiteNumero(d.telefono)) return json(403, errorGraph(NO_PERMITIDO));
        if (estado.fase !== "conectado") return json(503, errorGraph("Sin conexión"));
        if (!conexion.imagen || !["image/jpeg","image/png","image/webp"].includes(d.mime) ||
            typeof d.caption !== "string" || d.caption.length > 1000) return json(400, {});
        const formato = d.mime === "image/jpeg" ? "jpg" : d.mime.split("/")[1];
        const file = { mimetype: d.mime, filename: "articulo." + formato };
        if (typeof d.url === "string" && o.origenPublico) {
          const u = new URL(d.url);
          if (u.origin !== o.origenPublico || u.pathname !== "/api/foto-articulo" || u.username || u.password) return json(400, {});
          file.url = u.href;
        } else if (typeof d.datos === "string" && /^[A-Za-z0-9+/]+=*$/.test(d.datos)) {
          file.data = d.datos;
        } else return json(400, {});
        const id = await conexion.imagen(d.telefono, file, d.caption);
        return id ? json(200, { id: wamidDe(id) }) : json(502, errorGraph("WAHA no confirmó la imagen"));
      }

      if (req.method === "POST" && (ruta === "/graph/actividad" || ruta === "/graph/voz")) {
        const d = await leerCuerpo();
        if (!d || typeof d.telefono !== "string" || !/^\d{6,16}$/.test(d.telefono) || !admiteNumero(d.telefono)) return json(403, errorGraph(NO_PERMITIDO));
        if (estado.fase !== "conectado") return json(503, errorGraph("Sin conexión"));
        if (ruta === "/graph/actividad") {
          if (!["abrir","typing","recording","paused"].includes(d.estado) || typeof d.turno !== "string" || d.turno.length > 80) return json(400, {});
          const ids = Array.isArray(d.ids) ? d.ids.slice(-50).map(idDeWamid).filter(Boolean) : [];
          await conexion.actividad?.(d.telefono, d.estado, d.turno, ids);
          return json(200, {ok:true});
        }
        if (!conexion.voz || !["audio/webm","audio/ogg","audio/mp4","audio/mpeg"].includes(d.mime) || typeof d.datos !== "string" || !/^[A-Za-z0-9+/]+=*$/.test(d.datos)) return json(400, {});
        const id = await conexion.voz(d.telefono, d.datos, d.mime).catch(() => null);
        return id ? json(200, { id: wamidDe(id) }) : json(502, errorGraph("WAHA no confirmó el audio"));
      }

      if (req.method === "POST" && /^\/graph\/[^/]+\/messages$/.test(ruta)) {
        const cuerpo = await leerCuerpo();
        const [status, respuesta] = await atenderGraph(cuerpo).catch((error) => [500, errorGraph(`No se ha podido enviar: ${error?.message ?? error}`)]);
        return json(status, respuesta);
      }

      // Notas de voz, en los dos pasos de Meta: primero la URL del archivo y luego el archivo. Las
      // fotos y demás no se descargan: el CRM solo las anota («(foto)»).
      const media = req.method === "GET" && ruta.match(/^\/graph\/([^/]+)$/);
      if (media) {
        const mime = conexion.mimeDe(media[1]);
        if (!mime) return json(404, errorGraph("El archivo no está disponible en el puente"));
        const host = req.headers.host;
        return json(200, { url: `http://${host}/archivo/${encodeURIComponent(media[1])}`, mime_type: mime });
      }
      const archivo = req.method === "GET" && ruta.match(/^\/archivo\/([^/]+)$/);
      if (archivo) {
        const descargado = await conexion.descargar(decodeURIComponent(archivo[1])).catch(() => null);
        if (!descargado) return json(502, errorGraph("No se ha podido descargar el archivo"));
        res.writeHead(200, { "Content-Type": descargado.mime, "Cache-Control": "no-store" });
        return res.end(descargado.datos);
      }

      if (req.method === "POST" && ruta === "/desvincular") {
        await conexion.cerrarSesion().catch((error) => o.log(`No se ha podido cerrar la sesión en el móvil: ${error?.message ?? error}`));
        Object.assign(estado, { fase: "parado", qr: null, numero: null, error: null });
        return json(200, { ok: true });
      }

      if (req.method === "POST" && ruta === "/parar") {
        json(200, { ok: true });
        o.alParar?.();
        return;
      }

      // Solo con el WhatsApp de mentira de las pruebas (falso.mjs): nunca existe con WAHA.
      if (conexion.control) {
        if (req.method === "POST" && ruta === "/falso/vincular") {
          const cuerpo = await leerCuerpo();
          conexion.control.vincular(String(cuerpo?.numero ?? ""));
          return json(200, { ok: true });
        }
        if (req.method === "POST" && ruta === "/falso/entrante") {
          const cuerpo = await leerCuerpo();
          await conexion.control.entrante({ de: String(cuerpo?.de ?? ""), texto: cuerpo?.texto, nombre: cuerpo?.nombre, audio: cuerpo?.audio === true });
          return json(200, { ok: true });
        }
        if (req.method === "GET" && ruta === "/falso/enviados") return json(200, { enviados: conexion.control.enviados() });
      }

      return json(404, errorGraph("No encontrado"));
    } catch (error) {
      return json(500, errorGraph(`Error de WhatsApp por QR: ${error?.message ?? error}`));
    }
  });

  await new Promise((resolver, rechazar) => {
    servidor.once("error", rechazar);
    servidor.listen(o.puerto, "127.0.0.1", () => {
      servidor.off("error", rechazar);
      resolver(undefined);
    });
  });

  const direccion = servidor.address();
  return {
    puerto: typeof direccion === "object" && direccion ? direccion.port : o.puerto,
    estado: () => ({ ...estado }),
    async cerrar() {
      await conexion.parar().catch(() => undefined);
      await new Promise((resolver) => servidor.close(() => resolver(undefined)));
    },
  };
}
