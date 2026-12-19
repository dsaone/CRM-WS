// El modo prueba traduce entre WhatsApp vinculado con un QR (lo que cuenta WAHA) y la forma de la API
// de Meta que ya entiende el CRM. Todo lo de aquí es puro: sin red, sin disco y sin WAHA, para que
// las pruebas lo cubran entero (lib/modo-prueba.test.ts).

import { createHmac, timingSafeEqual } from "node:crypto";

/** Lo que dice el puente cuando el CRM pide algo que necesita los mensajes aprobados de Meta. */
export const NO_DISPONIBLE = "No disponible con WhatsApp por QR (WAHA)";
export const NO_PERMITIDO = "Ese número no está en la lista de números permitidos";

/** Igual que unificarTelefono (lib/regional.ts): los móviles de México llegan como 521… y se guardan sin el 1. */
export function unificar(telefono) {
  const digitos = String(telefono ?? "").replace(/\D/g, "");
  return /^521\d{10}$/.test(digitos) ? `52${digitos.slice(3)}` : digitos;
}

/** Si un teléfono está en la lista de números permitidos. Una lista vacía no deja pasar a nadie. */
export function estaPermitido(telefono, permitidos) {
  const t = unificar(telefono);
  if (!t || !Array.isArray(permitidos)) return false;
  return permitidos.some((p) => unificar(p) === t);
}

/** Chats que nunca se miran: grupos, difusiones, estados y canales. */
export function jidIgnorado(jid) {
  return typeof jid !== "string" || !jid || /@(g\.us|broadcast|newsletter)$/.test(jid);
}

/**
 * El teléfono de un id de WhatsApp: «34600111222@c.us» (WAHA), «34600111222:5@s.whatsapp.net»
 * (dentro de los mensajes) → «34600111222». Un @lid no es un teléfono: null.
 */
export function telefonoDeJid(jid) {
  if (typeof jid !== "string") return null;
  const m = jid.match(/^(\d{6,15})(?::\d+)?@(s\.whatsapp\.net|c\.us)$/);
  return m ? m[1] : null;
}

/** Si un id es un @lid: el número anónimo que WhatsApp da a algunos contactos en vez del teléfono. */
export function esLid(jid) {
  return typeof jid === "string" && /^\d+(?::\d+)?@lid$/.test(jid);
}

/** El chat al que se escribe un teléfono, con el formato de WAHA. */
export function jidDe(telefono) {
  return `${unificar(telefono)}@c.us`;
}

const PREFIJO_WAMID = "wamid.prueba.";

/** El id de Meta («wamid…») de un mensaje de WhatsApp, y al revés. */
export function wamidDe(id) {
  return `${PREFIJO_WAMID}${id}`;
}
export function idDeWamid(wamid) {
  return typeof wamid === "string" && wamid.startsWith(PREFIJO_WAMID) ? wamid.slice(PREFIJO_WAMID.length) : null;
}

/**
 * El id corto de un mensaje de WAHA: «false_34600111222@c.us_3EB0A1» → «3EB0A1». Es el que viaja
 * dentro del wamid y en la ruta de las notas de voz, así que solo lleva letras y cifras. null si no hay.
 */
export function idCorto(idWaha) {
  if (typeof idWaha !== "string" || !idWaha) return null;
  const partes = idWaha.split("_");
  const id = (partes.length >= 3 ? partes[2] : partes[partes.length - 1]).replace(/[^A-Za-z0-9]/g, "");
  return id ? id.slice(0, 128) : null;
}

/** Los envoltorios que WhatsApp pone a algunos mensajes (temporales, de una sola vez, documentos con texto). */
const ENVOLTORIOS = ["ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension", "documentWithCaptionMessage"];

/** El contenido de verdad de un mensaje, sin envoltorios. */
export function contenidoDe(mensaje) {
  let m = mensaje && typeof mensaje === "object" ? mensaje : null;
  for (let vuelta = 0; vuelta < 5 && m; vuelta++) {
    const envoltorio = ENVOLTORIOS.find((clave) => m[clave]?.message);
    if (!envoltorio) break;
    m = m[envoltorio].message;
  }
  return m;
}

/** Cada tipo de WhatsApp con su tipo de Meta; null = no es un mensaje del cliente (se ignora). */
const TIPOS = {
  conversation: "text",
  extendedTextMessage: "text",
  audioMessage: "audio",
  imageMessage: "image",
  videoMessage: "video",
  ptvMessage: "video",
  documentMessage: "document",
  stickerMessage: "sticker",
  locationMessage: "location",
  liveLocationMessage: "location",
  contactMessage: "contacts",
  contactsArrayMessage: "contacts",
  reactionMessage: null,
  protocolMessage: null,
  pollUpdateMessage: null,
  editedMessage: null,
  senderKeyDistributionMessage: null,
  messageContextInfo: null,
};

/**
 * El mensaje de WhatsApp que lleva dentro el de WAHA, si lo lleva: GOWS lo da en `_data.Message` y
 * NOWEB en `_data.message`, con los mismos nombres de campo. WEBJS no: ahí se usan los campos de WAHA.
 */
function protoDe(m) {
  const datos = m?._data;
  if (!datos || typeof datos !== "object") return null;
  const proto = datos.Message ?? datos.message;
  return proto && typeof proto === "object" && !Array.isArray(proto) ? contenidoDe(proto) : null;
}

/** Un campo de un objeto de WhatsApp sin mirar mayúsculas (GOWS escribe «PTT»; los demás, «ptt»). */
function campo(objeto, nombre) {
  if (!objeto || typeof objeto !== "object") return undefined;
  if (nombre in objeto) return objeto[nombre];
  const clave = Object.keys(objeto).find((k) => k.toLowerCase() === nombre.toLowerCase());
  return clave ? objeto[clave] : undefined;
}

/** El tipo de Meta de un mensaje sin proto (WEBJS): por lo que WAHA ya ha sacado. */
function tipoPorWaha(m) {
  const mime = typeof m.media?.mimetype === "string" ? m.media.mimetype : "";
  if (m.hasMedia) {
    if (mime.startsWith("audio/")) return "audio";
    if (mime === "image/webp") return "sticker";
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return "video";
    return "document";
  }
  if (m.location) return "location";
  if (Array.isArray(m.vCards) && m.vCards.length > 0) return "contacts";
  if (typeof m.body === "string" && m.body.trim()) return "text";
  return "unsupported";
}

/** Los segundos de un mensaje de WAHA (vienen en segundos; si llegaran en milisegundos, se pasan). */
function segundosDe(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return Math.floor(Date.now() / 1000);
  return Math.floor(n > 1e12 ? n / 1000 : n);
}

/** El nombre con el que se presenta quien escribe, según el motor de WAHA. */
export function nombreDe(m) {
  const d = m?._data ?? {};
  const nombre = d.Info?.PushName ?? d.pushName ?? d.notifyName ?? d._data?.notifyName;
  return typeof nombre === "string" && nombre.trim() ? nombre.trim() : "Cliente";
}

/**
 * Un mensaje de WAHA (el `payload` del evento «message») con la forma de un mensaje de Meta
 * (value.messages[]). `telefono` ya viene resuelto: los @lid los resuelve el puente. null = no se pasa.
 */
export function mensajeMeta(m, telefono) {
  const id = idCorto(m?.id);
  if (!m || !id || !telefono) return null;
  const proto = protoDe(m);
  let tipo;
  const claves = proto ? Object.keys(proto).filter((k) => proto[k] !== null && proto[k] !== undefined) : [];
  const util = claves.find((k) => TIPOS[k]);
  if (util) tipo = TIPOS[util];
  // Solo claves de control (reacciones, ediciones, avisos de protocolo): no es un mensaje del cliente.
  else if (claves.some((k) => k in TIPOS)) tipo = null;
  else tipo = claves.length > 0 ? "unsupported" : tipoPorWaha(m);
  if (tipo === null) return null;
  const base = { from: unificar(telefono), id: wamidDe(id), timestamp: String(segundosDe(m.timestamp)) };
  if (tipo === "text") {
    const texto = proto ? (proto.conversation ?? proto.extendedTextMessage?.text ?? m.body ?? "") : (m.body ?? "");
    if (typeof texto !== "string" || !texto.trim()) return null;
    return { ...base, type: "text", text: { body: texto } };
  }
  if (tipo === "audio") {
    const audio = proto?.audioMessage ?? {};
    const mimeProto = campo(audio, "mimetype");
    const mime = typeof mimeProto === "string" && mimeProto ? mimeProto : typeof m.media?.mimetype === "string" && m.media.mimetype ? m.media.mimetype : "audio/ogg";
    const ptt = campo(audio, "ptt");
    return { ...base, type: "audio", audio: { id, mime_type: mime, voice: ptt === undefined ? /opus/.test(mime) : !!ptt } };
  }
  if (tipo === "image") {
    const imagen = proto?.imageMessage ?? {};
    return { ...base, type: "image", image: { id, caption: imagen.caption ?? m.body ?? "", mime_type: campo(imagen, "mimetype") ?? m.media?.mimetype ?? "image/jpeg" } };
  }
  if (tipo === "location") return { ...base, type: "location", location: {} };
  if (tipo === "unsupported") return { ...base, type: "unsupported" };
  return { ...base, type: tipo, [tipo]: { id } };
}

/** El aviso que manda Meta al webhook por cada mensaje, con un solo mensaje dentro. */
export function cuerpoWebhook(telefono, nombre, mensaje) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "modo-prueba",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "", phone_number_id: "modo-prueba" },
              contacts: [{ wa_id: unificar(telefono), profile: { name: typeof nombre === "string" && nombre.trim() ? nombre.trim().slice(0, 60) : "Cliente" } }],
              messages: [mensaje],
            },
          },
        ],
      },
    ],
  };
}

/** La cabecera X-Hub-Signature-256 de un cuerpo, como la calcula Meta. */
export function firma(cuerpo, secreto) {
  return `sha256=${createHmac("sha256", secreto).update(cuerpo).digest("hex")}`;
}

/** «Bearer <secreto>» en tiempo constante. */
export function autorizado(cabecera, secreto) {
  if (typeof cabecera !== "string" || !secreto) return false;
  const esperada = Buffer.from(`Bearer ${secreto}`);
  const recibida = Buffer.from(cabecera);
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
}

/**
 * Lo que el CRM pide al «Graph» del puente (lib/whatsapp.ts): enviar un texto, marcar como leído
 * (con «escribiendo…» o sin él) o una plantilla, que en el modo prueba no existe.
 */
export function accionDeGraph(cuerpo) {
  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo)) return { tipo: "no-valida" };
  if (cuerpo.status === "read") {
    if (typeof cuerpo.message_id !== "string" || !cuerpo.message_id) return { tipo: "no-valida" };
    return { tipo: "leido", wamid: cuerpo.message_id, escribiendo: !!cuerpo.typing_indicator };
  }
  if (cuerpo.type === "template") return { tipo: "plantilla" };
  if (cuerpo.type === "text") {
    const to = unificar(cuerpo.to);
    const texto = cuerpo.text?.body;
    if (!to || typeof texto !== "string" || !texto) return { tipo: "no-valida" };
    const respondeA = idDeWamid(cuerpo.context?.message_id);
    return { tipo: "texto", to, texto, ...(respondeA ? { respondeA } : {}) };
  }
  return { tipo: "no-valida" };
}

/** Un error con la forma de los de Meta, para que lib/whatsapp.ts lo cuente igual que los suyos. */
export function errorGraph(mensaje, codigo) {
  return { error: { message: mensaje, type: "ModoPrueba", ...(typeof codigo === "number" ? { code: codigo } : {}) } };
}

/** Solo se contesta a quien llama a 127.0.0.1 o localhost por su nombre: una web no puede usar el puente. */
export function hostLocal(host) {
  if (typeof host !== "string") return false;
  const nombre = host.trim().toLowerCase().replace(/:\d+$/, "");
  return nombre === "127.0.0.1" || nombre === "localhost" || nombre === "[::1]";
}
