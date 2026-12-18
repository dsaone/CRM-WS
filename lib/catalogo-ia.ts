import { openaiModelCapabilities } from "@ai-sdk/openai";
import { niveles, type Proveedor, type OpcionIA } from "./proveedores";

interface Modelo {
  id: string;
  display_name?: string;
  name?: string;
  supported_parameters?: string[];
  capabilities?: { effort?: Record<string, { supported?: boolean }> };
}

export function opciones(p: Proveedor, datos: Modelo[]): OpcionIA[] {
  return datos.flatMap(m => {
    if (!m.id || m.id.length > 180) return [];
    const params = m.supported_parameters ?? [];
    const oa = openaiModelCapabilities(m.id.replace(/^openai\//, ""))?.endpoints.responses?.capabilities;
    if (p === "openai" && (oa ? !oa.tools.usage : !/^(gpt-[456]|o[134])/.test(m.id) || /audio|transcrib|realtime|search|image|tts|instruct|deep-research/.test(m.id))) return [];
    if (p === "openrouter" && !params.includes("tools")) return [];
    const esfuerzos = niveles.filter(n => {
      if (p === "anthropic") return m.capabilities?.effort?.[n]?.supported === true;
      if (p === "openrouter" && !params.some(x => x === "reasoning" || x === "reasoning_effort")) return false;
      if (oa) return (oa.reasoning.efforts as readonly string[] | undefined)?.includes(n) && !(p === "openrouter" && n === "max");
      return p === "openrouter" && ["low","medium","high"].includes(n);
    });
    return [{ id: m.id, nombre: m.display_name || m.name || m.id, esfuerzos }];
  }).sort((a,b) => a.nombre.localeCompare(b.nombre, "es", { numeric: true }));
}

export async function catalogo(p: Proveedor, clave: string) {
  const url = { openai: "https://api.openai.com/v1/models", anthropic: "https://api.anthropic.com/v1/models?limit=1000", openrouter: "https://openrouter.ai/api/v1/models" }[p];
  const headers = new Headers();
  if (p === "anthropic") {
    headers.set("x-api-key", clave);
    headers.set("anthropic-version", "2023-06-01");
  } else if (clave) headers.set("Authorization","Bearer " + clave);
  const r = await fetch(url, { headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Object.assign(new Error(), {statusCode: r.status});
  return opciones(p, (await r.json()).data);
}
