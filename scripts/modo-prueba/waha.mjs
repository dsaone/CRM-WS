// WhatsApp de verdad por QR con WAHA (WhatsApp HTTP API, https://waha.devlike.pro), que corre en
// Docker en este mismo ordenador (lo arranca el CRM: lib/modo-prueba-puente.ts). Es como WhatsApp Web:
// un dispositivo vinculado al móvil. Aquí solo se habla con su API, en 127.0.0.1 y con su clave:
//
//   - la sesión «default»: se crea y se arranca si hace falta, y se reintenta sola si falla;
//   - el QR, por la API (el texto del código, que el CRM pinta), mientras WhatsApp lo pide;
//   - los eventos y confirmaciones, por WebSocket, con reconexión: sin webhooks, así
//     WAHA no tiene que llegar a ningún sitio y no hace falta abrir nada;
//   - enviar texto, «leído», «escribiendo…» y descargar las notas de voz.
//
// El puente decide qué números pueden pasar al CRM según el filtro del panel. Grupos,
// estados, difusiones y canales nunca. Lo que escribes tú desde el móvil vinculado solo cuenta en tu
// chat contigo mismo.
//
// Teléfonos y @lid: WhatsApp da a algunos contactos un número anónimo (…@lid) en vez del teléfono.
// Se resuelve con lo que trae el propio mensaje (GOWS: Info.SenderAlt) o preguntando a WAHA
// (GET /api/default/lids/{lid}). Si WhatsApp no da el teléfono, el mensaje no pasa: sin teléfono no
// se puede mirar la lista de números permitidos. Se avisa en el registro y no se contesta.

import { esLid, idCorto, jidDe, jidIgnorado, nombreDe, telefonoDeJid, unificar } from "./traducir.mjs";

const SESION = "default";
const TIEMPO_API_MS = 15_000;
const TIEMPO_ENVIO_MS = 30_000;
const CADA_QR_MS = 3_000;
const REINTENTO_WAHA_MS = 5_000;
const REINTENTO_WS_MS = [1_000, 2_000, 5_000, 10_000];
/** Un WebSocket que no abre en este tiempo se da por perdido (a veces se queda colgado conectando). */
const TIEMPO_ABRIR_WS_MS = 10_000;
const REINTENTOS_FALLO_MS = [10_000, 30_000, 60_000, 120_000];
const MAXIMO_AUDIO = 25 * 1024 * 1024;
const MAXIMO_PASADOS = 500;
/** Lo que llega con más de un minuto de retraso respecto al arranque del puente no se contesta (historial). */
const MARGEN_INICIO_S = 60;

/** Lo que se le cuenta a la persona según lo que dice WAHA. Textos cortos: los pinta la interfaz. */
export const TEXTOS = {
  sinWaha: "WAHA no contesta. Abre Docker Desktop y espera unos segundos: se reintenta solo.",
  clave: "WAHA no acepta la clave del CRM. Pulsa «Arrancar WAHA» otra vez para rehacerlo.",
  fallo: "WhatsApp no ha podido conectar. Revisa la conexión a internet de este ordenador: se reintenta solo.",
  falloSeguido: "WhatsApp sigue sin conectar. Revisa internet y, si sigue igual, desvincula y escanea el QR otra vez.",
};

/**
 * @param {import("./nucleo.mjs").Eventos} eventos
 * @param {{
 *   url: string,
 *   clave: () => string,
 *   log: (texto: string) => void,
 *   WebSocket?: typeof WebSocket,
 *   reintentos?: { waha?: number, ws?: number[], fallo?: number[], qr?: number, abrirWs?: number },
 * }} o
 */
export async function crearConexionWaha(eventos, o) {
  const base = o.url.replace(/\/+$/, "");
  const ClaseWs = o.WebSocket ?? globalThis.WebSocket;
  const ritmo = {
    waha: o.reintentos?.waha ?? REINTENTO_WAHA_MS,
    ws: o.reintentos?.ws ?? REINTENTO_WS_MS,
    fallo: o.reintentos?.fallo ?? REINTENTOS_FALLO_MS,
    qr: o.reintentos?.qr ?? CADA_QR_MS,
    abrirWs: o.reintentos?.abrirWs ?? TIEMPO_ABRIR_WS_MS,
  };
  const inicio = Math.floor(Date.now() / 1000);

  /** Los mensajes que han pasado al CRM, por su id corto: para el «leído», el «escribiendo…» y las notas de voz. */
  const pasados = new Map();
  /** Lo que ha enviado el CRM, para no leerlo de vuelta en el chat contigo mismo. */
  const enviadosPorMi = new Set();
  /** El chat de cada teléfono (puede ser un @lid): las respuestas van al mismo chat. */
  const chatDe = new Map();
  /** @lid → teléfono, para no preguntar cada vez. */
  const lids = new Map();
  const lidNormalizado = jid => esLid(jid) ? jid.split("@")[0].split(":")[0] + "@lid" : null;
  let mapaPermitidos = { lista: "", hasta: 0, promesa: Promise.resolve(new Map()) };

  function lidsPermitidos() {
    const numeros = [...new Set((eventos.permitidos?.() ?? []).map(unificar))].filter(Boolean);
    const lista = numeros.join(",");
    if (mapaPermitidos.lista === lista && mapaPermitidos.hasta > Date.now()) return mapaPermitidos.promesa;
    const promesa = (async () => {
      const mapa = new Map();
      for (let i = 0; i < numeros.length; i += 5) {
        await Promise.all(numeros.slice(i, i + 5).map(async telefono => {
          const r = await api("GET", `/api/${SESION}/lids/pn/${encodeURIComponent(jidDe(telefono))}`, undefined, 1500).catch(() => null);
          const lid = lidNormalizado(r?.datos?.lid);
          if (lid && unificar(telefonoDeJid(r.datos.pn)) === telefono) mapa.set(lid, telefono);
        }));
      }
      return mapa;
    })();
    mapaPermitidos = { lista, hasta: Date.now() + 60_000, promesa };
    return promesa;
  }

  let parando = false;
  let ws = null;
  let intentosWs = 0;
  let intentosFallo = 0;
  let estadoWaha = null;
  /** Cuántos estados han llegado por el WebSocket: lo que conteste una llamada más lenta no los pisa. */
  let eventosEstado = 0;
  /** @type {{ id?: string, lid?: string } | null} */
  let yo = null;
  const relojes = new Set();

  const esperar = (ms, accion) => {
    const reloj = setTimeout(() => {
      relojes.delete(reloj);
      if (!parando) accion();
    }, ms);
    reloj.unref?.();
    relojes.add(reloj);
    return reloj;
  };

  /** Una llamada a la API de WAHA. Devuelve { status, datos } o lanza si WAHA no contesta. */
  async function api(metodo, ruta, cuerpo, ms = TIEMPO_API_MS) {
    const r = await fetch(`${base}${ruta}`, {
      method: metodo,
      headers: { "X-Api-Key": o.clave(), Accept: "application/json", ...(cuerpo === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
      signal: AbortSignal.timeout(ms),
    });
    const texto = await r.text();
    let datos = null;
    try {
      datos = texto ? JSON.parse(texto) : null;
    } catch {
      datos = texto;
    }
    return { status: r.status, datos };
  }

  /** Una llamada que tiene que salir bien: si no, lanza con lo que diga WAHA. */
  async function apiBien(metodo, ruta, cuerpo, ms) {
    const r = await api(metodo, ruta, cuerpo, ms);
    if (r.status >= 200 && r.status < 300) return r.datos;
    const detalle = typeof r.datos === "object" && r.datos ? (r.datos.message ?? r.datos.error ?? JSON.stringify(r.datos)) : String(r.datos ?? "");
    throw new Error(`WAHA ha respondido ${r.status}${detalle ? `: ${String(detalle).slice(0, 200)}` : ""}`);
  }

  const miNumero = () => telefonoDeJid(yo?.id ?? "");
  const esMiChat = (chat) => !!chat && !!yo && (chat === yo.id || chat === yo.lid || (!!miNumero() && telefonoDeJid(chat) === miNumero()));

  // ---- La sesión ----

  /** Crea la sesión si no existe y la arranca si está parada. Sigue con lo que diga su estado. */
  async function asegurarSesion() {
    if (parando) return;
    const vistos = eventosEstado;
    let r;
    try {
      r = await api("GET", `/api/sessions/${SESION}`);
    } catch {
      eventos.alCambiar({ fase: "error", qr: null, numero: null, error: TEXTOS.sinWaha });
      esperar(ritmo.waha, () => void asegurarSesion());
      return;
    }
    if (r.status === 401 || r.status === 403) {
      eventos.alCambiar({ fase: "error", qr: null, numero: null, error: TEXTOS.clave });
      esperar(ritmo.waha, () => void asegurarSesion());
      return;
    }
    try {
      if (r.status === 404) {
        // Sin webhooks (los eventos van por WebSocket) y sin grupos, estados, difusiones ni canales:
        // WAHA ni los procesa. La sesión queda guardada en su carpeta y sobrevive a los reinicios.
        r = { status: 201, datos: await apiBien("POST", "/api/sessions", { name: SESION, start: true, config: { ignore: { status: true, groups: true, channels: true, broadcast: true } } }) };
      } else if (r.status === 200 && r.datos?.status === "STOPPED") {
        r = { status: 200, datos: await apiBien("POST", `/api/sessions/${SESION}/start`) };
      } else if (r.status !== 200) {
        throw new Error(`WAHA ha respondido ${r.status}`);
      }
    } catch (error) {
      o.log(`No se ha podido arrancar la sesión de WAHA: ${error?.message ?? error}`);
      eventos.alCambiar({ fase: "error", qr: null, numero: null, error: TEXTOS.sinWaha });
      esperar(ritmo.waha, () => void asegurarSesion());
      return;
    }
    // Si mientras tanto ha llegado un estado por el WebSocket, ese es más nuevo.
    if (eventosEstado === vistos) await alEstado(r.datos?.status, r.datos?.me);
  }

  /** Lo que significa cada estado de WAHA para el CRM. */
  async function alEstado(estado, me) {
    if (parando || typeof estado !== "string") return;
    const antes = estadoWaha;
    estadoWaha = estado;
    if (me && typeof me === "object") yo = { id: me.id, lid: me.lid };
    if (estado === "WORKING") {
      intentosFallo = 0;
      if (!yo?.id) {
        const sesion = await api("GET", `/api/sessions/${SESION}`).catch(() => null);
        if (sesion?.datos?.me) yo = { id: sesion.datos.me.id, lid: sesion.datos.me.lid };
      }
      eventos.alCambiar({ fase: "conectado", qr: null, numero: miNumero(), error: null });
      if (antes !== "WORKING") {
        o.log("WhatsApp vinculado por WAHA");
        // Sin quedarse «en línea»: así el móvil sigue avisando de los mensajes como siempre.
        void api("POST", `/api/${SESION}/presence`, { presence: "offline" }).catch(() => undefined);
      }
      return;
    }
    if (estado === "SCAN_QR_CODE") {
      if (antes !== "SCAN_QR_CODE") void pedirQr();
      return;
    }
    if (estado === "STARTING") {
      eventos.alCambiar({ fase: "conectando", qr: null, numero: null, error: null });
      return;
    }
    if (estado === "STOPPED") {
      eventos.alCambiar({ fase: "conectando", qr: null, numero: null, error: null });
      esperar(ritmo.waha, () => void asegurarSesion());
      return;
    }
    if (estado === "FAILED") {
      // Sin internet, WhatsApp caído o el móvil ha quitado el dispositivo: se reinicia la sesión,
      // cada vez más espaciado. Si la sesión ya no vale, al reiniciar sale un QR nuevo.
      const espera = ritmo.fallo[Math.min(intentosFallo, ritmo.fallo.length - 1)];
      eventos.alCambiar({ fase: "error", qr: null, numero: null, error: intentosFallo >= 2 ? TEXTOS.falloSeguido : TEXTOS.fallo });
      if (antes !== "FAILED" || intentosFallo === 0) o.log("WAHA no consigue conectar con WhatsApp: se reintenta solo");
      intentosFallo++;
      esperar(espera, () => {
        if (estadoWaha !== "FAILED") return;
        const vistos = eventosEstado;
        void api("POST", `/api/sessions/${SESION}/restart`).then(
          (r) => (r.status >= 200 && r.status < 300 ? eventosEstado === vistos && alEstado(r.datos?.status, r.datos?.me) : asegurarSesion()),
          () => asegurarSesion(),
        );
      });
    }
  }

  /** El QR, mientras WhatsApp lo pida: cambia cada ~20 s, así que se pide cada pocos segundos. */
  async function pedirQr() {
    if (parando || estadoWaha !== "SCAN_QR_CODE") return;
    try {
      const r = await api("GET", `/api/${SESION}/auth/qr?format=raw`);
      const valor = r.status === 200 && typeof r.datos?.value === "string" ? r.datos.value : null;
      if (valor) eventos.alCambiar({ fase: "qr", qr: valor, numero: null, error: null });
      else if (r.status === 422 && typeof r.datos?.status === "string" && r.datos.status !== "SCAN_QR_CODE") {
        // Ya no está esperando el QR (se ha escaneado o ha fallado): manda lo que diga su estado.
        return void alEstado(r.datos.status);
      }
    } catch {
      // WAHA no contesta: lo dirá el WebSocket o el siguiente intento.
    }
    esperar(ritmo.qr, () => void pedirQr());
  }

  // ---- Los eventos, por WebSocket ----

  function conectarWs() {
    if (parando) return;
    const url = new URL(`${base.replace(/^http/, "ws")}/ws`);
    url.searchParams.set("x-api-key", o.clave());
    url.searchParams.set("session", SESION);
    url.searchParams.append("events", "session.status");
    url.searchParams.append("events", "message.any");
    url.searchParams.append("events", "message.ack");
    let abierto = false;
    try {
      ws = new ClaseWs(url.href);
    } catch {
      esperar(ritmo.ws[Math.min(intentosWs++, ritmo.ws.length - 1)], conectarWs);
      return;
    }
    const este = ws;
    let cerrado = false;
    /** Una sola vez por WebSocket: llegue el cierre o venza el plazo para abrir. */
    const alCerrar = () => {
      if (cerrado) return;
      cerrado = true;
      clearTimeout(plazo);
      relojes.delete(plazo);
      este.onopen = este.onmessage = este.onclose = este.onerror = null;
      if (ws !== este) return;
      ws = null;
      if (parando) return;
      if (!abierto) eventos.alCambiar({ fase: "error", qr: null, numero: null, error: TEXTOS.sinWaha });
      esperar(ritmo.ws[Math.min(intentosWs++, ritmo.ws.length - 1)], conectarWs);
    };
    // Un WebSocket que se queda conectando (WAHA caído a medias) no avisa nunca: se da por perdido.
    const plazo = esperar(ritmo.abrirWs, () => {
      if (abierto) return;
      try {
        este.close();
      } catch {
        // Ya estaba cerrado.
      }
      alCerrar();
    });
    ws.onopen = () => {
      clearTimeout(plazo);
      relojes.delete(plazo);
      abierto = true;
      intentosWs = 0;
      // Lo que haya pasado mientras no había WebSocket se sabe preguntando.
      void asegurarSesion();
    };
    ws.onmessage = (e) => {
      let evento;
      try {
        evento = JSON.parse(typeof e.data === "string" ? e.data : Buffer.from(e.data).toString("utf8"));
      } catch {
        return;
      }
      if (evento?.session && evento.session !== SESION) return;
      if (evento?.event === "session.status") {
        eventosEstado++;
        void alEstado(evento.payload?.status, evento.me ?? evento.payload?.me);
      } else if (evento?.event === "message.ack") void alAcuse(evento.payload);
      else if (evento?.event === "message.any" || evento?.event === "message") void alMensaje(evento.payload, evento.me);
    };
    ws.onclose = alCerrar;
    ws.onerror = () => {
      // Lo cuenta onclose, que llega siempre detrás.
    };
  }

  // ---- Los mensajes ----

  async function alAcuse(m) {
    if (!m || m.fromMe !== true || typeof m.id !== "string") return;
    const [, chat] = m.id.split("_");
    const id = idCorto(m.id);
    if (!id || (!telefonoDeJid(chat) && !esLid(chat))) return;
    const estados = { SERVER: "sent", DEVICE: "delivered", READ: "read", PLAYED: "read" };
    const status = estados[m.ackName] ?? [undefined, "sent", "delivered", "read", "read"][m.ack];
    if (typeof status !== "string") return;
    try {
      const telefono = await telefonoDe({ ...m, from: chat });
      if (telefono && !parando) await eventos.alAcuse?.({ id, status }, telefono);
    } catch {
      o.log("No se pudo registrar una confirmación de WhatsApp");
    }
  }

  /** El teléfono de quien escribe, también si WhatsApp lo da como @lid. */
  async function telefonoDe(m) {
    const chat = m.from;
    const directo = telefonoDeJid(chat);
    if (directo) return directo;
    if (!esLid(chat)) return null;
    const lid = lidNormalizado(chat);
    if (lids.has(lid)) return lids.get(lid);
    const d = m._data ?? {};
    const alternativos = [d.Info?.SenderAlt, d.Info?.ChatAlt, d.key?.remoteJidAlt, d.key?.senderPn, d.Info?.Sender && !esLid(d.Info.Sender) ? d.Info.Sender : null];
    let telefono = alternativos.map((j) => (typeof j === "string" ? telefonoDeJid(j) : null)).find(Boolean) ?? null;
    if (!telefono) {
      const numero = chat.split("@")[0].split(":")[0];
      const r = await api("GET", `/api/${SESION}/lids/${encodeURIComponent(numero)}`).catch(() => null);
      telefono = typeof r?.datos?.pn === "string" ? telefonoDeJid(r.datos.pn) : null;
    }
    if (telefono && unificar(telefono) === unificar(miNumero())) telefono = null;
    if (!telefono) telefono = (await lidsPermitidos()).get(lid) ?? null;
    if (telefono) lids.set(lid, telefono);
    return telefono;
  }

  async function alMensaje(m, me) {
    if (parando || !m || typeof m !== "object") return;
    try {
      if (me && typeof me === "object" && me.id) yo = { id: me.id, lid: me.lid };
      const chat = m.from ?? m.chatId;
      if (jidIgnorado(chat) || m.isGroupStatus) return;
      if (m.from !== chat) m = { ...m, from: chat };
      const id = idCorto(m.id);
      if (!id || enviadosPorMi.has(id)) return;
      if (Number(m.timestamp) > 0 && Number(m.timestamp) < inicio - MARGEN_INICIO_S) return;
      // Lo que escribes tú solo cuenta en tu chat contigo mismo; lo que manda el CRM, nunca.
      if (m.fromMe && (!esMiChat(chat) || m.source === "api")) return;
      eventos.registrar?.("eventos");
      const telefono = m.fromMe ? miNumero() : await telefonoDe(m);
      if (!telefono) {
        eventos.registrar?.("sinNumero");
        if (esLid(chat)) o.log("Ha llegado un mensaje de un contacto sin teléfono visible (@lid): no se puede mirar la lista y no se contesta");
        return;
      }
      const recuerdo = { serializado: m.id, chat, mime: null, media: m.media ?? null };
      const mime = typeof m.media?.mimetype === "string" ? m.media.mimetype : "";
      if (m.hasMedia && /^(audio|image)\//.test(mime)) recuerdo.mime = mime;
      // El audio tiene que estar antes de avisar al CRM: empieza a descargarlo al momento.
      pasados.set(id, recuerdo);
      const pasa = await eventos.alMensaje(m, telefono, nombreDe(m));
      if (pasa) {
        chatDe.set(unificar(telefono), chat);
        // Solo se recuerdan los últimos: los de antes ya están leídos y transcritos.
        if (pasados.size > MAXIMO_PASADOS) pasados.delete(pasados.keys().next().value);
      } else pasados.delete(id);
    } catch (error) {
      o.log(`No se ha podido leer un mensaje del modo prueba: ${error?.message ?? error}`);
    }
  }

  /** El archivo de una nota de voz: de la carpeta de WAHA (la descarga sola al llegar) o pidiéndoselo. */
  async function archivoDe(recuerdo) {
    let url = recuerdo.media?.url;
    if (!url) {
      const ruta = `/api/${SESION}/chats/${encodeURIComponent(recuerdo.chat)}/messages/${encodeURIComponent(recuerdo.serializado)}?downloadMedia=true`;
      const datos = await apiBien("GET", ruta, undefined, TIEMPO_ENVIO_MS);
      url = datos?.media?.url;
    }
    if (typeof url !== "string" || !url) return null;
    // Solo archivos de WAHA, y siempre a su dirección en 127.0.0.1 (la URL trae la que WAHA cree tener).
    const ruta = new URL(url, base);
    if (!ruta.pathname.startsWith("/api/files/")) return null;
    const r = await fetch(`${base}${ruta.pathname}`, { headers: { "X-Api-Key": o.clave() }, signal: AbortSignal.timeout(TIEMPO_ENVIO_MS) });
    if (!r.ok) return null;
    const datos = Buffer.from(await r.arrayBuffer());
    return datos.length > 0 && datos.length <= MAXIMO_AUDIO ? datos : null;
  }

  // Un solo estado global y un indicador por conversación. Las señales se
  // ordenan para que una pausa antigua no cancele otro turno.
  const activos = new Map();
  let cola = Promise.resolve();
  const chatPara = telefono => telefono === miNumero() && yo?.id ? yo.id : (chatDe.get(unificar(telefono)) ?? jidDe(telefono));
  const indicar = (ruta, cuerpo) => api("POST", ruta, cuerpo, 1800).catch(() => undefined);
  const presencia = (presence, chatId) => indicar(`/api/${SESION}/presence`, {presence, chatId});
  function actividad(chatId, estado, turno, ids = []) {
    const anterior = activos.get(chatId);
    if (estado === "paused" && (!anterior || anterior.turno !== turno)) return cola;
    if (anterior) clearTimeout(anterior.reloj);
    if (estado === "paused") activos.delete(chatId);
    else {
      const reloj = setTimeout(() => actividad(chatId, "paused", turno), 12000);
      reloj.unref?.();
      activos.set(chatId, {turno, reloj});
    }
    const primero = !anterior && activos.size === 1;
    cola = cola.then(async () => {
      if (estado === "paused") {
        await indicar("/api/stopTyping", {session: SESION, chatId});
        if (!activos.size) await presencia("offline");
        return;
      }
      if (primero) await presencia("online");
      const messageIds = ids.map(id => pasados.get(id)).filter(m => m?.chat === chatId).map(m => m.serializado);
      if (messageIds.length) await indicar("/api/sendSeen", { session: SESION, chatId, messageIds });
      if (activos.get(chatId)?.turno !== turno) return;
      if (estado === "typing") await indicar("/api/startTyping", { session: SESION, chatId });
      if (estado === "recording") await presencia("recording", chatId);
    }).catch(() => undefined);
    return cola;
  }

  function fin(chatId) {
    const actual = activos.get(chatId);
    if (actual) void actividad(chatId, "paused", actual.turno);
  }

  function recordarEnvio(datos) {
    const id = idCorto(datos?.id) ?? idCorto(datos?.key?.id) ?? `${Date.now()}`;
    enviadosPorMi.add(id);
    if (enviadosPorMi.size > MAXIMO_PASADOS) enviadosPorMi.delete(enviadosPorMi.values().next().value);
    return id;
  }

  conectarWs();

  return {
    flujoAbierto() { return ws?.readyState === 1; },
    recuperar(telefono, mensajes) {
      const numero = unificar(telefono);
      if (!chatDe.has(numero) && mensajes.length) chatDe.set(numero, mensajes.at(-1).chat);
      for (const { id, chat, mime } of mensajes) {
        const corto = idCorto(id);
        if (!pasados.has(corto)) pasados.set(corto, { serializado: id, chat, mime: typeof mime === "string" && /^(audio|image)\//.test(mime) ? mime : null });
      }
      while (pasados.size > MAXIMO_PASADOS) pasados.delete(pasados.keys().next().value);
    },
    actividad(telefono, estado, turno, ids) {
      return actividad(chatPara(telefono), estado, turno, ids);
    },
    async imagen(telefono, file, caption) {
      const chatId = chatPara(telefono);
      const recibo = await apiBien("POST", "/api/sendImage", { session: SESION, chatId, file, caption }, TIEMPO_ENVIO_MS);
      if (!idCorto(recibo?.id) && !idCorto(recibo?.key?.id)) return null;
      const id = recordarEnvio(recibo);
      const serializado = typeof recibo.id === "string" && /^true_/.test(recibo.id)
        ? recibo.id : `true_${chatId}_${id}`;
      pasados.set(id, { serializado, chat: chatId, mime: file.mimetype });
      if (pasados.size > MAXIMO_PASADOS) pasados.delete(pasados.keys().next().value);
      return id;
    },
    async voz(telefono, datos, mime) {
      const chatId = chatPara(telefono);
      const file = { data: datos, mimetype: mime, filename: "voz." + (mime === "audio/mpeg" ? "mp3" : mime.split("/")[1]) };
      try {
        return recordarEnvio(await apiBien("POST", "/api/sendVoice", {session: SESION, chatId, file, convert: true}, TIEMPO_ENVIO_MS));
      } finally { fin(chatId); }
    },
    async enviar(telefono, texto, respondeA) {
      const chatId = chatPara(telefono);
      const mensaje = respondeA ? pasados.get(respondeA) : undefined;
      try {
        const r = await api("POST", "/api/sendText", {session: SESION, chatId, text: texto, linkPreview: false,
          ...(mensaje?.chat === chatId ? { reply_to: mensaje.serializado } : {})}, TIEMPO_ENVIO_MS);
        if (r.status < 200 || r.status >= 300) {
          const rechazoConfirmado = [400, 401, 403, 404, 422, 429].includes(r.status);
          throw Object.assign(new Error("WAHA respondió " + r.status), { rechazoConfirmado });
        }
        if (!idCorto(r.datos?.id) && !idCorto(r.datos?.key?.id)) throw new Error("WAHA respondió sin ID de mensaje");
        return recordarEnvio(r.datos);
      } finally { fin(chatId); }
    },
    async leer(id, escribiendo) {
      const recuerdo = pasados.get(id);
      if (!recuerdo) return;
      if (escribiendo) return actividad(recuerdo.chat, "typing", id, [id]);
      await api("POST", "/api/sendSeen", { session: SESION, chatId: recuerdo.chat, messageIds: [recuerdo.serializado] }).catch(() => undefined);
    },
    mimeDe(id) {
      return pasados.get(id)?.mime ?? null;
    },
    async descargar(id) {
      const recuerdo = pasados.get(id);
      if (!recuerdo?.mime) return null;
      const datos = await archivoDe(recuerdo);
      return datos ? { datos, mime: recuerdo.mime } : null;
    },
    async cerrarSesion() {
      parando = true;
      for (const chat of activos.keys()) fin(chat);
      // Cierra la sesión de verdad (WhatsApp quita el dispositivo de la lista del móvil) y borra
      // sus datos en WAHA. La próxima vez se crea de cero y sale un QR nuevo.
      await api("POST", `/api/sessions/${SESION}/logout`).catch(() => undefined);
      await api("DELETE", `/api/sessions/${SESION}`).catch(() => undefined);
      pasados.clear();
      eventos.alCambiar({ fase: "parado", qr: null, numero: null, error: null });
    },
    async parar() {
      parando = true;
      for (const chat of activos.keys()) fin(chat);
      for (const reloj of relojes) clearTimeout(reloj);
      relojes.clear();
      try {
        ws?.close();
      } catch {
        // Ya estaba cerrado.
      }
    },
  };
}
