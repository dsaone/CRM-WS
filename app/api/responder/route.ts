import { actividad, enviarVoz } from "@/lib/actividad-waha";
import { destinoModoPrueba } from "@/lib/modo-prueba";
import { randomUUID } from "node:crypto";
import type { ErrorApi } from "@/lib/api-tipos";
import { guardarMutaciones, leerLead } from "@/lib/bd";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";
import { explicar, type ErrorExplicado } from "@/lib/errores";
import { ventana24h } from "@/lib/hilo";
import { log, logError, recortar } from "@/lib/log";
import { esEjemplo } from "@/lib/negocio";
import { ErrorWhatsApp, enviarTexto } from "@/lib/whatsapp";

// Lo que escribe el dueño desde la ficha. Sale por WhatsApp desde el número del negocio y queda en
// la conversación como «Tú». Solo cuando no le contesta el asistente: porque lo lleva él («Te toca»)
// o porque el asistente está apagado. Y solo dentro de las 24 h desde el último mensaje del cliente,
// que es lo que deja WhatsApp sin un mensaje aprobado.

export const dynamic = "force-dynamic";

const LARGO_MAXIMO = 4_096;

function error(status: number, mensaje: string, codigo?: ErrorExplicado["codigo"]): Response {
  return Response.json({ ok: false, error: mensaje, ...(codigo ? { codigo } : {}) } satisfies ErrorApi, { status });
}

export async function POST(request: Request) {
  const leido = (await request.json().catch(() => null)) as unknown;
  const cuerpo = (typeof leido === "object" && leido !== null && !Array.isArray(leido) ? leido : {}) as Record<string, unknown>;
  const texto = typeof cuerpo.texto === "string" ? cuerpo.texto.trim() : "";
  const presencia = cuerpo.actividad;
  const voz = typeof cuerpo.audio === "string" && cuerpo.audio.length > 0;
  if (!texto && !voz && !presencia) return error(400, "Escribe el mensaje");
  if ((voz || presencia) && !destinoModoPrueba()) return error(409, "WhatsApp por QR no está activo");
  if (voz && (texto || presencia)) return error(400, "Envía una sola nota de voz");
  if (texto.length > LARGO_MAXIMO) return error(400, `WhatsApp no deja enviar más de ${LARGO_MAXIMO} caracteres`);

  const lead = await leerLead(typeof cuerpo.leadId === "string" ? cuerpo.leadId : "");
  if (!lead) return error(404, "Ese cliente ya no existe");
  if (lead.estado === "spam") return error(409, "Es publicidad: no se le contesta");
  if (esEjemplo(lead)) return error(409, "Es un contacto de ejemplo: no tiene WhatsApp");
  if (lead.silenciadoEn) return error(409, "Ha pedido que no le escribamos por WhatsApp");

  const cfg = await configuracionParaPintar();
  // Mientras le contesta el asistente, escribir a mano lo pisaría.
  if (cfg.sistema.asistente.activo && lead.estado !== "persona") {
    return error(409, "Mientras le contesta tu asistente, no le escribas a mano: pulsa «Lo llevo yo»");
  }
  if (!ventana24h(lead, Date.now()).abierta) {
    return error(409, "Han pasado 24 h desde su último mensaje: WhatsApp solo deja escribirle con un mensaje aprobado.");
  }

  if (presencia) {
    if (presencia !== "abrir" && presencia !== "typing" && presencia !== "paused" && presencia !== "recording") return error(400,"Actividad desconocida");
    if (typeof cuerpo.turno !== "string" || !/^[a-zA-Z0-9-]{1,60}$/.test(cuerpo.turno)) return error(400,"Turno no válido");
    const ids = presencia === "abrir" ? lead.mensajes.filter(m => m.de === "cliente").slice(-1).map(m => m.id) : [];
    await actividad(lead.telefono, presencia, "panel-" + cuerpo.turno, ids);
    return Response.json({ok:true});
  }

  const datos = voz ? String(cuerpo.audio) : "";
  const mime = String(cuerpo.mime ?? "");
  if (voz) {
    if (datos.length > 900000 || !/^[A-Za-z0-9+/]+=*$/.test(datos)) return error(400,"El audio es demasiado grande o no es válido.");
    const b = Buffer.from(datos, "base64");
    if (b.length < 12 || !((mime === "audio/webm" && b.readUInt32BE(0) === 0x1a45dfa3) || (mime === "audio/ogg" && b.toString("ascii",0,4) === "OggS") || (mime === "audio/mp4" && b.toString("ascii",4,8) === "ftyp"))) return error(400, "Formato de audio no compatible.");
  }
  try {
    const wamid = voz ? await enviarVoz(lead.telefono, datos, mime) : await enviarTexto(lead.telefono, texto);
    const ts = Date.now();
    await guardarMutaciones([
      {
        t: "mensaje",
        leadId: lead.id,
        mensaje: { id: wamid || `manual-${randomUUID()}`, de: "agente", texto: voz ? "Nota de voz enviada" : texto, ts, manual: true, entrega: wamid ? "enviado" : undefined },
      },
    ]);
    log(`Respuesta a mano a ${lead.nombre}: ${recortar(texto)}`);
    return Response.json({ ok: true });
  } catch (e) {
    if (voz) return error(502,"No se confirmó la nota. Comprueba WhatsApp antes de reenviar.");
    logError(`al contestar a mano a ${lead.nombre}`, e);
    const explicado = e instanceof ErrorWhatsApp ? e.explicado : explicar("desconocido");
    return error(502, `No se ha enviado: ${explicado.titulo}`, explicado.codigo);
  }
}
