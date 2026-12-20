import { prepararArchivo } from "./archivos-crm";
import { claveMultimedia } from "./multimedia-ia";

const BASE = "https://openrouter.ai/api/v1/audio/speech";
const MAX_BYTES = 660_000;
export const MUESTRA_VOZ = "Hola, gracias por escribir a MEDANA Solutions. Este equipo cuesta treinta y dos mil pesos dominicanos. ¿Quieres que te cuente más?";

export function claveVoz() {
  return claveMultimedia({ activo: false, modelo: "", origen: "general" });
}

type ModeloOpenRouter = {
  id: string;
  name?: string;
  output_modalities?: {
    type: string;
    supported_parameters?: { voice?: { values?: string[] }; response_format?: { values?: string[] } };
  }[];
};

export async function modelosVoz() {
  const clave = claveVoz();
  if (!clave) throw new Error("Configura la clave general de OpenRouter.");
  const r = await fetch(BASE + "/models", {
    headers: { Authorization: "Bearer " + clave }, cache: "no-store",
    redirect: "error", signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error("OpenRouter no devolvió el catálogo de voz.");
  const { data } = await r.json() as { data: ModeloOpenRouter[] };
  return data.flatMap(m => {
    const parametros = m.output_modalities?.find(s => s.type === "speech")?.supported_parameters;
    const voces = parametros?.voice?.values;
    if (!Array.isArray(voces) || !voces.length || !parametros?.response_format?.values?.includes("mp3")) return [];
    return [{ id: m.id, nombre: m.name || m.id, voces }];
  });
}

export async function generarVoz(modelo: string, voz: string, texto: string, signal?: AbortSignal) {
  const clave = claveVoz();
  if (!clave) throw new Error("Configura la clave general de OpenRouter.");
  const limite = AbortSignal.timeout(20000);
  const r = await fetch(BASE, {
    method: "POST", cache: "no-store", redirect: "error",
    headers: { Authorization: "Bearer " + clave, "Content-Type": "application/json" },
    body: JSON.stringify({ model: modelo, voice: voz, input: texto, response_format: "mp3" }),
    signal: signal ? AbortSignal.any([signal, limite]) : limite,
  });
  if (!r.ok) throw new Error("OpenRouter no pudo generar la voz (HTTP " + r.status + ").");
  const lector = r.body?.getReader();
  if (!lector) throw new Error("OpenRouter devolvió una respuesta vacía.");
  const partes = [];
  let total = 0;
  while (true) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await lector.cancel();
      throw new Error("La nota de voz supera el tamaño permitido.");
    }
    partes.push(value);
  }
  const audio = prepararArchivo(Buffer.concat(partes), "audio/mpeg");
  if (!audio) throw new Error("OpenRouter no devolvió un MP3 válido.");
  return audio;
}
