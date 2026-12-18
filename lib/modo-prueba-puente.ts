// WAHA y el puente del modo prueba vistos desde el CRM. Solo en el servidor y solo en local.
//
//  1. Docker: comprueba que está instalado y abierto (Docker Desktop en Mac y Windows).
//  2. WAHA: descarga su imagen fijada por digest (la primera vez) y arranca su contenedor
//     («crm-waha»), publicado solo en 127.0.0.1, con su clave y con lo que guarda en la carpeta de
//     datos del modo prueba, para que la sesión sobreviva a los reinicios.
//  3. El puente (scripts/modo-prueba/puente.mjs): un proceso aparte que habla con WAHA y hace de
//     «Graph» para el CRM. Lo arranca, lo para, le pregunta cómo está y lo desvincula.
//
// WAHA nunca entra en las dependencias del CRM: va en Docker. Los procesos hijos (docker y el puente)
// reciben un entorno mínimo: ninguna clave del CRM sale de este proceso. La clave de WAHA va a su
// contenedor en un archivo temporal (--env-file), nunca en la línea de órdenes.

import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cambioDeSistema } from "./cambio-sistema";
import { log, logError } from "./log";
import {
  CONTENEDOR_WAHA,
  IMAGENES_WAHA,
  MEGAS_DESCARGA_WAHA,
  MOTOR_WAHA,
  archivoModoPrueba,
  asegurarClaveWaha,
  carpetaModoPrueba,
  carpetaWaha,
  leerModoPrueba,
  modoWhatsApp,
  panelWaha,
  puertoPuente,
  puertoWaha,
  urlWaha,
  wahaGestionada,
} from "./modo-prueba";
import type { EstadoModoPrueba } from "./modo-prueba-reglas";

export type EstadoPuente = EstadoModoPrueba["puente"];
export type EstadoInstalacion = EstadoModoPrueba["instalacion"];
export type DatosWaha = NonNullable<EstadoModoPrueba["waha"]>;

/** Cómo se llama a docker: con sus argumentos; `alLinea` recibe la salida línea a línea. Nunca lanza. */
export type Docker = (args: string[], o?: { ms?: number; alLinea?: (linea: string) => void }) => Promise<{ codigo: number | null; salida: string; errores: string }>;

const PARADO: EstadoPuente = { fase: "parado", qr: null, numero: null, error: null };
const CONECTANDO: EstadoPuente = { fase: "conectando", qr: null, numero: null, error: null };
const TIEMPO_ESTADO_MS = 1_500;
const TIEMPO_DESVINCULAR_MS = 15_000;
const ESPERA_SALIDA_MS = 2_000;
const REINTENTO_ARRANQUE_MS = 2_500;
const ARRANQUE_CORTO_MS = 5_000;
const INSTALACION_FALSA_MS = 1_500;
const TIEMPO_DOCKER_MS = 15_000;
const TIEMPO_DESCARGA_MS = 30 * 60_000;
const TIEMPO_ARRANQUE_WAHA_MS = 120_000;
const CACHE_DOCKER_MS = 5_000;
const CACHE_WAHA_MS = 3_000;

// Lo que se le cuenta a la persona cuando algo sale mal. Frases cortas y con qué hacer.
export const TEXTOS_WAHA = {
  sinInternet: "Sin conexión a internet: la primera vez hace falta para descargar WAHA. Vuelve a intentarlo.",
  limiteDescargas: "Docker Hub limita las descargas sin cuenta y hoy se ha llegado al límite. Espera un rato o inicia sesión en Docker Desktop, y vuelve a intentarlo.",
  sinEspacio: "No queda espacio en el disco para WAHA (necesita unos 3 GB). Libera espacio y vuelve a intentarlo.",
  puertoOcupado: (puerto: number) => `El puerto ${puerto} de este ordenador ya lo usa otro programa. Ciérralo, o pon otro puerto en PUERTO_WAHA y vuelve a abrir el CRM.`,
  carpetaNoCompartida: "Docker Desktop no deja usar la carpeta del CRM. En Docker Desktop → Settings → Resources → File sharing, añade la carpeta del CRM y vuelve a intentarlo.",
  dockerCerrado: "Docker Desktop se ha cerrado mientras preparaba WAHA. Ábrelo, espera a «Engine running» y vuelve a intentarlo.",
  sinPermiso: "Tu usuario no tiene permiso para usar Docker. En Linux, añádelo al grupo «docker», cierra la sesión y vuelve a entrar.",
  noArranca: "WAHA no ha arrancado a tiempo. Mira que Docker Desktop esté abierto y vuelve a intentarlo.",
  noSeHaPodido: "No se ha podido arrancar WAHA. Vuelve a intentarlo en un momento.",
} as const;

class ErrorWaha extends Error {}

interface Interno {
  hijo: ChildProcess | null;
  ultimo: EstadoPuente;
  instalacion: { desde: number | null; paso: string | null; error: string | null; promesa: Promise<void> | null };
  instaladoFalso: boolean;
  docker: { fase: "ok" | "sin-docker" | "docker-parado" | "sin-permiso"; arquitectura: string | null; en: number } | null;
  waha: { datos: DatosWaha | null; en: number } | null;
  ejecutor: Docker | null;
  alSalir: boolean;
}

function interno(): Interno {
  const g = globalThis as unknown as { __puentePrueba?: Interno };
  g.__puentePrueba ??= {
    hijo: null,
    ultimo: { ...PARADO },
    instalacion: { desde: null, paso: null, error: null, promesa: null },
    instaladoFalso: false,
    docker: null,
    waha: null,
    ejecutor: null,
    alSalir: false,
  };
  return g.__puentePrueba;
}

/** El WhatsApp de mentira de las pruebas: solo con el servidor de pruebas (BD_LOCAL) y MODO_PRUEBA_FALSO=1. Sin Docker. */
export function conWhatsAppFalso(): boolean {
  return !!process.env.BD_LOCAL?.trim() && process.env.MODO_PRUEBA_FALSO === "1";
}

/** Para las pruebas: otro docker (o el de verdad otra vez, con null). */
export function fijarDocker(ejecutor: Docker | null): void {
  const i = interno();
  i.ejecutor = ejecutor;
  i.docker = null;
  i.waha = null;
}

/**
 * Si WAHA se ha preparado en este ordenador (hay clave y su carpeta existe). Lo mira el arranque del
 * CRM (instrumentation.ts) para volver a arrancar el puente. Que WAHA conteste ahora lo dice consultarInstalacion().
 */
export function herramientaLista(): boolean {
  if (conWhatsAppFalso()) return interno().instaladoFalso;
  return !!leerModoPrueba()?.claveWaha && (wahaGestionada() || existsSync(carpetaWaha()));
}

// ---- Docker ----

const VARIABLES_MINIMAS = [
  "PATH", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TMPDIR", "TEMP", "TMP", "SystemRoot", "ComSpec", "LANG",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS",
  // Docker con otro contexto (Colima, OrbStack, un Docker remoto): no son claves del CRM.
  "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG", "DOCKER_CERT_PATH", "DOCKER_TLS_VERIFY",
];

/** Lo justo para que funcionen node y docker: nunca las claves del CRM. */
function entornoMinimo(extra: Record<string, string>): NodeJS.ProcessEnv {
  const entorno: Record<string, string> = {};
  for (const nombre of VARIABLES_MINIMAS) {
    const valor = process.env[nombre];
    if (valor) entorno[nombre] = valor;
  }
  return { ...entorno, ...extra } as unknown as NodeJS.ProcessEnv;
}

/**
 * Dónde está docker. El CRM se abre a veces con un PATH corto (doble clic en «Abrir CRM»), así que
 * además del PATH se miran los sitios donde lo dejan Docker Desktop, Homebrew y OrbStack.
 */
export function rutaDocker(): string | null {
  const windows = process.platform === "win32";
  const nombres = windows ? ["docker.exe"] : ["docker"];
  const casa = os.homedir();
  const carpetas = [
    ...(process.env.PATH ?? "").split(path.delimiter).filter(Boolean),
    ...(windows
      ? ["C:\\Program Files\\Docker\\Docker\\resources\\bin"]
      : ["/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", path.join(casa, ".docker", "bin"), path.join(casa, ".orbstack", "bin"), "/Applications/Docker.app/Contents/Resources/bin"]),
  ];
  for (const carpeta of carpetas) {
    for (const nombre of nombres) {
      const ruta = path.join(/*turbopackIgnore: true*/ carpeta, nombre);
      if (existsSync(/*turbopackIgnore: true*/ ruta)) return ruta;
    }
  }
  return null;
}

/** El docker de verdad. Su carpeta va delante en el PATH: ahí están sus ayudantes (credenciales). */
const dockerDeVerdad: Docker = (args, o = {}) => {
  const ruta = rutaDocker();
  if (!ruta) return Promise.resolve({ codigo: null, salida: "", errores: "ENOENT" });
  return new Promise((resolver) => {
    const entorno = entornoMinimo({});
    const ayudantes = process.platform === "darwin" ? "/Applications/Docker.app/Contents/Resources/bin" : null;
    entorno.PATH = [path.dirname(ruta), entorno.PATH, ayudantes].filter(Boolean).join(path.delimiter);
    const hijo = spawn(/*turbopackIgnore: true*/ ruta, args, { env: entorno, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let salida = "";
    let errores = "";
    let resto = "";
    hijo.stdout?.on("data", (trozo: Buffer) => {
      const texto = trozo.toString();
      salida = (salida + texto).slice(-20_000);
      if (o.alLinea) {
        const lineas = (resto + texto).split(/\r?\n/);
        resto = lineas.pop() ?? "";
        for (const linea of lineas) o.alLinea(linea);
      }
    });
    hijo.stderr?.on("data", (trozo: Buffer) => {
      errores = (errores + trozo.toString()).slice(-4_000);
    });
    const reloj = setTimeout(() => hijo.kill("SIGKILL"), o.ms ?? TIEMPO_DOCKER_MS);
    hijo.on("error", (error) => {
      clearTimeout(reloj);
      resolver({ codigo: null, salida, errores: `${errores}\n${error.message}` });
    });
    hijo.on("close", (codigo) => {
      clearTimeout(reloj);
      if (resto && o.alLinea) o.alLinea(resto);
      resolver({ codigo, salida, errores });
    });
  });
};

const docker: Docker = (args, o) => (interno().ejecutor ?? dockerDeVerdad)(args, o);

/** Si Docker está instalado y abierto, y en qué arquitectura (para elegir la imagen). Con caché corta. */
export async function comprobarDocker(forzar = false): Promise<NonNullable<Interno["docker"]>> {
  const i = interno();
  if (!forzar && i.docker && Date.now() - i.docker.en < CACHE_DOCKER_MS) return i.docker;
  const r = await docker(["version", "--format", "{{.Server.Arch}}"]);
  let fase: NonNullable<Interno["docker"]>["fase"];
  if (r.codigo === 0 && r.salida.trim()) fase = "ok";
  else if (r.codigo === null && /ENOENT/.test(r.errores)) fase = "sin-docker";
  else if (/permission denied/i.test(r.errores) && !/Cannot connect/i.test(r.errores)) fase = "sin-permiso";
  else fase = "docker-parado";
  i.docker = { fase, arquitectura: fase === "ok" ? r.salida.trim() : null, en: Date.now() };
  return i.docker;
}

/** La imagen de WAHA para la arquitectura de Docker (Apple Silicon: arm64). */
export function imagenWaha(arquitectura: string | null): string {
  return /arm|aarch/i.test(arquitectura ?? "") ? IMAGENES_WAHA.arm64 : IMAGENES_WAHA.amd64;
}

/** Lo que dice docker cuando falla, en algo que la persona pueda arreglar. */
function errorDeDocker(errores: string): string {
  if (/toomanyrequests|rate limit/i.test(errores)) return TEXTOS_WAHA.limiteDescargas;
  if (/no space left/i.test(errores)) return TEXTOS_WAHA.sinEspacio;
  if (/port is already allocated|address already in use|bind.*failed/i.test(errores)) return TEXTOS_WAHA.puertoOcupado(puertoWaha());
  if (/mounts denied|not shared from the host|file sharing/i.test(errores)) return TEXTOS_WAHA.carpetaNoCompartida;
  if (/permission denied.*docker\.sock/i.test(errores)) return TEXTOS_WAHA.sinPermiso;
  // Antes que «sin internet»: con Docker cerrado, el error también puede decir «connection refused».
  if (/Cannot connect to the Docker daemon|Is the docker daemon running|docker daemon is not running|error during connect/i.test(errores)) return TEXTOS_WAHA.dockerCerrado;
  if (/dial tcp|no such host|i\/o timeout|TLS handshake|network is unreachable|connection refused|EAI_AGAIN|ENOTFOUND/i.test(errores)) return TEXTOS_WAHA.sinInternet;
  return TEXTOS_WAHA.noSeHaPodido;
}

const pasoInstalacion = (paso: string) => {
  interno().instalacion.paso = paso;
};

/** «1,5 GB» / «760 MB», con el formato de España. */
function megas(mb: number): string {
  return mb >= 1000 ? `${(mb / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} GB` : `${mb} MB`;
}

/** La imagen, si no está ya: la descarga contando cuántas partes van. */
async function asegurarImagen(imagen: string): Promise<void> {
  if ((await docker(["image", "inspect", "--format", "{{.Id}}", imagen])).codigo === 0) return;
  const texto = `Descargando WAHA (unos ${megas(MEGAS_DESCARGA_WAHA)}, solo la primera vez)…`;
  pasoInstalacion(texto);
  log(`WhatsApp por QR: ${texto}`);
  const partes = new Set<string>();
  const hechas = new Set<string>();
  const r = await docker(["pull", imagen], {
    ms: TIEMPO_DESCARGA_MS,
    alLinea: (linea) => {
      const m = linea.match(/^([0-9a-f]{12}): (.+)$/);
      if (!m) return;
      partes.add(m[1]);
      if (/Pull complete|Already exists/.test(m[2])) hechas.add(m[1]);
      if (partes.size > 1) pasoInstalacion(`Descargando WAHA (unos ${megas(MEGAS_DESCARGA_WAHA)}, solo la primera vez): ${hechas.size} de ${partes.size} partes…`);
    },
  });
  if (r.codigo !== 0) throw new ErrorWaha(errorDeDocker(r.errores));
}

/**
 * Lo que identifica la configuración del contenedor: si cambia algo (la imagen, el puerto, la
 * carpeta o la clave), el contenedor se rehace. Va en una etiqueta del contenedor; la clave, resumida.
 */
function huellaContenedor(imagen: string, clave: string, usuario: string | null): string {
  return createHash("sha256").update(JSON.stringify([imagen, puertoWaha(), carpetaWaha(), clave, usuario])).digest("hex").slice(0, 24);
}

/** Con qué usuario corre WAHA. En Linux, el de este ordenador: así lo que guarda en la carpeta de datos es tuyo. */
function usuarioContenedor(): string | null {
  if (process.platform !== "linux" || typeof process.getuid !== "function" || typeof process.getgid !== "function") return null;
  const uid = process.getuid();
  return uid === 0 ? null : `${uid}:${process.getgid()}`;
}

/**
 * La configuración de WAHA, en un archivo de entorno para `docker run`:
 * - GOWS (ver lib/modo-prueba.ts) y sin pintar el QR en su registro;
 * - la clave de la API, y la del panel y la documentación (usuario «admin», la misma clave);
 * - WAHA_BASE_URL con su dirección en 127.0.0.1, la de las URL de las notas de voz;
 * - de lo que llega solo se descargan los audios (las notas de voz, que el CRM transcribe) y se borran
 *   a los 10 minutos: el CRM los pide al momento. Fotos y vídeos no se descargan;
 * - al reiniciarse, vuelve a abrir la sesión que hubiera; registro solo de avisos y errores.
 */
export function entornoWaha(clave: string): string[] {
  return [
    `WAHA_API_KEY=${clave}`,
    `WHATSAPP_DEFAULT_ENGINE=${MOTOR_WAHA}`,
    "WAHA_PRINT_QR=false",
    `WAHA_BASE_URL=http://127.0.0.1:${puertoWaha()}`,
    "WAHA_EVENTS_DOWNLOAD_MEDIA_MIMETYPES=audio,image",
    "WAHA_API_DOWNLOAD_MEDIA_MIMETYPES=audio,image",
    "WHATSAPP_FILES_LIFETIME=600",
    "WHATSAPP_RESTART_ALL_SESSIONS=true",
    "WAHA_LOG_LEVEL=warn",
    "WAHA_HTTP_LOG_LEVEL=warn",
    "WAHA_DASHBOARD_USERNAME=admin",
    `WAHA_DASHBOARD_PASSWORD=${clave}`,
    "WHATSAPP_SWAGGER_USERNAME=admin",
    `WHATSAPP_SWAGGER_PASSWORD=${clave}`,
  ];
}

/** Los argumentos de `docker run` del contenedor de WAHA (sin la clave: va en `archivoEntorno`). */
export function argumentosContenedor(imagen: string, archivoEntorno: string, huella: string, usuario: string | null): string[] {
  return [
    "run", "-d",
    "--name", CONTENEDOR_WAHA,
    // Vuelve solo cuando Docker arranca, salvo que el CRM lo haya parado (vía oficial).
    "--restart", "unless-stopped",
    // Solo en este ordenador: nunca en la red local ni en internet.
    "-p", `127.0.0.1:${puertoWaha()}:3000`,
    ...(usuario ? ["--user", usuario] : []),
    "-v", `${carpetaWaha()}:/app/.sessions`,
    "--env-file", archivoEntorno,
    "--label", `crm.config=${huella}`,
    "--log-opt", "max-size=5m", "--log-opt", "max-file=2",
    imagen,
  ];
}

/** El contenedor de WAHA, en marcha y con la configuración de ahora (si había otro distinto, se rehace). */
async function asegurarContenedor(imagen: string, clave: string): Promise<void> {
  const usuario = usuarioContenedor();
  const huella = huellaContenedor(imagen, clave, usuario);
  const visto = await docker(["container", "inspect", "--format", '{{.State.Running}}|{{index .Config.Labels "crm.config"}}', CONTENEDOR_WAHA]);
  if (visto.codigo === 0) {
    const [enMarcha, suHuella] = visto.salida.trim().split("|");
    if (suHuella === huella) {
      if (enMarcha === "true") return;
      pasoInstalacion("Arrancando WAHA…");
      const r = await docker(["start", CONTENEDOR_WAHA]);
      if (r.codigo === 0) return;
      throw new ErrorWaha(errorDeDocker(r.errores));
    }
    // Es de antes (otra versión, otro puerto u otra clave): se quita. Lo que guarda está en la carpeta.
    await docker(["rm", "-f", CONTENEDOR_WAHA]);
  }
  pasoInstalacion("Arrancando WAHA…");
  mkdirSync(carpetaWaha(), { recursive: true, mode: 0o700 });
  const archivoEntorno = path.join(carpetaModoPrueba(), `.waha-${process.pid}.env`);
  writeFileSync(archivoEntorno, `${entornoWaha(clave).join("\n")}\n`, { mode: 0o600 });
  try {
    const r = await docker(argumentosContenedor(imagen, archivoEntorno, huella, usuario), { ms: 60_000 });
    if (r.codigo !== 0) {
      // Si se ha quedado creado a medias (el puerto estaba ocupado), no se deja tirado.
      await docker(["rm", "-f", CONTENEDOR_WAHA]);
      throw new ErrorWaha(errorDeDocker(r.errores));
    }
  } finally {
    rmSync(archivoEntorno, { force: true });
  }
}

/** La versión y el motor de WAHA si contesta con la clave del CRM; si no, null. Con caché corta. */
export async function versionWaha(forzar = false): Promise<DatosWaha | null> {
  const i = interno();
  if (conWhatsAppFalso()) return i.instaladoFalso ? { version: "falso", motor: "FALSO", panel: panelWaha() } : null;
  if (!forzar && i.waha && Date.now() - i.waha.en < CACHE_WAHA_MS) return i.waha.datos;
  const clave = leerModoPrueba()?.claveWaha;
  let datos: DatosWaha | null = null;
  if (clave) {
    try {
      const r = await fetch(`${urlWaha()}/api/version`, { headers: { "X-Api-Key": clave }, signal: AbortSignal.timeout(TIEMPO_ESTADO_MS) });
      const v = (await r.json().catch(() => null)) as { version?: unknown; engine?: unknown } | null;
      if (r.ok && typeof v?.version === "string") datos = { version: v.version.slice(0, 40), motor: typeof v.engine === "string" ? v.engine.slice(0, 20) : MOTOR_WAHA, panel: panelWaha() };
    } catch {
      datos = null;
    }
  }
  i.waha = { datos, en: Date.now() };
  return datos;
}

/** Espera a que WAHA conteste después de arrancar su contenedor (la primera vez tarda unos segundos). */
async function esperarWaha(ms = TIEMPO_ARRANQUE_WAHA_MS): Promise<DatosWaha> {
  const hasta = Date.now() + ms;
  while (Date.now() < hasta) {
    const datos = await versionWaha(true);
    if (datos) return datos;
    await new Promise((resolver) => setTimeout(resolver, 1_000));
  }
  throw new ErrorWaha(TEXTOS_WAHA.noArranca);
}

// ---- La preparación ----

/**
 * Cómo están Docker y WAHA, para GET /api/modo-prueba. Si WAHA contesta, «preparada» con sus datos;
 * si no, lo que diga Docker (sin instalar, cerrado o listo para arrancar WAHA).
 */
export async function consultarInstalacion(): Promise<{ instalacion: EstadoInstalacion; waha: DatosWaha | null }> {
  const i = interno();
  const segundos = i.instalacion.desde !== null ? Math.floor((Date.now() - i.instalacion.desde) / 1000) : null;
  if (i.instalacion.promesa) return { instalacion: { fase: "instalando", paso: i.instalacion.paso, segundos, error: null }, waha: null };
  const waha = await versionWaha();
  if (waha) {
    i.instalacion.error = null;
    return { instalacion: { fase: "preparada", paso: null, segundos: null, error: null }, waha };
  }
  if (i.instalacion.error) return { instalacion: { fase: "error", paso: null, segundos: null, error: i.instalacion.error }, waha: null };
  if (wahaGestionada() || conWhatsAppFalso()) return { instalacion: { fase: "preparada", paso: null, segundos: null, error: null }, waha: null };
  const d = await comprobarDocker();
  if (d.fase === "sin-permiso") return { instalacion: { fase: "error", paso: null, segundos: null, error: TEXTOS_WAHA.sinPermiso }, waha: null };
  return { instalacion: { fase: d.fase === "ok" ? "preparada" : d.fase, paso: null, segundos: null, error: null }, waha: null };
}

/**
 * «Arrancar WAHA»: comprueba Docker, descarga WAHA si hace falta (en segundo plano), arranca su
 * contenedor, espera a que conteste y arranca el puente. Volver a llamarlo mientras trabaja no hace
 * nada, y con todo ya en marcha solo arranca el puente si no lo estaba. Con el WhatsApp de mentira no
 * hay Docker: espera un momento y arranca el puente.
 */
export function prepararModoPrueba(o: { arrancar?: () => Promise<void> } = {}): void {
  const i = interno();
  const arrancar = o.arrancar ?? (() => arrancarPuente());
  if (i.instalacion.promesa) return;
  i.instalacion = { desde: Date.now(), paso: "Comprobando Docker…", error: null, promesa: null };
  i.instalacion.promesa = (async () => {
    if (conWhatsAppFalso()) {
      if (!i.instaladoFalso) {
        pasoInstalacion("Arrancando WAHA…");
        await new Promise((resolver) => setTimeout(resolver, INSTALACION_FALSA_MS));
        i.instaladoFalso = true;
      }
    } else if (wahaGestionada()) {
      pasoInstalacion("Esperando a WAHA en Dokploy…");
      await esperarWaha();
    } else {
      const d = await comprobarDocker(true);
      // Sin Docker o con él cerrado no es un error: lo cuenta la fase y la puesta en marcha lo pide.
      if (d.fase === "sin-docker" || d.fase === "docker-parado") return;
      if (d.fase === "sin-permiso") throw new ErrorWaha(TEXTOS_WAHA.sinPermiso);
      const clave = asegurarClaveWaha();
      const imagen = imagenWaha(d.arquitectura);
      await asegurarImagen(imagen);
      await asegurarContenedor(imagen, clave);
      pasoInstalacion("Esperando a que WAHA conteste…");
      const datos = await esperarWaha();
      log(`WhatsApp por QR: WAHA ${datos.version} (${datos.motor}) en marcha`);
      limpiarRestosAntiguos();
    }
    await arrancar();
  })()
    .catch((error: unknown) => {
      i.instalacion.error = error instanceof ErrorWaha ? error.message : TEXTOS_WAHA.noSeHaPodido;
      logError("al arrancar WAHA", error);
    })
    .finally(() => {
      i.instalacion.promesa = null;
      i.instalacion.desde = null;
      i.instalacion.paso = null;
      i.docker = null;
      i.waha = null;
    });
}

/**
 * Lo que dejaban las versiones de antes del modo prueba (otro motor instalado con npm en la carpeta
 * del proyecto y su sesión en la de datos): con WAHA ya en marcha no sirve para nada y se borra.
 */
function limpiarRestosAntiguos(): void {
  for (const carpeta of [path.join(carpetaModoPrueba(), "sesion"), path.join(/*turbopackIgnore: true*/ process.cwd(), ".herramientas", "modo-prueba")]) {
    try {
      if (existsSync(/*turbopackIgnore: true*/ carpeta)) {
        rmSync(/*turbopackIgnore: true*/ carpeta, { recursive: true, force: true });
        log("WhatsApp por QR: borrados los restos de la versión anterior");
      }
    } catch {
      // No pasa nada si se quedan: no se usan.
    }
  }
}

/** Para las pruebas: espera a que acabe la preparación en curso. */
export async function esperarPreparacion(): Promise<void> {
  await interno().instalacion.promesa;
}

/**
 * «Volver a la vía oficial»: para y quita el contenedor de WAHA (la imagen se queda: si vuelves, no
 * se descarga otra vez). Si Docker está cerrado no se puede: se dice en el registro.
 */
export async function quitarWaha(): Promise<void> {
  if (wahaGestionada()) return;
  const i = interno();
  i.waha = null;
  if (conWhatsAppFalso()) {
    i.instaladoFalso = false;
    return;
  }
  const r = await docker(["rm", "-f", CONTENEDOR_WAHA], { ms: 60_000 });
  if (r.codigo !== 0 && !/No such container/i.test(r.errores)) log("No se ha podido parar WAHA (¿Docker está cerrado?). Se puede quitar a mano: contenedor «crm-waha» en Docker Desktop.");
}

// ---- El proceso del puente ----

function pedirPuente(ruta: string, metodo: "GET" | "POST", ms: number): Promise<Response> {
  const secreto = leerModoPrueba()?.secreto ?? "";
  return fetch(`http://127.0.0.1:${puertoPuente()}${ruta}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${secreto}` },
    signal: AbortSignal.timeout(ms),
  });
}

const vivo = (hijo: ChildProcess | null): hijo is ChildProcess => !!hijo && hijo.exitCode === null && hijo.signalCode === null;

function esperarSalida(hijo: ChildProcess, ms: number): Promise<boolean> {
  if (!vivo(hijo)) return Promise.resolve(true);
  return new Promise((resolver) => {
    const reloj = setTimeout(() => resolver(false), ms);
    hijo.once("exit", () => {
      clearTimeout(reloj);
      resolver(true);
    });
  });
}

/**
 * Arranca el puente si el modo prueba está elegido y WAHA preparado. Si ya está en marcha, no hace
 * nada. Si WAHA aún no contesta (Docker cerrándose o abriéndose), el puente lo espera y se reintenta solo.
 */
export async function arrancarPuente(reintento = false): Promise<void> {
  const i = interno();
  if (modoWhatsApp() !== "prueba" || !herramientaLista() || vivo(i.hijo)) return;
  // Uno que se quedó de antes (un CRM cerrado de golpe) se para: el puerto tiene que ser de este.
  await pedirPuente("/parar", "POST", 1_000).catch(() => null);
  const script = path.join(/*turbopackIgnore: true*/ process.cwd(), "scripts", "modo-prueba", "puente.mjs");
  const entorno = entornoMinimo({
    PUERTO_PUENTE: String(puertoPuente()),
    URL_WEBHOOK_MODO_PRUEBA: `http://127.0.0.1:${process.env.PUERTO || "8000"}/webhook`,
    ARCHIVO_MODO_PRUEBA: archivoModoPrueba(),
    URL_WAHA: urlWaha(),
    ...(process.env.CRM_DOMINIO ? { CRM_ORIGEN_PUBLICO: "https://" + process.env.CRM_DOMINIO } : {}),
    ...(wahaGestionada() ? { WAHA_API_KEY: process.env.WAHA_API_KEY! } : {}),
    PID_APP: String(process.pid),
    ...(conWhatsAppFalso() ? { MODO_PRUEBA_FALSO: "1" } : {}),
  });
  const hijo = spawn(process.execPath, [script], { env: entorno, stdio: ["ignore", "inherit", "inherit"] });
  const inicio = Date.now();
  i.hijo = hijo;
  i.ultimo = { ...CONECTANDO };
  hijo.on("exit", (codigo) => {
    if (i.hijo !== hijo) return;
    i.hijo = null;
    i.ultimo = { ...PARADO };
    // Si sale nada más arrancar (el puerto aún era del de antes), se prueba una vez más.
    if (codigo !== 0 && !reintento && Date.now() - inicio < ARRANQUE_CORTO_MS) {
      setTimeout(() => void arrancarPuente(true).catch(() => undefined), REINTENTO_ARRANQUE_MS).unref?.();
    }
  });
  if (!i.alSalir) {
    i.alSalir = true;
    // Al cerrarse el CRM se cierra el puente (y si el CRM se cierra de golpe, el puente lo nota solo).
    // WAHA sigue en Docker con la sesión abierta: al volver a abrir el CRM no hay que escanear nada.
    process.once("exit", () => {
      if (vivo(interno().hijo)) interno().hijo?.kill("SIGTERM");
    });
  }
}

/** Cómo está el puente ahora mismo (le pregunta; si no contesta, lo último que se sabe). */
export async function consultarPuente(): Promise<EstadoPuente> {
  const antes = interno().ultimo;
  const ahora = await preguntarPuente();
  // El móvil se acaba de vincular o desvincular: el panel vuelve a mirar las conexiones al momento.
  if ((antes.fase === "conectado") !== (ahora.fase === "conectado") || (ahora.fase === "conectado" && antes.numero !== ahora.numero)) cambioDeSistema();
  return ahora;
}

async function preguntarPuente(): Promise<EstadoPuente> {
  const i = interno();
  if (modoWhatsApp() !== "prueba") return (i.ultimo = { ...PARADO });
  try {
    const r = await pedirPuente("/estado", "GET", TIEMPO_ESTADO_MS);
    const datos = (await r.json().catch(() => null)) as Partial<EstadoPuente> | null;
    if (r.ok && datos) {
      const fases: EstadoPuente["fase"][] = ["parado", "conectando", "qr", "conectado", "error"];
      i.ultimo = {
        fase: fases.includes(datos.fase as EstadoPuente["fase"]) ? (datos.fase as EstadoPuente["fase"]) : "conectando",
        qr: typeof datos.qr === "string" ? datos.qr.slice(0, 1_000) : null,
        numero: typeof datos.numero === "string" && /^\d{6,15}$/.test(datos.numero) ? datos.numero : null,
        error: typeof datos.error === "string" ? datos.error.slice(0, 200) : null,
      };
      return { ...i.ultimo };
    }
  } catch {
    // No contesta: lo de abajo.
  }
  i.ultimo = vivo(i.hijo) ? { ...CONECTANDO } : { ...PARADO };
  return { ...i.ultimo };
}

/** Lo último que se sabe del puente, sin preguntar (para lo que no puede esperar). */
export function ultimoEstadoPuente(): EstadoPuente {
  return { ...interno().ultimo };
}

/** Para el puente sin cerrar la sesión: WAHA la mantiene abierta. */
export async function pararPuente(): Promise<void> {
  const i = interno();
  const hijo = i.hijo;
  await pedirPuente("/parar", "POST", 1_500).catch(() => null);
  if (vivo(hijo)) {
    if (!(await esperarSalida(hijo, ESPERA_SALIDA_MS))) {
      hijo.kill("SIGTERM");
      if (!(await esperarSalida(hijo, ESPERA_SALIDA_MS))) hijo.kill("SIGKILL");
    }
  }
  if (i.hijo === hijo) i.hijo = null;
  i.ultimo = { ...PARADO };
}

/**
 * «Desvincular»: cierra la sesión en WhatsApp (sale de los dispositivos del móvil), borra sus datos
 * en WAHA y para el puente. WAHA sigue en marcha: «Arrancar WAHA» saca un QR nuevo al momento.
 * Lo hace el puente; si no estaba en marcha, se le pide directamente a WAHA.
 */
export async function desvincularPuente(): Promise<void> {
  const respuesta = vivo(interno().hijo) ? await pedirPuente("/desvincular", "POST", TIEMPO_DESVINCULAR_MS).catch(() => null) : null;
  if (!respuesta?.ok && !conWhatsAppFalso()) {
    const clave = leerModoPrueba()?.claveWaha;
    if (clave) {
      const pedir = (metodo: "POST" | "DELETE", ruta: string) =>
        fetch(`${urlWaha()}${ruta}`, { method: metodo, headers: { "X-Api-Key": clave }, signal: AbortSignal.timeout(TIEMPO_DESVINCULAR_MS) }).catch(() => null);
      await pedir("POST", "/api/sessions/default/logout");
      await pedir("DELETE", "/api/sessions/default");
    }
  }
  await pararPuente();
}
