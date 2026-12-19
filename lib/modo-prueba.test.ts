import { createHmac } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearConexionFalsa } from "../scripts/modo-prueba/falso.mjs";
import { arrancarNucleo } from "../scripts/modo-prueba/nucleo.mjs";
import {
  NO_DISPONIBLE,
  NO_PERMITIDO,
  accionDeGraph,
  autorizado,
  contenidoDe,
  cuerpoWebhook,
  esLid,
  estaPermitido as permitidoEnElPuente,
  firma,
  hostLocal,
  idCorto,
  idDeWamid,
  jidDe,
  jidIgnorado,
  mensajeMeta,
  nombreDe,
  telefonoDeJid,
  unificar,
  wamidDe,
} from "../scripts/modo-prueba/traducir.mjs";
import { arrancarWahaFalso } from "../scripts/modo-prueba/waha-falso.mjs";
import {
  CONTENEDOR_WAHA,
  IMAGENES_WAHA,
  activarModoPrueba,
  archivoModoPrueba,
  asegurarClaveWaha,
  borrarModoPrueba,
  carpetaWaha,
  destinoModoPrueba,
  guardarLimiteNumeros,
  guardarPermitidos,
  leerModoPrueba,
  modoWhatsApp,
  puertoPuente,
  puertoWaha,
} from "./modo-prueba";
import {
  TEXTOS_WAHA,
  consultarInstalacion,
  entornoWaha,
  esperarPreparacion,
  fijarDocker,
  herramientaLista,
  imagenWaha,
  prepararModoPrueba,
  quitarWaha,
  type Docker,
} from "./modo-prueba-puente";
import { MAXIMO_PERMITIDOS, NO_DISPONIBLE_EN_PRUEBA, admiteNumeroQr, enmascararVinculado, estaPermitido, revisarPermitidos } from "./modo-prueba-reglas";
import { enviarPlantilla, enviarTexto, marcarLeido } from "./whatsapp";

const RAIZ = path.resolve(__dirname, "..");
let carpeta: string;

beforeEach(() => {
  carpeta = mkdtempSync(path.join(os.tmpdir(), "crm-modo-prueba-test-"));
  vi.stubEnv("DIR_MODO_PRUEBA", path.join(carpeta, "datos"));
  vi.stubEnv("PUERTO_WAHA", "");
  vi.stubEnv("CRM_DOMINIO", "");
  vi.stubEnv("MODO_PRUEBA_FALSO", "");
  const g = globalThis as unknown as { __modoPrueba?: unknown; __puentePrueba?: unknown };
  delete g.__modoPrueba;
  delete g.__puentePrueba;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rmSync(carpeta, { recursive: true, force: true });
});

// ─── La traducción: mensaje de WAHA → aviso de Meta ──────────────────────────────────────────────

describe("traducción de un mensaje de WAHA al aviso de Meta", () => {
  // Como llega por el WebSocket de WAHA con el motor GOWS: el mensaje de WhatsApp va en _data.Message.
  const gows = (Message: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    id: "false_34600111222@c.us_3EB0ABC123",
    timestamp: 1_800_000_000,
    from: "34600111222@c.us",
    fromMe: false,
    body: typeof Message.conversation === "string" ? Message.conversation : "",
    hasMedia: false,
    media: null,
    _data: { Info: { Chat: "34600111222@c.us", PushName: "Laura", ID: "3EB0ABC123" }, Message },
    ...extra,
  });

  it("un texto", () => {
    expect(mensajeMeta(gows({ conversation: "Hola" }), "34600111222")).toEqual({
      from: "34600111222",
      id: "wamid.prueba.3EB0ABC123",
      timestamp: "1800000000",
      type: "text",
      text: { body: "Hola" },
    });
    expect(nombreDe(gows({ conversation: "Hola" }))).toBe("Laura");
  });

  it("un texto con formato, dentro de un mensaje temporal (y con NOWEB, en _data.message)", () => {
    const m = gows({ ephemeralMessage: { message: { extendedTextMessage: { text: "¿Tenéis cita?" } } } });
    expect(mensajeMeta(m, "34600111222")).toMatchObject({ type: "text", text: { body: "¿Tenéis cita?" } });
    const noweb = { ...gows({}), _data: { pushName: "Ana", message: { conversation: "Hola" } } };
    expect(mensajeMeta(noweb, "34600111222")).toMatchObject({ type: "text", text: { body: "Hola" } });
    expect(nombreDe(noweb)).toBe("Ana");
  });

  it("una nota de voz lleva su id para descargarla, como Meta (GOWS escribe «PTT»)", () => {
    const m = gows({ audioMessage: { mimetype: "audio/ogg; codecs=opus", PTT: true } }, { hasMedia: true, media: { url: "http://127.0.0.1:3000/api/files/default/x.oga", mimetype: "audio/ogg; codecs=opus" } });
    expect(mensajeMeta(m, "34600111222")).toMatchObject({ type: "audio", audio: { id: "3EB0ABC123", mime_type: "audio/ogg; codecs=opus", voice: true } });
  });

  it("foto, ubicación y lo desconocido: el webhook los convierte en «(foto)», «(ubicación)» y «(mensaje)»", () => {
    expect(mensajeMeta(gows({ imageMessage: { caption: "x" } }), "34600111222")).toMatchObject({ type: "image", image: { id: "3EB0ABC123" } });
    expect(mensajeMeta(gows({ locationMessage: {} }), "34600111222")).toMatchObject({ type: "location", location: {} });
    expect(mensajeMeta(gows({ pollCreationMessage: {} }), "34600111222")).toMatchObject({ type: "unsupported" });
  });

  it("sin el mensaje de WhatsApp dentro (WEBJS), por lo que cuenta WAHA", () => {
    const base = { id: "false_34600111222@c.us_AAA", timestamp: 1_800_000_000, from: "34600111222@c.us", fromMe: false, _data: { notifyName: "Eva" } };
    expect(mensajeMeta({ ...base, body: "Hola", hasMedia: false }, "34600111222")).toMatchObject({ type: "text", text: { body: "Hola" } });
    expect(mensajeMeta({ ...base, body: "", hasMedia: true, media: { mimetype: "audio/ogg; codecs=opus" } }, "34600111222")).toMatchObject({ type: "audio", audio: { id: "AAA", voice: true } });
    expect(mensajeMeta({ ...base, body: "", hasMedia: true, media: { mimetype: "image/jpeg" } }, "34600111222")).toMatchObject({ type: "image" });
    expect(mensajeMeta({ ...base, body: "", hasMedia: false }, "34600111222")).toMatchObject({ type: "unsupported" });
    expect(nombreDe(base)).toBe("Eva");
    expect(nombreDe({})).toBe("Cliente");
  });

  it("reacciones, avisos de protocolo, ediciones, textos vacíos y mensajes sin teléfono no pasan", () => {
    expect(mensajeMeta(gows({ reactionMessage: { text: "👍" } }), "34600111222")).toBeNull();
    expect(mensajeMeta(gows({ protocolMessage: {} }), "34600111222")).toBeNull();
    expect(mensajeMeta(gows({ editedMessage: {} }), "34600111222")).toBeNull();
    expect(mensajeMeta(gows({ senderKeyDistributionMessage: {}, messageContextInfo: {} }), "34600111222")).toBeNull();
    expect(mensajeMeta(gows({ conversation: "   " }), "34600111222")).toBeNull();
    expect(mensajeMeta(gows({ conversation: "Hola" }), null)).toBeNull();
    expect(mensajeMeta({ ...gows({ conversation: "Hola" }), id: undefined }, "34600111222")).toBeNull();
    // Las claves de control al lado de un texto no lo tapan.
    expect(mensajeMeta(gows({ messageContextInfo: {}, conversation: "Hola" }), "34600111222")).toMatchObject({ type: "text" });
  });

  it("quita los envoltorios (una sola vez, documento con texto)", () => {
    expect(contenidoDe({ viewOnceMessageV2: { message: { imageMessage: { caption: "x" } } } })).toEqual({ imageMessage: { caption: "x" } });
    expect(contenidoDe({ documentWithCaptionMessage: { message: { documentMessage: {} } } })).toEqual({ documentMessage: {} });
  });

  it("el aviso tiene la forma que lee app/webhook y la firma es la de Meta", () => {
    const mensaje = mensajeMeta(gows({ conversation: "Hola" }), "5215512345678");
    const cuerpo = cuerpoWebhook("5215512345678", "Laura", mensaje);
    const valor = cuerpo.entry[0].changes[0].value;
    expect(valor.messages[0]).toMatchObject({ from: "525512345678", type: "text" });
    expect(valor.contacts[0]).toEqual({ wa_id: "525512345678", profile: { name: "Laura" } });
    const texto = JSON.stringify(cuerpo);
    expect(firma(texto, "secreto")).toBe(`sha256=${createHmac("sha256", "secreto").update(texto).digest("hex")}`);
  });

  it("ids: grupos, difusiones, estados y canales se ignoran; los @lid no son teléfonos", () => {
    expect(jidIgnorado("123-456@g.us")).toBe(true);
    expect(jidIgnorado("120363000000@g.us")).toBe(true);
    expect(jidIgnorado("status@broadcast")).toBe(true);
    expect(jidIgnorado("1203630@newsletter")).toBe(true);
    expect(jidIgnorado("34600111222@c.us")).toBe(false);
    expect(telefonoDeJid("34600111222@c.us")).toBe("34600111222");
    expect(telefonoDeJid("34600111222:12@s.whatsapp.net")).toBe("34600111222");
    expect(telefonoDeJid("1234567890123@lid")).toBeNull();
    expect(esLid("1234567890123@lid")).toBe(true);
    expect(esLid("34600111222@c.us")).toBe(false);
    expect(jidDe("5215512345678")).toBe("525512345678@c.us");
    expect(unificar("5215512345678")).toBe("525512345678");
    expect(idDeWamid(wamidDe("XYZ"))).toBe("XYZ");
    expect(idDeWamid("wamid.HBgM")).toBeNull();
    expect(idCorto("false_34600111222@c.us_3EB0A1")).toBe("3EB0A1");
    expect(idCorto("true_120363@g.us_ABC_34600111222@c.us")).toBe("ABC");
    expect(idCorto("")).toBeNull();
  });
});

// ─── La traducción: llamada a «Graph» → envío por WhatsApp ───────────────────────────────────────

describe("traducción de una llamada a Graph al envío por WhatsApp", () => {
  it("un texto, el «leído» con y sin «escribiendo…», una plantilla y lo que no se entiende", () => {
    expect(accionDeGraph({ messaging_product: "whatsapp", to: "34600111222", type: "text", text: { preview_url: false, body: "Hola, soy el asistente" } })).toEqual({
      tipo: "texto",
      to: "34600111222",
      texto: "Hola, soy el asistente",
    });
    expect(accionDeGraph({ messaging_product: "whatsapp", status: "read", message_id: "wamid.prueba.A", typing_indicator: { type: "text" } })).toEqual({
      tipo: "leido",
      wamid: "wamid.prueba.A",
      escribiendo: true,
    });
    expect(accionDeGraph({ status: "read", message_id: "wamid.prueba.A" })).toMatchObject({ escribiendo: false });
    expect(accionDeGraph({ type: "template", to: "34600111222", template: { name: "solicitud_general" } })).toEqual({ tipo: "plantilla" });
    expect(accionDeGraph({ type: "text", to: "", text: { body: "x" } })).toEqual({ tipo: "no-valida" });
    expect(accionDeGraph({ type: "image" })).toEqual({ tipo: "no-valida" });
    expect(accionDeGraph(null)).toEqual({ tipo: "no-valida" });
  });

  it("autorización en tiempo constante y solo desde 127.0.0.1 o localhost", () => {
    expect(autorizado("Bearer abc", "abc")).toBe(true);
    expect(autorizado("Bearer abd", "abc")).toBe(false);
    expect(autorizado(undefined, "abc")).toBe(false);
    expect(autorizado("Bearer ", "")).toBe(false);
    expect(hostLocal("127.0.0.1:10128")).toBe(true);
    expect(hostLocal("localhost")).toBe(true);
    expect(hostLocal("crm.prueba.test")).toBe(false);
    expect(hostLocal(undefined)).toBe(false);
  });
});

// ─── La lista de números permitidos ──────────────────────────────────────────────────────────────

describe("lista de números permitidos", () => {
  it("se escribe con el formato del país del negocio, sin repetidos, al menos uno y como mucho cincuenta", () => {
    expect(revisarPermitidos(["612 345 678", "+34 612345678", ""], "34")).toEqual({ numeros: ["34612345678"] });
    expect(revisarPermitidos(["55 1234 5678"], "52")).toEqual({ numeros: ["525512345678"] });
    expect(revisarPermitidos(["", " "], "34")).toEqual({ error: "Escribe al menos un número" });
    expect(revisarPermitidos("612345678", "34")).toEqual({ error: "Escribe al menos un número" });
    expect(revisarPermitidos(["612345678", "123"], "34")).toEqual({ error: "Revisa el número 2", indice: 1 });
    const muchos = Array.from({ length: MAXIMO_PERMITIDOS + 1 }, (_, i) => `6123456${String(i).padStart(2, "0")}`);
    expect(revisarPermitidos(muchos, "34")).toEqual({ error: `Como mucho ${MAXIMO_PERMITIDOS} números` });
  });

  it("el CRM y el puente deciden igual (también el 521 de México)", () => {
    const lista = ["34612345678", "525512345678"];
    for (const [telefono, esperado] of [
      ["34612345678", true],
      ["5215512345678", true],
      ["34699999999", false],
      ["", false],
    ] as const) {
      expect(estaPermitido(telefono, lista)).toBe(esperado);
      expect(permitidoEnElPuente(telefono, lista)).toBe(esperado);
    }
    expect(estaPermitido("34612345678", [])).toBe(false);
    expect(permitidoEnElPuente("34612345678", [])).toBe(false);
  });

  it("el móvil vinculado se enseña con la primera y la última cifra", () => {
    expect(enmascararVinculado("34612345678", "34")).toBe("+34 6•• ••• ••8");
  });
});

// ─── El interruptor y el desvío de lib/whatsapp.ts ───────────────────────────────────────────────

describe("el interruptor oficial / prueba", () => {
  it("abre los chats individuales solo al apagar el filtro y conserva la lista", () => {
    activarModoPrueba();
    const listado = "34612345678";
    const nuevo = "34612345679";
    guardarPermitidos([listado]);
    expect(admiteNumeroQr(listado, leerModoPrueba())).toBe(true);
    expect(admiteNumeroQr(nuevo, leerModoPrueba())).toBe(false);
    guardarLimiteNumeros(false);
    expect(admiteNumeroQr(nuevo, leerModoPrueba())).toBe(true);
    expect(admiteNumeroQr("123@g.us", leerModoPrueba())).toBe(false);
    expect(activarModoPrueba()).toMatchObject({ limitarNumeros: false, permitidos: [listado] });
    guardarLimiteNumeros(true);
    expect(admiteNumeroQr(nuevo, leerModoPrueba())).toBe(false);
    expect(admiteNumeroQr(listado, leerModoPrueba())).toBe(true);
  });

  it("sin elegir, oficial; elegido, prueba con un secreto propio; en modo servidor, siempre oficial", () => {
    expect(modoWhatsApp()).toBe("oficial");
    expect(destinoModoPrueba()).toBeNull();
    const c = activarModoPrueba();
    expect(c.secreto.length).toBeGreaterThanOrEqual(32);
    expect(modoWhatsApp()).toBe("prueba");
    expect(destinoModoPrueba()).toEqual({ base: `http://127.0.0.1:${puertoPuente()}/graph`, numero: "modo-prueba", token: c.secreto });
    vi.stubEnv("CRM_DOMINIO", "crm.prueba.test");
    expect(modoWhatsApp()).toBe("oficial");
    expect(destinoModoPrueba()).toBeNull();
    expect(() => activarModoPrueba()).toThrow();
  });

  it("el puerto del puente sale de PUERTO (o PUERTO_MODO_PRUEBA)", () => {
    vi.stubEnv("PUERTO", "8128");
    expect(puertoPuente()).toBe(10128);
    vi.stubEnv("PUERTO_MODO_PRUEBA", "10999");
    expect(puertoPuente()).toBe(10999);
  });

  it("la lista y las claves se conservan al volver a elegirlo; volver a oficial lo borra todo", () => {
    const primero = activarModoPrueba();
    expect(primero.claveWaha).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(primero.claveWaha).not.toBe(primero.secreto);
    guardarPermitidos(["34612345678"]);
    const segundo = activarModoPrueba();
    expect(segundo.secreto).toBe(primero.secreto);
    expect(segundo.claveWaha).toBe(primero.claveWaha);
    expect(leerModoPrueba()?.permitidos).toEqual(["34612345678"]);
    mkdirSync(path.join(carpetaWaha(), "gows", "default"), { recursive: true });
    writeFileSync(path.join(carpetaWaha(), "gows", "default", "gows.db"), "x");
    borrarModoPrueba();
    expect(modoWhatsApp()).toBe("oficial");
    expect(existsSync(carpetaWaha())).toBe(false);
  });

  it("un archivo de antes de WAHA (sin clave de WAHA) sigue valiendo y la clave se crea al preparar", () => {
    mkdirSync(path.dirname(archivoModoPrueba()), { recursive: true });
    writeFileSync(archivoModoPrueba(), JSON.stringify({ version: 1, modo: "prueba", secreto: "s".repeat(43), permitidos: ["34612345678"], aceptadoEn: 1 }));
    expect(leerModoPrueba()).toMatchObject({ claveWaha: "", permitidos: ["34612345678"] });
    const clave = asegurarClaveWaha();
    expect(clave).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(leerModoPrueba()).toMatchObject({ claveWaha: clave, secreto: "s".repeat(43), permitidos: ["34612345678"] });
    expect(asegurarClaveWaha()).toBe(clave);
  });

  it("WAHA en 127.0.0.1:3000, o en PUERTO_WAHA", () => {
    expect(puertoWaha()).toBe(3000);
    vi.stubEnv("PUERTO_WAHA", "3100");
    expect(puertoWaha()).toBe(3100);
  });

  it("en modo prueba los envíos van al puente con su secreto; las plantillas no salen", async () => {
    const llamadas: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        llamadas.push({ url, init });
        return new Response(JSON.stringify({ messages: [{ id: "wamid.prueba.X" }] }), { status: 200 });
      }),
    );
    const { secreto } = activarModoPrueba();
    expect(await enviarTexto("34612345678", "Hola")).toBe("wamid.prueba.X");
    expect(llamadas[0].url).toBe(`http://127.0.0.1:${puertoPuente()}/graph/modo-prueba/messages`);
    expect((llamadas[0].init.headers as Record<string, string>).Authorization).toBe(`Bearer ${secreto}`);
    expect(JSON.parse(String(llamadas[0].init.body))).toMatchObject({ to: "34612345678", type: "text", text: { body: "Hola" } });
    await marcarLeido("wamid.prueba.X", true);
    expect(JSON.parse(String(llamadas[1].init.body))).toMatchObject({ status: "read", message_id: "wamid.prueba.X", typing_indicator: { type: "text" } });
    await expect(enviarPlantilla("34612345678", "Laura", "Estudio")).rejects.toThrow(NO_DISPONIBLE_EN_PRUEBA);
    expect(llamadas).toHaveLength(2);
  });

  it("en la vía oficial nada cambia: GRAPH_BASE_URL, el número y el token de siempre", async () => {
    vi.stubEnv("GRAPH_BASE_URL", "http://127.0.0.1:9/graph");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "123456789");
    vi.stubEnv("WHATSAPP_TOKEN", "token-de-prueba");
    const fetch = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.meta" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await enviarTexto("34612345678", "Hola");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:9/graph/123456789/messages");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer token-de-prueba");
  });
});

// ─── Docker y WAHA (con un docker simulado y el WAHA de mentira) ─────────────────────────────────

describe("Docker y WAHA", () => {
  type Llamada = { args: string[]; entorno: string | null };
  let llamadas: Llamada[];
  let waha: Awaited<ReturnType<typeof arrancarWahaFalso>> | null;

  /** Un docker de mentira: cada orden contesta lo que diga `respuestas` (por su primer argumento). */
  function dockerSimulado(respuestas: Partial<Record<string, (args: string[]) => Awaited<ReturnType<Docker>>>> = {}): Docker {
    return async (args, o) => {
      const archivo = args.includes("--env-file") ? args[args.indexOf("--env-file") + 1] : null;
      llamadas.push({ args, entorno: archivo && existsSync(archivo) ? readFileSync(archivo, "utf8") : null });
      const clave = args[0] === "image" || args[0] === "container" ? `${args[0]} ${args[1]}` : args[0];
      const respuesta = respuestas[clave];
      if (respuesta) {
        const r = respuesta(args);
        if (args[0] === "pull") for (const linea of r.salida.split("\n")) o?.alLinea?.(linea);
        return r;
      }
      if (clave === "version") return { codigo: 0, salida: "amd64\n", errores: "" };
      if (clave === "image inspect" || clave === "container inspect") return { codigo: 1, salida: "", errores: "Error: No such object" };
      return { codigo: 0, salida: "", errores: "" };
    };
  }
  const bien = (salida = "") => ({ codigo: 0, salida, errores: "" });
  const mal = (errores: string) => ({ codigo: 1, salida: "", errores });
  const ordenes = () => llamadas.map((l) => l.args.slice(0, 2).join(" "));

  beforeEach(() => {
    llamadas = [];
    waha = null;
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(async () => {
    fijarDocker(null);
    await waha?.cerrar();
  });

  /** Activa el modo prueba y deja un WAHA de mentira con su clave en PUERTO_WAHA (como si el contenedor ya contestara). */
  async function conWaha() {
    const { claveWaha } = activarModoPrueba();
    waha = await arrancarWahaFalso({ clave: claveWaha });
    vi.stubEnv("PUERTO_WAHA", String(waha.puerto));
    return claveWaha;
  }

  it("sin Docker, con Docker cerrado o sin permiso: lo dice la fase y no se arranca nada", async () => {
    activarModoPrueba();
    fijarDocker(async () => ({ codigo: null, salida: "", errores: "ENOENT" }));
    expect((await consultarInstalacion()).instalacion.fase).toBe("sin-docker");
    fijarDocker(async () => mal("Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?"));
    expect((await consultarInstalacion()).instalacion.fase).toBe("docker-parado");
    const arrancar = vi.fn(async () => {});
    prepararModoPrueba({ arrancar });
    await esperarPreparacion();
    expect(arrancar).not.toHaveBeenCalled();
    expect(await consultarInstalacion()).toMatchObject({ instalacion: { fase: "docker-parado", error: null }, waha: null });
    fijarDocker(async () => mal("permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock"));
    expect((await consultarInstalacion()).instalacion).toMatchObject({ fase: "error", error: TEXTOS_WAHA.sinPermiso });
  });

  it("con Docker abierto y WAHA sin arrancar: «preparada» sin datos de WAHA", async () => {
    activarModoPrueba();
    fijarDocker(dockerSimulado());
    expect(await consultarInstalacion()).toEqual({ instalacion: { fase: "preparada", paso: null, segundos: null, error: null }, waha: null });
  });

  it("la primera vez: descarga la imagen fijada, arranca el contenedor solo en 127.0.0.1 y luego el puente", async () => {
    const clave = await conWaha();
    let paso: string | null = null;
    fijarDocker(
      dockerSimulado({
        pull: () => bien(["aaaaaaaaaaaa: Pulling fs layer", "bbbbbbbbbbbb: Pulling fs layer", "aaaaaaaaaaaa: Pull complete"].join("\n")),
      }),
    );
    const arrancar = vi.fn(async () => {});
    prepararModoPrueba({ arrancar });
    expect((await consultarInstalacion()).instalacion.fase).toBe("instalando");
    prepararModoPrueba({ arrancar }); // mientras trabaja, no hace nada
    paso = (await consultarInstalacion()).instalacion.paso;
    expect(paso).toBeTruthy();
    await esperarPreparacion();
    expect(arrancar).toHaveBeenCalledTimes(1);
    expect(ordenes()).toEqual(["version --format", "image inspect", "pull " + IMAGENES_WAHA.amd64, "container inspect", "run -d"]);
    const run = llamadas.find((l) => l.args[0] === "run")!;
    const a = run.args;
    expect(a[a.indexOf("--name") + 1]).toBe(CONTENEDOR_WAHA);
    expect(a[a.indexOf("--restart") + 1]).toBe("unless-stopped");
    expect(a[a.indexOf("-p") + 1]).toBe(`127.0.0.1:${waha!.puerto}:3000`);
    expect(a[a.indexOf("-v") + 1]).toBe(`${carpetaWaha()}:/app/.sessions`);
    expect(a[a.length - 1]).toBe(IMAGENES_WAHA.amd64);
    // La clave nunca va en la línea de órdenes: va en un archivo que se borra al momento.
    expect(a.join(" ")).not.toContain(clave);
    expect(run.entorno).toContain(`WAHA_API_KEY=${clave}`);
    expect(run.entorno).toContain("WHATSAPP_DEFAULT_ENGINE=GOWS");
    expect(run.entorno).toContain(`WAHA_BASE_URL=http://127.0.0.1:${waha!.puerto}`);
    expect(existsSync(a[a.indexOf("--env-file") + 1])).toBe(false);
    expect(existsSync(carpetaWaha())).toBe(true);
    expect(herramientaLista()).toBe(true);
    expect(await consultarInstalacion()).toEqual({
      instalacion: { fase: "preparada", paso: null, segundos: null, error: null },
      waha: { version: "2026.11.1", motor: "GOWS", panel: `http://localhost:${waha!.puerto}/dashboard` },
    });
  });

  it("con todo ya hecho no descarga ni rehace nada; si el contenedor es de antes, lo rehace", async () => {
    await conWaha();
    const huellaDe = () => llamadas.find((l) => l.args[0] === "run")!.args.find((x) => x.startsWith("crm.config="))!.slice("crm.config=".length);
    fijarDocker(dockerSimulado({ "image inspect": () => bien("sha256:x") }));
    prepararModoPrueba({ arrancar: async () => {} });
    await esperarPreparacion();
    const huella = huellaDe();
    llamadas = [];
    fijarDocker(dockerSimulado({ "image inspect": () => bien("sha256:x"), "container inspect": () => bien(`true|${huella}\n`) }));
    prepararModoPrueba({ arrancar: async () => {} });
    await esperarPreparacion();
    expect(ordenes()).toEqual(["version --format", "image inspect", "container inspect"]);
    llamadas = [];
    fijarDocker(dockerSimulado({ "image inspect": () => bien("sha256:x"), "container inspect": () => bien(`false|${huella}\n`) }));
    prepararModoPrueba({ arrancar: async () => {} });
    await esperarPreparacion();
    expect(ordenes()).toEqual(["version --format", "image inspect", "container inspect", "start crm-waha"]);
    llamadas = [];
    fijarDocker(dockerSimulado({ "image inspect": () => bien("sha256:x"), "container inspect": () => bien("true|otra-huella\n") }));
    prepararModoPrueba({ arrancar: async () => {} });
    await esperarPreparacion();
    expect(ordenes()).toEqual(["version --format", "image inspect", "container inspect", "rm -f", "run -d"]);
  });

  it("en un Mac con Apple Silicon, la imagen arm64", async () => {
    expect(imagenWaha("arm64")).toBe(IMAGENES_WAHA.arm64);
    expect(imagenWaha("aarch64")).toBe(IMAGENES_WAHA.arm64);
    expect(imagenWaha("amd64")).toBe(IMAGENES_WAHA.amd64);
    for (const imagen of Object.values(IMAGENES_WAHA)) expect(imagen).toMatch(/^devlikeapro\/waha:gows(-arm)?-2026\.11\.1@sha256:[0-9a-f]{64}$/);
  });

  it("los fallos se cuentan con qué hacer, y se puede reintentar", async () => {
    await conWaha();
    for (const [respuestas, texto] of [
      [{ pull: () => mal("toomanyrequests: You have reached your unauthenticated pull rate limit") }, TEXTOS_WAHA.limiteDescargas],
      [{ pull: () => mal("Error response from daemon: Get \"https://registry-1.docker.io/v2/\": dial tcp: lookup registry-1.docker.io: no such host") }, TEXTOS_WAHA.sinInternet],
      [{ pull: () => mal("write /var/lib/docker/tmp/x: no space left on device") }, TEXTOS_WAHA.sinEspacio],
      [{ "image inspect": () => bien("x"), run: () => mal("Bind for 127.0.0.1:3000 failed: port is already allocated") }, TEXTOS_WAHA.puertoOcupado(waha!.puerto)],
      [{ "image inspect": () => bien("x"), run: () => mal("Mounts denied: The path /x is not shared from the host and is not known to Docker.") }, TEXTOS_WAHA.carpetaNoCompartida],
      [{ pull: () => mal("Cannot connect to the Docker daemon at unix:///Users/ana/.docker/run/docker.sock. Is the docker daemon running?") }, TEXTOS_WAHA.dockerCerrado],
      [{ pull: () => mal("error during connect: dial unix /var/run/docker.sock: connect: connection refused") }, TEXTOS_WAHA.dockerCerrado],
    ] as const) {
      llamadas = [];
      fijarDocker(dockerSimulado(respuestas as Parameters<typeof dockerSimulado>[0]));
      const arrancar = vi.fn(async () => {});
      prepararModoPrueba({ arrancar });
      await esperarPreparacion();
      expect(arrancar).not.toHaveBeenCalled();
      // WAHA de mentira contesta, pero el error de la preparación manda hasta que se reintente... salvo
      // que WAHA conteste: entonces está preparado. Aquí se mira el error que queda guardado.
      await waha!.cerrar();
      expect((await consultarInstalacion()).instalacion).toMatchObject({ fase: "error", error: texto });
      waha = await arrancarWahaFalso({ clave: leerModoPrueba()!.claveWaha, puerto: waha!.puerto });
      if (ordenes().includes("run -d")) expect(ordenes()).toContain("rm -f");
    }
  });

  it("volver a la vía oficial quita el contenedor (la imagen se queda)", async () => {
    activarModoPrueba();
    fijarDocker(dockerSimulado());
    await quitarWaha();
    expect(llamadas.map((l) => l.args)).toEqual([["rm", "-f", CONTENEDOR_WAHA]]);
  });

  it("la configuración de WAHA: GOWS, fotos y notas de voz, y la clave también para su panel", () => {
    const entorno = entornoWaha("k".repeat(43));
    expect(entorno).toEqual(expect.arrayContaining(["WHATSAPP_DEFAULT_ENGINE=GOWS", "WAHA_EVENTS_DOWNLOAD_MEDIA_MIMETYPES=audio,image", "WAHA_API_DOWNLOAD_MEDIA_MIMETYPES=audio,image", "WAHA_PRINT_QR=false", `WAHA_DASHBOARD_PASSWORD=${"k".repeat(43)}`]));
  });

  it("WAHA nunca está en las dependencias del CRM, y lo que guarda no se sube", () => {
    const paquete = readFileSync(path.join(RAIZ, "package.json"), "utf8");
    const candado = readFileSync(path.join(RAIZ, "pnpm-lock.yaml"), "utf8");
    for (const nombre of ["baileys", "libsignal", "whatsapp-web.js", "@adiwajshing"]) {
      expect(paquete).not.toContain(nombre);
      expect(candado).not.toContain(nombre);
    }
    expect(readFileSync(path.join(RAIZ, ".gitignore"), "utf8")).toMatch(/^\/datos\/$/m);
    expect(existsSync(path.join(RAIZ, "scripts", "modo-prueba", "baileys.mjs"))).toBe(false);
  });
});

// ─── El puente con el WhatsApp de mentira (sin WhatsApp de verdad) ───────────────────────────────

describe("el puente con un WhatsApp de mentira", () => {
  const SECRETO = "s".repeat(40);
  let webhook: Server;
  let recibidos: { cuerpo: string; firma: string | undefined }[];
  let permitidos: string[];
  let puente: Awaited<ReturnType<typeof arrancarNucleo>>;

  beforeEach(async () => {
    recibidos = [];
    permitidos = ["34612345678"];
    webhook = createServer((req, res) => {
      let cuerpo = "";
      req.on("data", (t) => (cuerpo += t));
      req.on("end", () => {
        recibidos.push({ cuerpo, firma: req.headers["x-hub-signature-256"] as string | undefined });
        res.end("OK");
      });
    });
    await new Promise<void>((r) => webhook.listen(0, "127.0.0.1", () => r()));
    const puertoWebhook = (webhook.address() as { port: number }).port;
    puente = await arrancarNucleo({
      puerto: 0,
      urlWebhook: `http://127.0.0.1:${puertoWebhook}/webhook`,
      leerConfig: () => ({ secreto: SECRETO, permitidos }),
      crearConexion: crearConexionFalsa,
      log: () => {},
    });
  });

  afterEach(async () => {
    await puente.cerrar();
    await new Promise((r) => webhook.close(r));
  });

  const pedir = (ruta: string, o: { metodo?: string; cuerpo?: unknown; secreto?: string; host?: string } = {}) =>
    fetch(`http://127.0.0.1:${puente.puerto}${ruta}`, {
      method: o.metodo ?? (o.cuerpo === undefined ? "GET" : "POST"),
      headers: { Authorization: `Bearer ${o.secreto ?? SECRETO}`, ...(o.host ? { Host: o.host } : {}) },
      ...(o.cuerpo === undefined ? {} : { body: JSON.stringify(o.cuerpo) }),
    });

  it("sin el secreto, nada; el QR cambia y luego «se vincula»", async () => {
    expect((await pedir("/estado", { secreto: "otro" })).status).toBe(401);
    const antes = await (await pedir("/estado")).json();
    expect(antes).toMatchObject({ fase: "qr" });
    expect(antes.qr).toMatch(/^modo-prueba-falso,/);
    await pedir("/falso/vincular", { cuerpo: { numero: "34600000001" } });
    expect(await (await pedir("/estado")).json()).toEqual({ fase: "conectado", qr: null, numero: "34600000001", error: null });
  });

  it("entrante de un número permitido → al webhook firmado; de uno que no está → nada", async () => {
    await pedir("/falso/vincular", { cuerpo: { numero: "34600000001" } });
    await pedir("/falso/entrante", { cuerpo: { de: "34699999999", texto: "Soy otro chat del móvil" } });
    expect(recibidos).toHaveLength(0);
    await pedir("/falso/entrante", { cuerpo: { de: "34612345678", texto: "Hola", nombre: "Laura" } });
    expect(recibidos).toHaveLength(1);
    expect(recibidos[0].firma).toBe(firma(recibidos[0].cuerpo, SECRETO));
    const valor = JSON.parse(recibidos[0].cuerpo).entry[0].changes[0].value;
    expect(valor.messages[0]).toMatchObject({ from: "34612345678", type: "text", text: { body: "Hola" } });
    expect(valor.contacts[0].profile.name).toBe("Laura");
    // La lista se lee cada vez: quitarlo de la lista lo deja fuera al momento.
    permitidos = [];
    await pedir("/falso/entrante", { cuerpo: { de: "34612345678", texto: "Hola otra vez" } });
    expect(recibidos).toHaveLength(1);
  });

  it("salida: texto a un permitido sale; a otro, 403; una plantilla, «No disponible con WhatsApp por QR (WAHA)»", async () => {
    const sinVincular = await pedir("/graph/modo-prueba/messages", { cuerpo: { type: "text", to: "34612345678", text: { body: "Hola" } } });
    expect(sinVincular.status).toBe(503);
    await pedir("/falso/vincular", { cuerpo: { numero: "34600000001" } });
    const bien = await pedir("/graph/modo-prueba/messages", { cuerpo: { messaging_product: "whatsapp", type: "text", to: "34612345678", text: { body: "Hola, soy el asistente" } } });
    expect(bien.status).toBe(200);
    expect((await bien.json()).messages[0].id).toMatch(/^wamid\.prueba\.FALSO\d+$/);
    const fuera = await pedir("/graph/modo-prueba/messages", { cuerpo: { type: "text", to: "34699999999", text: { body: "Hola" } } });
    expect(fuera.status).toBe(403);
    expect((await fuera.json()).error.message).toBe(NO_PERMITIDO);
    const plantilla = await pedir("/graph/modo-prueba/messages", { cuerpo: { type: "template", to: "34612345678", template: { name: "x" } } });
    expect(plantilla.status).toBe(400);
    expect((await plantilla.json()).error.message).toBe(NO_DISPONIBLE);
    const enviados = (await (await pedir("/falso/enviados")).json()).enviados.filter((e: { tipo: string }) => e.tipo === "texto");
    expect(enviados).toEqual([expect.objectContaining({ a: "34612345678", texto: "Hola, soy el asistente" })]);
  });

  it("solo contesta a 127.0.0.1 o localhost", async () => {
    const { request } = await import("node:http");
    const status = await new Promise<number>((resolver, rechazar) => {
      const r = request({ host: "127.0.0.1", port: puente.puerto, path: "/estado", headers: { Host: "evil.example", Authorization: `Bearer ${SECRETO}` } }, (res) => {
        res.resume();
        resolver(res.statusCode ?? 0);
      });
      r.on("error", rechazar);
      r.end();
    });
    expect(status).toBe(404);
  });

  it("desvincular deja el puente sin móvil", async () => {
    await pedir("/falso/vincular", { cuerpo: { numero: "34600000001" } });
    expect((await pedir("/desvincular", { cuerpo: {} })).status).toBe(200);
    expect(await (await pedir("/estado")).json()).toMatchObject({ fase: "parado", numero: null });
  });
});
