import { randomUUID } from "node:crypto";
import { guardarReintento, leerLead, reservarReintento } from "@/lib/bd";
import { buzon } from "@/lib/buzon";
import { ventana24h } from "@/lib/hilo";
import { logError } from "@/lib/log";
import { leerModoPrueba, modoWhatsApp } from "@/lib/modo-prueba";
import { estaPermitido } from "@/lib/modo-prueba-reglas";
import { esEjemplo } from "@/lib/negocio";
import { enviarTexto, ErrorWhatsApp } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

function error(status: number, mensaje: string): Response {
  return Response.json({ ok: false, error: mensaje }, { status });
}

export async function POST(request: Request): Promise<Response> {
  const datos = await request.json().catch(() => null);
  const leadId = datos?.leadId;
  const mensajeId = datos?.mensajeId;
  if (typeof leadId !== "string" || typeof mensajeId !== "string" || !leadId || !mensajeId || mensajeId.length > 300) {
    return error(400, "Selecciona una respuesta fallida");
  }

  const lead = await leerLead(leadId);
  if (!lead) return error(404, "Ese cliente ya no existe");
  if (lead.silenciadoEn || lead.estado === "spam" || esEjemplo(lead)) return error(409, "Este contacto no puede recibir respuestas");
  if (!ventana24h(lead, Date.now()).abierta) return error(409, "Han pasado 24 horas desde el último mensaje del cliente");
  const cola = buzon.estado();
  if (cola.activo?.telefono === lead.telefono || cola.pendientes.some(chat => chat.telefono === lead.telefono)) {
    return error(409, "La conversación tiene un turno en curso. Espera a que termine");
  }

  const porQr = modoWhatsApp() === "prueba";
  const originalQr = /^(?:wamid\.prueba\.|rechazo-waha-)/.test(mensajeId);
  if (porQr !== originalQr) return error(409, "La conexión de WhatsApp cambió desde el envío original");
  if (porQr && !estaPermitido(lead.telefono, leerModoPrueba()?.permitidos ?? [])) return error(409, "Este número no está en la lista de permitidos");

  const anterior = await reservarReintento(leadId, mensajeId);
  if (!anterior) return error(409, "El mensaje ya se atendió, tiene un envío por verificar o la conversación avanzó. Revisa el chat");

  try {
    const id = await enviarTexto(lead.telefono, anterior.texto);
    if (!id) throw new Error("WhatsApp no devolvió el ID del mensaje");
    await guardarReintento(leadId, mensajeId, "enviado", {
      id, de: "agente", texto: anterior.texto, ts: Date.now(), entrega: "enviado",
    });
    return Response.json({ ok: true });
  } catch (e) {
    logError("al reintentar una respuesta", e);
    if (e instanceof ErrorWhatsApp && e.rechazoConfirmado) {
      await guardarReintento(leadId, mensajeId, "rechazado", {
        id: (porQr ? "rechazo-waha-" : "rechazo-meta-") + randomUUID(),
        de: "agente", texto: anterior.texto, ts: Date.now(), entrega: "fallido", fallo: e.explicado.titulo,
      });
      return error(502, "WhatsApp volvió a rechazar la respuesta. Revisa el nuevo fallo antes de intentarlo otra vez");
    }
    // Si el proceso cae aquí, «reservado» también impide un segundo envío.
    await guardarReintento(leadId, mensajeId, "incierto").catch(err => logError("al guardar el resultado del reintento", err));
    return error(502, "WhatsApp no confirmó el envío. Comprueba la conversación antes de volver a escribir");
  }
}
