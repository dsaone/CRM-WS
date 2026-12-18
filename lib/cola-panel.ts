import { esEjemplo } from "./negocio";
import type { Bd } from "./tipos";

export interface FalloRespuesta {
  id: string;
  leadId: string;
  nombre: string;
  ts: number;
  texto: string;
  reintentable?: boolean;
  reintento?: import("./tipos").Mensaje["reintento"];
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
    for (const [i, m] of lead.mensajes.entries()) {
      if (m.de === "agente" && !m.manual && m.entrega === "fallido") {
        const avanzo = i < lead.mensajes.length - 1 || lead.mensajes.some(otro =>
          otro.texto === m.texto && (otro.reintento === "reservado" || otro.reintento === "incierto"));
        fallos.push({
          ...cliente, id: m.id, ts: m.ts,
          texto: m.fallo ? "No entregada. " + m.fallo : "WhatsApp indicó que la respuesta no se entregó.",
          reintentable: !m.audio && !m.plantilla && !m.reintento && !avanzo && !lead.silenciadoEn && lead.estado !== "spam",
          reintento: m.reintento,
        });
      }
    }
  }
  return fallos.sort((a, b) => b.ts - a.ts);
}
