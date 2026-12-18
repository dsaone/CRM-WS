import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, tool } from "ai";
import { z } from "zod";
import { guardarClave } from "./claves";
import { sugerencias, type Esfuerzo, type Proveedor, type EstadoIA } from "./proveedores";

export const indice = z.object({
  host: z.string().trim().toLowerCase().transform(s => s.replace(/^https:\/\//, "").replace(/\/$/, "")).pipe(z.string().max(250).regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.svc\.(?:[a-z0-9-]+\.)+pinecone\.io$/)),
  espacio: z.string().trim().max(128).regex(/^[\w-]*$/),
  campo: z.string().trim().regex(/^[\w-]{1,80}$/),
  clave: z.string().trim().min(8).max(1024).regex(/^\S+$/),
});
type Indice = z.infer<typeof indice>;
export type ConfigIA = {
  activo: Proveedor;
  cuentas: Partial<Record<Proveedor, { modelo: string; clave: string; esfuerzo: Esfuerzo }>>;
  pinecone?: Indice;
};

export function leerIA(): ConfigIA {
  const valor = process.env.CRM_IA;
  if (!valor) return { activo: "anthropic", cuentas: {} };
  return JSON.parse(Buffer.from(valor, "base64url").toString("utf8"));
}

export function cuenta(c: ConfigIA, p: Proveedor, anterior?: string) {
  return c.cuentas[p] ?? {
    esfuerzo: "auto" as const,
    modelo: p === "anthropic" && anterior ? anterior : sugerencias[p][0],
    clave: p === "anthropic" ? process.env.ANTHROPIC_API_KEY || "" : "",
  };
}

export function vistaIA(c: ConfigIA, anterior?: string): EstadoIA {
  const a = cuenta(c, "anthropic", anterior), o = cuenta(c, "openai"), r = cuenta(c, "openrouter");
  const i = c.pinecone;
  return {
    activo: c.activo,
    esfuerzos: { anthropic: a.esfuerzo, openai: o.esfuerzo, openrouter: r.esfuerzo },
    modelos: { anthropic: a.modelo, openai: o.modelo, openrouter: r.modelo },
    guardadas: { anthropic: !!a.clave, openai: !!o.clave, openrouter: !!r.clave },
    pinecone: i ? { host: i.host, espacio: i.espacio, campo: i.campo } : null,
  };
}

export async function guardarIA(c: ConfigIA) {
  const valor = Buffer.from(JSON.stringify(c)).toString("base64url");
  const resultado = await guardarClave("CRM_IA", valor);
  if (!resultado.ok) throw new Error("No se pudo guardar la configuración");
}

export function motor(p: Proveedor, m: string, clave: string, esfuerzo: Esfuerzo) {
  if (p === "anthropic") return createAnthropic({ apiKey: clave })(m);
  if (p === "openai") return createOpenAI({ apiKey: clave }).responses(m);
  return createOpenAI({ apiKey: clave, baseURL: "https://openrouter.ai/api/v1", name: "openrouter",
    fetch: (url, init) => {
      if (typeof init?.body !== "string" || esfuerzo === "auto") return fetch(url, init);
      const body = JSON.parse(init.body);
      body.reasoning = { effort: esfuerzo };
      return fetch(url, { ...init, body: JSON.stringify(body) });
    } }).chat(m);
}

export function ajustes(p: Proveedor, esfuerzo: Esfuerzo): Record<string, Record<string, string | boolean>> {
  if (p === "openai") return { openai: { store: false, strictJsonSchema: false, ...(esfuerzo === "auto" ? {} : { reasoningEffort: esfuerzo }) } };
  if (p === "anthropic" && esfuerzo !== "auto") return { anthropic: { effort: esfuerzo } };
  return {};
}

export async function probarMotor(p: Proveedor, modelo: string, clave: string, esfuerzo: Esfuerzo) {
  const respuesta = await generateText({
    model: motor(p, modelo, clave, esfuerzo),
    prompt: "Llama a confirmar con el texto ok.",
    tools: { confirmar: tool({ description: "Confirma la conexión", inputSchema: z.object({ texto: z.string() }) }) },
    toolChoice: "required", maxRetries: 0, maxOutputTokens: 512,
    abortSignal: AbortSignal.timeout(25000),
    providerOptions: ajustes(p, esfuerzo),
  });
  return respuesta.toolCalls.some(t => t.toolName === "confirmar" && !t.invalid);
}

export async function buscar(i: Indice, texto: string, senal?: AbortSignal): Promise<string[]> {
  const ns = encodeURIComponent(i.espacio || "__default__");
  const r = await fetch("https://" + i.host + "/records/namespaces/" + ns + "/search", {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { "Api-Key": i.clave, "Content-Type": "application/json", "X-Pinecone-Api-Version": "2025-10" },
    body: JSON.stringify({ query: { inputs: { text: texto.slice(0, 1500) }, top_k: 3 }, fields: [i.campo] }),
    signal: AbortSignal.any([AbortSignal.timeout(4500), ...(senal ? [senal] : [])]),
  });
  if (!r.ok) throw new Error("Pinecone no disponible");
  const hits = (await r.json()).result.hits as { fields?: Record<string, unknown> }[];
  return hits.slice(0, 3).flatMap(h => {
    const dato = h.fields?.[i.campo];
    return typeof dato === "string" && dato.trim() ? [dato.slice(0, 1500)] : [];
  });
}
