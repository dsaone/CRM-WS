import { esEjemplo } from "./negocio";
import type { Bd } from "./tipos";

export interface FalloRespuesta {
  id: string;
  leadId: string;
  nombre: string;
  ts: number;
  texto: string;
}

export function fallosDeRespuesta(leads: Bd["leads"]): FalloRespuesta[] {
  const fallos: FalloRespuesta[] = [];
  for (const lead of Object.values(leads)) {
    if (esEjemplo(lead)) continue;
    const cliente = { leadId: lead.id, nombre: lead.nombre };
    for (const a of lead.actividad ?? []) {
      if (a.id.startsWith("fallo-modelo-") || (a.id.startsWith("fallo-") && a.texto.startsWith("No se ha podido contestar: "))) {
        fallos.push({ ...cliente, id: a.id, ts: a.ts, texto: a.texto });
      }
    }
    for (const m of lead.mensajes) {
      if (m.de === "agente" && !m.manual && m.entrega === "fallido") {
        fallos.push({ ...cliente, id: m.id, ts: m.ts, texto: m.fallo ? "No entregada. " + m.fallo : "WhatsApp indicó que la respuesta no se entregó." });
      }
    }
  }
  return fallos.sort((a, b) => b.ts - a.ts);
}
