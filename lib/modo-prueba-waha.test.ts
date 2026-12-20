import { createServer, type Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { arrancarNucleo } from "../scripts/modo-prueba/nucleo.mjs";
import { firma } from "../scripts/modo-prueba/traducir.mjs";
import { TEXTOS, crearConexionWaha } from "../scripts/modo-prueba/waha.mjs";
import { arrancarWahaFalso } from "../scripts/modo-prueba/waha-falso.mjs";

// El puente con WAHA de verdad por dentro (waha.mjs), contra el WAHA de mentira: la sesión, el QR,
// los eventos por WebSocket, los mensajes que entran al webhook del CRM y las respuestas que salen
// por sendText. Sin Docker ni WhatsApp.
//
// Contra un WAHA de verdad (sin red de WhatsApp: crear la sesión, sus estados y FAILED), con
// WAHA_REAL_URL=http://127.0.0.1:3100 WAHA_REAL_CLAVE=… pnpm exec vitest run lib/modo-prueba-waha.test.ts

const SECRETO = "s".repeat(40);
const CLAVE = "clave-de-waha-de-prueba";
const CLIENTE = "34612345678";
const MOVIL = "34600000001";

const esperarA = async <T,>(mirar: () => T | null | undefined | false | Promise<T | null | undefined | false>, ms = 3_000): Promise<T> => {
  const hasta = Date.now() + ms;
  for (;;) {
    const valor = await mirar();
    if (valor) return valor;
    if (Date.now() > hasta) throw new Error("No ha llegado a tiempo");
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe("el puente con WAHA (contra un WAHA de mentira)", () => {
  let waha: Awaited<ReturnType<typeof arrancarWahaFalso>>;
  let webhook: Server;
  let recibidos: { cuerpo: string; firma: string | undefined }[];
  let permitidos: string[];
  let limitarNumeros: boolean;
  let registro: string[];
  let responderWebhook: (cuerpo: string) => number;
  let puente: Awaited<ReturnType<typeof arrancarNucleo>>;

  beforeEach(async () => {
    recibidos = [];
    registro = [];
    responderWebhook = () => 200;
    permitidos = [CLIENTE];
    limitarNumeros = true;
    waha = await arrancarWahaFalso({ clave: CLAVE });
    webhook = createServer((req, res) => {
      let cuerpo = "";
      req.on("data", (t) => (cuerpo += t));
      req.on("end", () => {
        recibidos.push({ cuerpo, firma: req.headers["x-hub-signature-256"] as string | undefined });
        res.statusCode = responderWebhook(cuerpo);
        res.end("OK");
      });
    });
    await new Promise<void>((r) => webhook.listen(0, "127.0.0.1", () => r()));
    puente = await arrancarNucleo({
      puerto: 0,
      origenPublico: "https://crm.example",
      urlWebhook: `http://127.0.0.1:${(webhook.address() as { port: number }).port}/webhook`,
      leerConfig: () => ({ secreto: SECRETO, permitidos, limitarNumeros }),
      crearConexion: (eventos) =>
        crearConexionWaha(eventos, { url: waha.url, clave: () => CLAVE, log: (t) => registro.push(t), reintentos: { waha: 50, ws: [50], fallo: [50], qr: 50, abrirWs: 300 } }),
      log: (t) => registro.push(t),
    });
  });

  afterEach(async () => {
    await puente.cerrar();
    await waha.cerrar();
    await new Promise((r) => webhook.close(r));
  });

  const pedir = async (ruta: string, cuerpo?: unknown) =>
    fetch(`http://127.0.0.1:${puente.puerto}${ruta}`, {
      method: cuerpo === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${SECRETO}` },
      ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
    });
  const estado = async () => (await pedir("/estado")).json();
  const llamadasA = (ruta: string) => waha.llamadas.filter((l) => l.ruta === ruta);

  /** Un mensaje como los de WAHA con GOWS. */
  const entrante = (de: string, texto: string, extra: Record<string, unknown> = {}) => {
    const chat = de.includes("@") ? de : `${de}@c.us`;
    const id = `3EB0${Math.random().toString(16).slice(2, 10).toUpperCase()}`;
    const payload = {
      id: `false_${chat}_${id}`,
      timestamp: Math.floor(Date.now() / 1000),
      from: chat,
      fromMe: false,
      body: texto,
      hasMedia: false,
      media: null,
      _data: { Info: { Chat: chat, Sender: chat, ID: id, PushName: "Laura" }, Message: { conversation: texto } },
      ...extra,
    };
    waha.entrante(payload);
    return { id, payload };
  };

  /** Hasta «Conectado»: crea la sesión, saca el QR y el móvil lo escanea. */
  async function vincular(lid?: string) {
    await esperarA(async () => (await estado()).fase === "qr");
    waha.vincular(MOVIL, lid);
    await esperarA(async () => (await estado()).fase === "conectado");
  }

  it("lee en lote y limpia solo el turno que termina, sin desconectar otros chats", async () => {
    await vincular();
    const a = entrante(CLIENTE,"Hola"), b = entrante(CLIENTE,"¿Cómo estás?");
    await esperarA(()=>recibidos.length===2);
    const actividad = (estado:string,turno:string,telefono=CLIENTE,ids:string[]=[]) => pedir("/graph/actividad",{telefono,estado,turno,ids});
    const otro = "34600111222";
    expect((await actividad("typing","x",otro)).status).toBe(403);
    permitidos.push(otro);
    await actividad("typing","bot",CLIENTE,[a.id,b.id].map(x=>"wamid.prueba."+x));
    expect(llamadasA("/api/sendSeen").at(-1)?.cuerpo).toMatchObject({messageIds:[a.payload.id,b.payload.id]});
    await actividad("recording","operador",otro);
    expect(llamadasA("/api/default/presence").at(-1)?.cuerpo).toMatchObject({presence:"recording",chatId:otro+"@c.us"});
    await actividad("paused","antiguo");
    expect(llamadasA("/api/stopTyping")).toHaveLength(0);
    await actividad("paused","bot");
    expect(llamadasA("/api/stopTyping")).toHaveLength(1);
    expect(llamadasA("/api/default/presence").at(-1)?.cuerpo).not.toMatchObject({presence:"offline"});
    await actividad("paused","operador",otro);
    expect(llamadasA("/api/default/presence").at(-1)?.cuerpo).toMatchObject({presence:"offline"});
  });

  it("envía una nota únicamente a un número permitido y nunca como texto", async () => {
    await vincular();
    const voz = {datos:"GkXfo0FCQ0RFRg==",mime:"audio/webm",telefono:CLIENTE};
    expect((await pedir("/graph/voz",{...voz,telefono:"34600111222"})).status).toBe(403);
    expect((await pedir("/graph/voz",voz)).status).toBe(200);
    expect(llamadasA("/api/sendVoice")).toHaveLength(1);
    expect(llamadasA("/api/sendVoice")[0].cuerpo).toMatchObject({chatId:CLIENTE+"@c.us",convert:true,file:{data:voz.datos}});
    expect((await pedir("/graph/voz", { ...voz, datos: "SUQz", mime: "audio/mpeg" })).status).toBe(200);
    expect(llamadasA("/api/sendVoice").at(-1)?.cuerpo).toMatchObject({
      chatId: CLIENTE + "@c.us", convert: true, file: { data: "SUQz", mimetype: "audio/mpeg", filename: "voz.mp3" },
    });
    expect(llamadasA("/api/sendText")).toHaveLength(0);
  });

  it("crea la sesión «default» sin webhooks, escucha por WebSocket y saca el QR (que va cambiando)", async () => {
    const conQr = await esperarA(async () => {
      const e = await estado();
      return e.fase === "qr" ? e : null;
    });
    expect(conQr).toEqual({ fase: "qr", qr: "2@falso-qr-1", numero: null, error: null });
    const creada = llamadasA("/api/sessions").find((l) => l.metodo === "POST")!;
    expect(creada.cuerpo).toMatchObject({ name: "default", start: true, config: { ignore: { status: true, groups: true, channels: true, broadcast: true } } });
    expect(JSON.stringify(creada.cuerpo)).not.toContain("webhooks");
    expect(waha.llamadas.every((l) => l.clave === CLAVE || l.metodo === "WS")).toBe(true);
    const ws = waha.llamadas.find((l) => l.metodo === "WS")!;
    expect(ws.query).toMatchObject({ "x-api-key": CLAVE, session: "default", events: ["session.status", "message.any", "message.ack"] });
    expect(llamadasA("/api/default/auth/qr")[0].query).toEqual({ format: "raw" });
    waha.cambiarQr("2@falso-qr-2");
    await esperarA(async () => (await estado()).qr === "2@falso-qr-2");
  });

  it("pasa los acuses del chat permitido al webhook firmado aunque lleguen antes de que exista el mensaje", async () => {
    await vincular();
    const lid = "111111111111111@lid";
    waha.lidPorNumero(CLIENTE, lid);
    const m = { id: `true_${lid}_3EB0ACUSE`, from: lid, fromMe: true };
    responderWebhook = () => recibidos.length === 1 ? 409 : 200;
    waha.acuse({ ...m, fromMe: false, ackName: "READ" });
    waha.acuse({ ...m, id: "true_34611111111@c.us_FUERA", ackName: "READ" });
    waha.acuse({ ...m, ackName: "DEVICE" });
    await esperarA(() => recibidos.length === 2);
    waha.acuse({ ...m, ack: 3 });
    await esperarA(() => recibidos.length === 3);
    expect(recibidos.map(r => {
      expect(r.firma).toBe(firma(r.cuerpo, SECRETO));
      const valor = JSON.parse(r.cuerpo).entry[0].changes[0].value;
      expect(valor.messages).toBeUndefined();
      expect(valor.statuses[0].id).toBe("wamid.prueba.3EB0ACUSE");
      return valor.statuses[0].status;
    })).toEqual(["delivered", "delivered", "read"]);
    expect(llamadasA("/api/sendText")).toHaveLength(0);
  });

  it("al escanear: «Conectado» con el número del móvil, y sin quedarse «en línea»", async () => {
    await vincular();
    expect(await estado()).toEqual({ fase: "conectado", qr: null, numero: MOVIL, error: null });
    await esperarA(() => llamadasA("/api/default/presence").length > 0);
    expect(llamadasA("/api/default/presence")[0].cuerpo).toMatchObject({ presence: "offline" });
  });

  it("entrante de un número permitido → al webhook firmado, con la forma de Meta; respuesta del CRM → sendText", async () => {
    await vincular();
    const { id } = entrante(CLIENTE, "Hola, quería información");
    await esperarA(() => recibidos.length === 1);
    expect(recibidos[0].firma).toBe(firma(recibidos[0].cuerpo, SECRETO));
    const valor = JSON.parse(recibidos[0].cuerpo).entry[0].changes[0].value;
    expect(valor.messages[0]).toMatchObject({ from: CLIENTE, id: `wamid.prueba.${id}`, type: "text", text: { body: "Hola, quería información" } });
    expect(valor.contacts[0]).toEqual({ wa_id: CLIENTE, profile: { name: "Laura" } });

    // El CRM lo marca como leído con «escribiendo…» y contesta, todo por el «Graph» del puente.
    expect((await pedir("/graph/modo-prueba/messages", { messaging_product: "whatsapp", status: "read", message_id: `wamid.prueba.${id}`, typing_indicator: { type: "text" } })).status).toBe(200);
    expect(llamadasA("/api/sendSeen")[0].cuerpo).toEqual({ session: "default", chatId: `${CLIENTE}@c.us`, messageIds: [`false_${CLIENTE}@c.us_${id}`] });
    expect(llamadasA("/api/startTyping")[0].cuerpo).toEqual({ session: "default", chatId: `${CLIENTE}@c.us` });
    const r = await pedir("/graph/modo-prueba/messages", { messaging_product: "whatsapp", to: CLIENTE, type: "text", text: { preview_url: false, body: "Hola, soy el asistente virtual" } });
    expect(r.status).toBe(200);
    expect((await r.json()).messages[0].id).toMatch(/^wamid\.prueba\.3EB0FALSO\d+$/);
    expect(llamadasA("/api/sendText")[0].cuerpo).toEqual({ session: "default", chatId: `${CLIENTE}@c.us`, text: "Hola, soy el asistente virtual", linkPreview: false });
    await esperarA(() => llamadasA("/api/stopTyping").length > 0);
  });

  it("permite responder por separado a una imagen recién enviada", async () => {
    await vincular();
    const imagen = await pedir("/graph/imagen", { telefono: CLIENTE, mime: "image/jpeg", datos: "/9j/AAAA", caption: "PayPal" });
    expect(imagen.status).toBe(200);
    const { id } = await imagen.json();
    const texto = await pedir("/graph/modo-prueba/messages", {
      to: CLIENTE, type: "text", text: { body: "Puedes enviar el importe acordado a nuestra cuenta de PayPal." }, context: { message_id: id },
    });
    expect(texto.status).toBe(200);
    expect(llamadasA("/api/sendImage")).toHaveLength(1);
    expect(llamadasA("/api/sendText")[0].cuerpo).toMatchObject({ reply_to: `true_${CLIENTE}@c.us_${id.split(".").at(-1)}` });
  });

  it("quien no está en la lista, los grupos, los estados y lo tuyo en otros chats no existen", async () => {
    await vincular();
    entrante("34699999999", "Soy otro chat del móvil");
    entrante("120363000000000@g.us", "Un grupo");
    entrante("status@broadcast", "Un estado");
    entrante(CLIENTE, "Lo escribo yo desde el móvil", { fromMe: true, source: "app" });
    entrante(CLIENTE, "Hola de verdad");
    await esperarA(() => recibidos.length >= 1);
    await new Promise((r) => setTimeout(r, 100));
    expect(recibidos).toHaveLength(1);
    expect(JSON.parse(recibidos[0].cuerpo).entry[0].changes[0].value.messages[0].text.body).toBe("Hola de verdad");
    // Tampoco se le escribe ni se le marca nada a quien no está.
    expect((await pedir("/graph/modo-prueba/messages", { type: "text", to: "34699999999", text: { body: "Hola" } })).status).toBe(403);
    expect(llamadasA("/api/sendText")).toHaveLength(0);
    // La lista se lee cada vez.
    permitidos = [];
    entrante(CLIENTE, "Ya no estoy en la lista");
    await new Promise((r) => setTimeout(r, 100));
    expect(recibidos).toHaveLength(1);
  });

  it("aplica el interruptor en caliente a recepción, recuperación y envío de chats individuales", async () => {
    await vincular();
    const telefono = "34699999999";
    const mensaje = { type: "text", to: telefono, text: { body: "Respuesta" } };
    const enviar = () => pedir("/graph/modo-prueba/messages", mensaje);
    expect((await enviar()).status).toBe(403);

    limitarNumeros = false;
    entrante("120363000000000@g.us", "Grupo excluido");
    entrante("status@broadcast", "Estado excluido");
    const m = entrante(telefono, "Contacto nuevo");
    await esperarA(() => recibidos.length === 1);
    expect(JSON.parse(recibidos[0].cuerpo).entry[0].changes[0].value.messages[0].from).toBe(telefono);
    expect((await pedir("/graph/recuperar", { telefono, mensajes: [{ id: m.payload.id, chat: m.payload.from, cuenta: MOVIL }] })).status).toBe(200);
    expect((await enviar()).status).toBe(200);

    limitarNumeros = true;
    entrante(telefono, "Contacto vuelve a estar fuera");
    expect((await enviar()).status).toBe(403);
    await new Promise(r => setTimeout(r, 100));
    expect(recibidos).toHaveLength(1);
    expect(llamadasA("/api/sendText")).toHaveLength(1);
  });

  it("tu chat contigo mismo sí cuenta (para probar), pero nunca lo que manda el CRM", async () => {
    permitidos = [MOVIL];
    await vincular();
    entrante(MOVIL, "Me pruebo a mí mismo", { fromMe: true, source: "app" });
    await esperarA(() => recibidos.length === 1);
    expect(JSON.parse(recibidos[0].cuerpo).entry[0].changes[0].value.messages[0].from).toBe(MOVIL);
    entrante(MOVIL, "La respuesta del asistente", { fromMe: true, source: "api" });
    await new Promise((r) => setTimeout(r, 100));
    expect(recibidos).toHaveLength(1);
  });

  it("recupera el chat @lid del turno y exige la misma cuenta vinculada", async () => {
    await vincular();
    const chat = "111111111111111@lid";
    const m = { id: `false_${chat}_3EB012345`, chat, cuenta: MOVIL, mime: "audio/ogg" };
    const restaurar = (cuenta: string) => pedir("/graph/recuperar", { telefono: CLIENTE, mensajes: [{ ...m, cuenta }] });
    expect((await restaurar("34600000002")).status).toBe(409);
    expect((await restaurar(MOVIL)).status).toBe(200);
    expect((await pedir("/graph/3EB012345")).status).toBe(200);
    expect((await pedir("/graph/modo-prueba/messages", { to: CLIENTE, type: "text", text: { body: "Respuesta recuperada" } })).status).toBe(200);
    expect(llamadasA("/api/sendText")[0].cuerpo).toMatchObject({ chatId: chat });
  });

  it("envía las fotos del catálogo como imagen con pie de foto, solo desde el origen del CRM", async () => {
    await vincular();
    const url = "https://crm.example/api/foto-articulo?id=foto&firma=prueba";
    const d = { telefono: CLIENTE, mime: "image/jpeg", url, caption: "ThinkPad · RD$20,000.00" };
    expect((await pedir("/graph/imagen", { ...d, url: "https://otro.example/api/foto-articulo" })).status).toBe(400);
    expect((await pedir("/graph/imagen", d)).status).toBe(200);
    expect(llamadasA("/api/sendImage")).toHaveLength(1);
    expect(llamadasA("/api/sendImage")[0].cuerpo).toMatchObject({
      chatId: CLIENTE + "@c.us", file: { url, mimetype: "image/jpeg" }, caption: d.caption,
    });
  });

  it("rescata un @lid mediante el número permitido y cuenta la llegada al CRM", async () => {
    await vincular();
    const chat = "999111111111111@lid";
    waha.lidPorNumero(CLIENTE, chat);
    entrante(chat, "Mensaje desde un número permitido");
    await esperarA(() => recibidos.length === 1);
    expect(JSON.parse(recibidos[0].cuerpo).entry[0].changes[0].value.messages[0]).toMatchObject({ from: CLIENTE, waha: { chat } });
    expect(await (await pedir("/diagnostico")).json()).toMatchObject({
      fase: "conectado", flujoAbierto: true, permitidos: 1, recepcion: { eventos: 1, aceptados: 1, sinNumero: 0 },
    });
  });

  it("@lid: con el teléfono en el mensaje (SenderAlt) o preguntando a WAHA; sin teléfono, no pasa", async () => {
    await vincular();
    entrante("111111111111111@lid", "Hola desde un lid", { _data: { Info: { Chat: "111111111111111@lid", Sender: "111111111111111@lid", SenderAlt: `${CLIENTE}@s.whatsapp.net`, PushName: "Laura" }, Message: { conversation: "Hola desde un lid" } } });
    await esperarA(() => recibidos.length === 1);
    expect(JSON.parse(recibidos[0].cuerpo).entry[0].changes[0].value.messages[0].from).toBe(CLIENTE);
    // La respuesta va al mismo chat (el @lid), que es donde la ve el cliente.
    await pedir("/graph/modo-prueba/messages", { type: "text", to: CLIENTE, text: { body: "Hola" } });
    expect(llamadasA("/api/sendText")[0].cuerpo).toMatchObject({ chatId: "111111111111111@lid" });

    waha.lid("222222222222222", CLIENTE);
    entrante("222222222222222@lid", "Otro lid");
    await esperarA(() => recibidos.length === 2);
    expect(llamadasA("/api/default/lids/222222222222222")).toHaveLength(1);

    entrante("333333333333333@lid", "Sin teléfono");
    await esperarA(() => registro.some((t) => /sin teléfono visible/.test(t)));
    expect(recibidos).toHaveLength(2);
  });

  it("una foto entrante conserva el pie y se descarga desde el puente protegido", async () => {
    await vincular();
    const ruta = "/api/files/default/foto.jpg";
    waha.archivo(ruta, "imagen-de-prueba", "image/jpeg");
    const { id } = entrante(CLIENTE, "¿Tienes un equipo como este?", {
      hasMedia: true, media: { url: "http://localhost:3000" + ruta, mimetype: "image/jpeg" },
      _data: { Message: { imageMessage: { mimetype: "image/jpeg", caption: "¿Tienes un equipo como este?" } } },
    });
    await esperarA(() => recibidos.length === 1);
    expect(JSON.parse(recibidos[0].cuerpo).entry[0].changes[0].value.messages[0]).toMatchObject({
      type: "image", image: { id, caption: "¿Tienes un equipo como este?" }, waha: { mime: "image/jpeg" },
    });
    const { url } = await (await pedir(`/graph/${id}`)).json();
    expect((await fetch(url)).status).toBe(401);
    expect(await (await fetch(url, { headers: { Authorization: `Bearer ${SECRETO}` } })).text()).toBe("imagen-de-prueba");
  });

  it("una nota de voz: el CRM la descarga en los dos pasos de Meta, del archivo de WAHA", async () => {
    await vincular();
    waha.archivo("/api/files/default/nota.oga", "audio-de-prueba", "audio/ogg; codecs=opus");
    const { id } = entrante(CLIENTE, "", {
      hasMedia: true,
      media: { url: "http://localhost:3000/api/files/default/nota.oga", mimetype: "audio/ogg; codecs=opus", filename: null },
      _data: { Info: { PushName: "Laura" }, Message: { audioMessage: { mimetype: "audio/ogg; codecs=opus", PTT: true } } },
    });
    await esperarA(() => recibidos.length === 1);
    expect(JSON.parse(recibidos[0].cuerpo).entry[0].changes[0].value.messages[0]).toMatchObject({ type: "audio", audio: { id, voice: true } });
    const info = await (await pedir(`/graph/${id}`)).json();
    expect(info).toEqual({ url: `http://127.0.0.1:${puente.puerto}/archivo/${id}`, mime_type: "audio/ogg; codecs=opus" });
    const archivo = await fetch(info.url, { headers: { Authorization: `Bearer ${SECRETO}` } });
    expect(archivo.status).toBe(200);
    expect(await archivo.text()).toBe("audio-de-prueba");
    // Se pide a la dirección de WAHA en 127.0.0.1, aunque la URL diga otra.
    expect(llamadasA("/api/files/default/nota.oga")).toHaveLength(1);
  });

  it("si WhatsApp falla (FAILED): error claro y se reinicia la sesión sola", async () => {
    waha.alArrancar("FAILED");
    const conError = await esperarA(async () => {
      const e = await estado();
      return e.fase === "error" ? e : null;
    });
    expect(conError.error).toBe(TEXTOS.fallo);
    await esperarA(() => llamadasA("/api/sessions/default/restart").length > 0);
    waha.alArrancar("SCAN_QR_CODE");
    await esperarA(async () => (await estado()).fase === "qr");
  });

  it("si WAHA se cae, lo dice; al volver, se reconecta solo", async () => {
    await vincular();
    const puerto = waha.puerto;
    await waha.cerrar();
    await esperarA(async () => (await estado()).error === TEXTOS.sinWaha);
    waha = await arrancarWahaFalso({ clave: CLAVE, puerto });
    await esperarA(async () => (await estado()).fase === "qr", 5_000);
    waha.vincular(MOVIL);
    await esperarA(async () => (await estado()).fase === "conectado");
  });

  it("desvincular cierra la sesión en WhatsApp y borra sus datos en WAHA", async () => {
    await vincular();
    expect((await pedir("/desvincular", {})).status).toBe(200);
    expect(await estado()).toMatchObject({ fase: "parado", numero: null });
    expect(llamadasA("/api/sessions/default/logout")).toHaveLength(1);
    expect(llamadasA("/api/sessions/default").some((l) => l.metodo === "DELETE")).toBe(true);
    expect(waha.sesion()).toBeNull();
  });
});

// ─── Contra un WAHA de verdad, si se pide ────────────────────────────────────────────────────────

const REAL = process.env.WAHA_REAL_URL;

describe.skipIf(!REAL)("contra un WAHA de verdad (sin red de WhatsApp)", () => {
  it("crea la sesión, recibe sus estados por WebSocket y, sin WhatsApp, da un error claro y reintenta", async () => {
    const clave = process.env.WAHA_REAL_CLAVE ?? "";
    const cambios: { fase: string; error: string | null }[] = [];
    const registro: string[] = [];
    const conexion = await crearConexionWaha(
      {
        alCambiar: (p) => void cambios.push({ fase: String(p.fase), error: p.error ?? null }),
        alMensaje: async () => false,
      },
      { url: REAL!, clave: () => clave, log: (t) => registro.push(t), reintentos: { fallo: [2_000] } },
    );
    try {
      const conError = await esperarA(() => cambios.find((c) => c.fase === "error" || c.fase === "qr"), 60_000);
      // Sin red de WhatsApp (como en el contenedor de pruebas), FAILED; con red, saldría el QR.
      expect(conError.fase === "qr" || conError.error === TEXTOS.fallo).toBe(true);
      const sesion = await (await fetch(`${REAL}/api/sessions/default`, { headers: { "X-Api-Key": clave } })).json();
      expect(sesion.name).toBe("default");
      if (conError.fase === "error") await esperarA(() => cambios.filter((c) => c.fase === "conectando").length > 0, 20_000);
    } finally {
      await conexion.cerrarSesion();
      await conexion.parar();
    }
    const despues = await fetch(`${REAL}/api/sessions/default`, { headers: { "X-Api-Key": clave } });
    expect(despues.status).toBe(404);
  }, 120_000);
});
