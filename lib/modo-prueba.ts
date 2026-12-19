// El «modo prueba» por dentro; para la persona, «Conexión por QR · WAHA»: WhatsApp vinculado con un
// QR por WAHA (WhatsApp HTTP API, en Docker y en este ordenador) en vez de la API oficial de Meta.
// Aquí vive el interruptor (oficial o WAHA), el secreto con el que firma el puente, la clave de la
// API de WAHA y la lista de números permitidos, en un archivo de la carpeta de datos que nunca se
// sube. Solo en el servidor.
//
// El desvío de los envíos al puente lo decide este módulo: ningún navegador cambia GRAPH_BASE_URL
// ni ninguna otra *_BASE_URL, que siguen siendo solo de .env. En servidor, solo se activa con WAHA gestionada.

import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { modoServidor } from "./tunel";

/**
 * La versión de WAHA que se usa (edición Core, gratis, Apache-2.0), fijada por digest: no entra
 * nada nuevo sin revisarlo. Se cambia aquí, con las dos imágenes a la vez.
 *
 * El motor es GOWS (el protocolo de WhatsApp Web hablado desde Go, sin navegador). Probado con la
 * 2026.11.1 Core: CORE deja usar GOWS, NOWEB y WEBJS; con GOWS arranca en ~7 s y la descarga es de
 * ~760 MB, frente a ~1,07 GB de la imagen de WEBJS, que lleva Chromium dentro y gasta bastante más
 * memoria con la sesión abierta. NOWEB también es ligero, pero WAHA recomienda GOWS como motor sin
 * navegador. Por eso la imagen «gows», que solo trae ese motor (y WHATSAPP_DEFAULT_ENGINE=GOWS).
 */
export const VERSION_WAHA = "2026.11.1";
export const MOTOR_WAHA = "GOWS";
export const IMAGENES_WAHA = {
  amd64: "devlikeapro/waha:gows-2026.11.1@sha256:21fe3a3be3f500764ab7705609ad045e147845726423e896a90f7ba4ca179b76",
  arm64: "devlikeapro/waha:gows-arm-2026.11.1@sha256:748ea1b7d5d58fda52f1041a6e69c9d84fd8d491fdef055086b25b683e4df720",
} as const;
/** Lo que se descarga la primera vez, para contárselo a la persona («unos 760 MB»). */
export const MEGAS_DESCARGA_WAHA = 760;
/** El contenedor del CRM. Siempre el mismo nombre: se reutiliza y se rehace si cambia algo. */
export const CONTENEDOR_WAHA = "crm-waha";

export interface ConfigModoPrueba {
  version: 1;
  modo: "prueba";
  /** Con este secreto firma el puente lo que pasa al webhook, y con él le habla el CRM. */
  secreto: string;
  /** La clave de la API de WAHA (WAHA_API_KEY de su contenedor). Sin ella WAHA no contesta. */
  claveWaha: string;
  permitidos: string[];
  limitarNumeros?: boolean;
  pausaSegundos?: number;
  aceptadoEn: number;
}

const DISTANCIA_PUERTO = 2000;

/** La carpeta del modo prueba: en la de datos (o en la de la base de datos de pruebas). */
export function carpetaModoPrueba(): string {
  const fijada = process.env.DIR_MODO_PRUEBA?.trim();
  if (fijada) return path.resolve(/*turbopackIgnore: true*/ fijada);
  const local = process.env.BD_LOCAL?.trim();
  // Las pruebas en memoria nunca escriben en la carpeta del proyecto.
  if (local === "memoria") return path.join(os.tmpdir(), `crm-modo-prueba-${process.pid}`);
  if (local) return path.resolve(/*turbopackIgnore: true*/ local, "modo-prueba");
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "datos", "modo-prueba");
}

/**
 * Lo que guarda WAHA (la sesión de WhatsApp del móvil vinculado y su base de datos), montado en su
 * contenedor: sobrevive a los reinicios. Lo borra WAHA al desvincular y el CRM al volver a la vía oficial.
 */
export function carpetaWaha(): string {
  return path.join(carpetaModoPrueba(), "waha");
}

export function archivoModoPrueba(): string {
  return path.join(carpetaModoPrueba(), "estado.json");
}

/** El puerto del puente: PUERTO_MODO_PRUEBA o, si no, el del CRM más 2000 (8000 → 10000). */
export function puertoPuente(): number {
  const fijado = Number(process.env.PUERTO_MODO_PRUEBA);
  if (Number.isInteger(fijado) && fijado > 0 && fijado < 65536) return fijado;
  const crm = Number(process.env.PUERTO || "8000");
  return (Number.isInteger(crm) && crm > 0 ? crm : 8000) + DISTANCIA_PUERTO;
}

/** El puerto de WAHA en este ordenador: PUERTO_WAHA o 3000. Solo se publica en 127.0.0.1. */
export function puertoWaha(): number {
  const fijado = Number(process.env.PUERTO_WAHA);
  return Number.isInteger(fijado) && fijado > 0 && fijado < 65536 ? fijado : 3000;
}

export function wahaGestionada(): boolean {
  return modoServidor() && process.env.CRM_WAHA === "1" && /^[a-f0-9]{64}$/.test(process.env.WAHA_API_KEY ?? "");
}

export function urlWaha(): string {
  if (wahaGestionada()) return "http://waha:3000";
  return `http://127.0.0.1:${puertoWaha()}`;
}

/** El panel de WAHA (usuario «admin», contraseña: la clave de WAHA). Solo en este ordenador. */
export function panelWaha(): string {
  if (wahaGestionada()) return "";
  return `http://localhost:${puertoWaha()}/dashboard`;
}

// ---- El archivo, con una caché por fecha de cambio ----

interface Cache { archivo: string; cambio: number; valor: ConfigModoPrueba | null }
const g = globalThis as unknown as { __modoPrueba?: Cache };

function valida(datos: unknown): ConfigModoPrueba | null {
  if (typeof datos !== "object" || datos === null) return null;
  const d = datos as Record<string, unknown>;
  if (d.modo !== "prueba" || typeof d.secreto !== "string" || d.secreto.length < 32) return null;
  const permitidos = Array.isArray(d.permitidos) ? d.permitidos.filter((p): p is string => typeof p === "string" && /^\d{6,15}$/.test(p)) : [];
  // Un archivo de antes de WAHA no tiene clave: la pone asegurarClaveWaha() al preparar.
  const claveWaha = typeof d.claveWaha === "string" && /^[A-Za-z0-9_-]{32,}$/.test(d.claveWaha) ? d.claveWaha : "";
  const pausa = typeof d.pausaSegundos === "number" && [2,4,6,8].includes(d.pausaSegundos) ? {pausaSegundos:d.pausaSegundos} : {};
  return { ...pausa, version: 1, modo: "prueba", secreto: d.secreto, claveWaha: wahaGestionada() ? process.env.WAHA_API_KEY! : claveWaha, permitidos, limitarNumeros: d.limitarNumeros !== false, aceptadoEn: typeof d.aceptadoEn === "number" ? d.aceptadoEn : 0 };
}

/** La configuración del modo prueba, o null si no está elegido. Nunca lanza. */
export function leerModoPrueba(): ConfigModoPrueba | null {
  const archivo = archivoModoPrueba();
  let cambio: number;
  try {
    cambio = statSync(archivo).mtimeMs;
  } catch {
    g.__modoPrueba = { archivo, cambio: -1, valor: null };
    return null;
  }
  const cache = g.__modoPrueba;
  if (cache && cache.archivo === archivo && cache.cambio === cambio) return cache.valor;
  let valor: ConfigModoPrueba | null = null;
  try {
    valor = valida(JSON.parse(readFileSync(archivo, "utf8")));
  } catch {
    valor = null;
  }
  g.__modoPrueba = { archivo, cambio, valor };
  return valor;
}

/** Por dónde sale WhatsApp. En servidor, el QR requiere WAHA gestionada. */
export function modoWhatsApp(): "oficial" | "prueba" {
  if (modoServidor() && !wahaGestionada()) return "oficial";
  return leerModoPrueba() ? "prueba" : "oficial";
}

function escribir(c: ConfigModoPrueba): ConfigModoPrueba {
  const carpeta = carpetaModoPrueba();
  mkdirSync(carpeta, { recursive: true, mode: 0o700 });
  const archivo = archivoModoPrueba();
  const temporal = `${archivo}.${process.pid}.tmp`;
  writeFileSync(temporal, JSON.stringify(c, null, 2), { mode: 0o600 });
  renameSync(temporal, archivo);
  delete g.__modoPrueba;
  return c;
}

const nuevaClave = () => randomBytes(32).toString("base64url");

/** Elige el modo prueba (el dueño ha marcado la casilla del aviso). Conserva las claves y la lista que hubiera. */
export function activarModoPrueba(ahora = Date.now()): ConfigModoPrueba {
  if (modoServidor() && !wahaGestionada()) throw new Error("WhatsApp por QR (WAHA) solo funciona en este ordenador");
  const antes = leerModoPrueba();
  return escribir({
    version: 1,
    modo: "prueba",
    secreto: antes?.secreto ?? nuevaClave(),
    claveWaha: wahaGestionada() ? process.env.WAHA_API_KEY! : antes?.claveWaha || nuevaClave(),
    permitidos: antes?.permitidos ?? [],
    limitarNumeros: antes?.limitarNumeros !== false,
    ...(antes?.pausaSegundos ? {pausaSegundos:antes.pausaSegundos} : {}),
    aceptadoEn: ahora,
  });
}

/** La clave de WAHA; si el archivo es de antes de WAHA y no la tiene, la crea y la guarda. */
export function asegurarClaveWaha(): string {
  const actual = leerModoPrueba();
  if (!actual) throw new Error("WhatsApp por QR (WAHA) no está elegido");
  return actual.claveWaha || escribir({ ...actual, claveWaha: nuevaClave() }).claveWaha;
}

export function guardarPausa(pausaSegundos: number) {
  const actual = leerModoPrueba();
  if (!actual || ![2,4,6,8].includes(pausaSegundos)) throw new Error("Pausa no válida");
  escribir({...actual, pausaSegundos});
}

export function guardarPermitidos(numeros: string[]): ConfigModoPrueba {
  const actual = leerModoPrueba();
  if (!actual) throw new Error("WhatsApp por QR (WAHA) no está elegido");
  return escribir({ ...actual, permitidos: [...numeros] });
}

export function guardarLimiteNumeros(limitarNumeros: boolean): void {
  const actual = leerModoPrueba();
  if (!actual) throw new Error("WhatsApp por QR (WAHA) no está elegido");
  escribir({ ...actual, limitarNumeros });
}

/** Vuelve a la vía oficial: borra el interruptor, las claves, la lista y lo que guardaba WAHA (con su contenedor ya quitado). */
export function borrarModoPrueba(): void {
  rmSync(carpetaModoPrueba(), { recursive: true, force: true });
  delete g.__modoPrueba;
}

/**
 * Adónde van los envíos de lib/whatsapp.ts en modo prueba: el «Graph» del puente, con el secreto
 * del modo prueba como token. null = vía oficial (GRAPH_BASE_URL y las claves de .env, como siempre).
 */
export function destinoModoPrueba(): { base: string; numero: string; token: string } | null {
  if (modoWhatsApp() !== "prueba") return null;
  const c = leerModoPrueba();
  if (!c) return null;
  return { base: `http://127.0.0.1:${puertoPuente()}/graph`, numero: "modo-prueba", token: c.secreto };
}
