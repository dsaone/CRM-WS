// Un WAHA de mentira, solo para las pruebas: imita las rutas de la API de WAHA que usa waha.mjs
// (sesión, QR, enviar, «leído», «escribiendo…», @lid, archivos) y su WebSocket de eventos, sin
// Docker ni WhatsApp. Las pruebas lo mueven con sus métodos: cambiar el estado de la sesión, hacer
// llegar un mensaje y mirar qué le han pedido (lib/modo-prueba-waha.test.ts).
//
// También se puede arrancar a mano para mirar el puente: node scripts/modo-prueba/waha-falso.mjs 3999 clave

import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const GUID_WS = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/** Un marco de texto del servidor al cliente (sin máscara). */
function marcoTexto(texto) {
  const datos = Buffer.from(texto);
  const largo = datos.length;
  const cabecera = largo < 126 ? Buffer.from([0x81, largo]) : largo < 65536 ? Buffer.from([0x81, 126, largo >> 8, largo & 255]) : Buffer.concat([Buffer.from([0x81, 127]), (() => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64BE(BigInt(largo));
    return b;
  })()]);
  return Buffer.concat([cabecera, datos]);
}

/**
 * @param {{ clave?: string, puerto?: number, version?: string, motor?: string }} [o]
 */
export async function arrancarWahaFalso(o = {}) {
  const clave = o.clave ?? "clave-falsa";
  /** @type {{ status: string, me: { id: string, lid?: string, pushName?: string } | null } | null} */
  let sesion = null;
  let qr = "2@falso-qr-1";
  const llamadas = [];
  const archivos = new Map();
  const lids = new Map();
  const lidsPorNumero = new Map();
  const mensajes = new Map();
  const clientes = new Set();
  let siguienteId = 0;
  /** Lo que hace la sesión al arrancar: "SCAN_QR_CODE" (como de verdad) o "FAILED" (sin red). */
  let alArrancar = "SCAN_QR_CODE";

  const evento = (event, payload) => {
    const texto = JSON.stringify({ id: `evt_${++siguienteId}`, timestamp: Date.now(), event, session: "default", me: sesion?.me ?? null, payload, engine: o.motor ?? "GOWS" });
    for (const socket of clientes) socket.write(marcoTexto(texto));
  };
  const ponerEstado = (status, me) => {
    if (!sesion) sesion = { status, me: null };
    sesion.status = status;
    if (me !== undefined) sesion.me = me;
    evento("session.status", { name: "default", status, statuses: [{ status, timestamp: Date.now() }] });
  };
  const sesionDto = () => ({ name: "default", status: sesion.status, config: {}, me: sesion.me, engine: { engine: o.motor ?? "GOWS" } });

  const servidor = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const json = (status, cuerpo) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(cuerpo));
    };
    let texto = "";
    for await (const trozo of req) texto += trozo;
    let cuerpo = null;
    try {
      cuerpo = texto ? JSON.parse(texto) : null;
    } catch {
      cuerpo = null;
    }
    llamadas.push({ metodo: req.method, ruta: url.pathname, query: Object.fromEntries(url.searchParams), cuerpo, clave: req.headers["x-api-key"] });
    if (req.headers["x-api-key"] !== clave) return json(401, { message: "Unauthorized", statusCode: 401 });
    const r = `${req.method} ${url.pathname}`;

    if (r === "GET /api/version") return json(200, { version: o.version ?? "2026.11.1", engine: o.motor ?? "GOWS", tier: "CORE" });
    if (r === "GET /api/sessions/default") return sesion ? json(200, sesionDto()) : json(404, { message: "Session not found", statusCode: 404 });
    if (r === "POST /api/sessions") {
      if (sesion) return json(422, { message: "Session already exists" });
      sesion = { status: "STARTING", me: null };
      setTimeout(() => ponerEstado(alArrancar), 20);
      return json(201, sesionDto());
    }
    if (r === "POST /api/sessions/default/start" || r === "POST /api/sessions/default/restart") {
      if (!sesion) return json(404, { message: "Session not found" });
      ponerEstado("STARTING");
      setTimeout(() => ponerEstado(sesion?.me ? "WORKING" : alArrancar), 20);
      return json(201, sesionDto());
    }
    if (r === "POST /api/sessions/default/logout") {
      if (!sesion) return json(404, { message: "Session not found" });
      sesion.me = null;
      ponerEstado("STOPPED");
      return json(201, sesionDto());
    }
    if (r === "DELETE /api/sessions/default") {
      sesion = null;
      return json(200, {});
    }
    if (r === "GET /api/default/auth/qr") {
      if (sesion?.status !== "SCAN_QR_CODE") return json(422, { error: "Session status is not as expected.", session: "default", status: sesion?.status ?? "STOPPED", expected: ["SCAN_QR_CODE"] });
      return json(200, { value: qr });
    }
    if (r === "POST /api/sendText" || r === "POST /api/sendVoice" || r === "POST /api/sendImage") {
      if (sesion?.status !== "WORKING") return json(422, { message: "Session is not WORKING" });
      const id = `true_${cuerpo?.chatId}_3EB0FALSO${++siguienteId}`;
      return json(201, { id, _data: {} });
    }
    if (["POST /api/sendSeen", "POST /api/startTyping", "POST /api/stopTyping", "POST /api/default/presence"].includes(r)) return json(201, {});
    const inverso = r.match(/^GET \/api\/default\/lids\/pn\/([^/]+)$/);
    if (inverso) {
      const pn = decodeURIComponent(inverso[1]);
      return json(200, { pn, lid: lidsPorNumero.get(pn) ?? null });
    }
    const lid = r.match(/^GET \/api\/default\/lids\/([^/]+)$/);
    if (lid) {
      const numero = decodeURIComponent(lid[1]).replace(/@lid$/, "");
      return json(200, { lid: `${numero}@lid`, pn: lids.get(numero) ?? null });
    }
    const archivo = req.method === "GET" && url.pathname.startsWith("/api/files/") ? archivos.get(url.pathname) : undefined;
    if (archivo) {
      res.writeHead(200, { "Content-Type": archivo.mime });
      return res.end(archivo.datos);
    }
    const mensaje = r.match(/^GET \/api\/default\/chats\/([^/]+)\/messages\/([^/]+)$/);
    if (mensaje) {
      const m = mensajes.get(decodeURIComponent(mensaje[2]));
      return m ? json(200, { ...m, media: m.mediaPedida ?? m.media }) : json(404, { message: "Message not found" });
    }
    return json(404, { message: `Cannot ${r}`, statusCode: 404 });
  });

  servidor.on("upgrade", (req, socket) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    llamadas.push({ metodo: "WS", ruta: url.pathname, query: { ...Object.fromEntries(url.searchParams), events: url.searchParams.getAll("events") } });
    if (url.pathname !== "/ws" || url.searchParams.get("x-api-key") !== clave) {
      socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
      return;
    }
    const aceptar = createHash("sha1").update(`${req.headers["sec-websocket-key"]}${GUID_WS}`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${aceptar}\r\n\r\n`);
    clientes.add(socket);
    socket.on("data", (datos) => {
      // Lo único que se atiende del cliente: el cierre (código 8) y el ping (9).
      const codigo = datos[0] & 0x0f;
      if (codigo === 8) {
        socket.end(Buffer.from([0x88, 0]));
        clientes.delete(socket);
      } else if (codigo === 9) socket.write(Buffer.from([0x8a, 0]));
    });
    socket.on("close", () => clientes.delete(socket));
    socket.on("error", () => clientes.delete(socket));
  });

  await new Promise((resolver) => servidor.listen(o.puerto ?? 0, "127.0.0.1", resolver));
  const puerto = servidor.address().port;

  return {
    puerto,
    url: `http://127.0.0.1:${puerto}`,
    llamadas,
    /** Lo que hará la sesión al arrancar: "SCAN_QR_CODE" o "FAILED". */
    alArrancar(estado) {
      alArrancar = estado;
    },
    sesion: () => (sesion ? { ...sesion } : null),
    clientesWs: () => clientes.size,
    cambiarQr(valor) {
      qr = valor;
    },
    /** El móvil escanea el QR: la sesión pasa a WORKING con ese número. */
    vincular(numero, lid) {
      ponerEstado("WORKING", { id: `${numero}@c.us`, ...(lid ? { lid: `${lid}@lid` } : {}), pushName: "Clínica" });
    },
    estado: ponerEstado,
    lidPorNumero(numero, lid) { lidsPorNumero.set(numero + "@c.us", lid); },
    lid(numero, telefono) {
      lids.set(String(numero), `${telefono}@c.us`);
    },
    archivo(ruta, datos, mime) {
      archivos.set(ruta, { datos: Buffer.from(datos), mime });
    },
    /** Llega un mensaje (evento message.any). `payload` con la forma de WAHA. */
    entrante(payload) {
      mensajes.set(payload.id, payload);
      evento("message.any", payload);
    },
    acuse(payload) {
      evento("message.ack", payload);
    },
    /** Corta los WebSocket abiertos (como un reinicio de WAHA). */
    cortarWs() {
      for (const socket of clientes) socket.destroy();
      clientes.clear();
    },
    async cerrar() {
      for (const socket of clientes) socket.destroy();
      clientes.clear();
      await new Promise((resolver) => servidor.close(resolver));
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const waha = await arrancarWahaFalso({ puerto: Number(process.argv[2]) || 3999, clave: process.argv[3] || "clave-falsa" });
  console.log(`WAHA de mentira en ${waha.url}`);
}
