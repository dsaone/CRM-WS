export const proveedores = ["anthropic", "openai", "openrouter"] as const;
export type Proveedor = typeof proveedores[number];
export const nombres = { anthropic: "Claude", openai: "OpenAI", openrouter: "OpenRouter" };
export const niveles = ["none","minimal","low","medium","high","xhigh","max"] as const;
export type Esfuerzo = typeof niveles[number] | "auto";
export type OpcionIA = { id: string; nombre: string; esfuerzos: Esfuerzo[] };
export const etiquetas = { auto: "Automático", none: "Sin razonamiento", minimal: "Mínimo", low: "Bajo", medium: "Medio", high: "Alto", xhigh: "Muy alto", max: "Máximo" };
export const sugerencias = {
  anthropic: ["claude-haiku-5-5", "claude-sonnet-5-5"],
  openai: ["gpt-4.1-mini", "gpt-4.1", "gpt-5-mini"],
  openrouter: ["openai/gpt-4.1-mini", "google/gemini-2.5-flash", "openai/gpt-5-mini"],
};
export interface EstadoIA {
  activo: Proveedor;
  esfuerzos: Record<Proveedor, Esfuerzo>;
  modelos: Record<Proveedor, string>;
  guardadas: Record<Proveedor, boolean>;
  pinecone: { host: string; espacio: string; campo: string } | null;
}
