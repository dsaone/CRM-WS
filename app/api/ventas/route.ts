import { z } from "zod";
import { ES_ID } from "@/lib/archivos-crm";
import { abrir } from "@/lib/bd";
import { abrirOportunidad, cambiarOportunidad, ErrorVenta, oportunidades } from "@/lib/ventas-db";
import { avisarCambio } from "@/lib/eventos";

export const dynamic = "force-dynamic";
const id = z.string().regex(ES_ID);
const accion = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("crear"), leadId: z.string().min(1).max(220), articuloId: id.nullable() }),
  z.object({ accion: z.literal("vincular"), id, articuloId: id }),
  z.object({ accion: z.literal("avanzar"), id, etapa: z.enum(["nueva","interes","oferta","pago"]), importe: z.number().int().min(0).max(100_000_000).optional() }),
  z.object({ accion: z.literal("comprobante"), id, mensajeId: z.string().min(1).max(500), referencia: z.string().trim().max(150) }),
  z.object({ accion: z.literal("confirmar"), id, revisado: z.literal(true), avisar: z.boolean().optional(), devolver: z.boolean().optional() }),
  z.object({ accion: z.literal("pospago"), id, avisar: z.boolean().optional(), devolver: z.boolean().optional() }),
  z.object({ accion: z.literal("modalidad-pedido"), id, modalidad: z.enum(["envio","retiro"]) }),
  z.object({ accion: z.literal("completar-pedido"), id }),
  z.object({ accion: z.literal("perder"), id, motivo: z.string().trim().min(1).max(150) }),
]);

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("comprobantes");
  const headers = { "Cache-Control": "no-store" };
  if (q === null) return Response.json(await oportunidades(), { headers });
  if (!ES_ID.test(q)) return Response.json({ error: "Oportunidad inválida." }, { status: 400 });
  const fotos = await (await abrir()).filas(`SELECT m.id AS "mensajeId", f.id AS "archivoId", m.ts, m.texto
    FROM oportunidades_crm o JOIN mensajes m ON m.lead_id=o.lead_id JOIN archivos_crm f ON f.id=m.adjunto->>'id' AND f.lead_id=m.lead_id
    WHERE o.id=$1 AND m.de='cliente' AND f.mime LIKE 'image/%' ORDER BY m.ts DESC, m.orden DESC LIMIT 60`, [q]);
  return Response.json(fotos, { headers });
}

export async function POST(request: Request) {
  const resultado = accion.safeParse(await request.json().catch(() => null));
  if (!resultado.success) return Response.json({ error: "Revisa los datos de la oportunidad." }, { status: 400 });
  try {
    const d = resultado.data;
    if (d.accion === "crear") return Response.json({ id: await abrirOportunidad(d.leadId, d.articuloId) });
    await cambiarOportunidad(d);
    if ((d.accion === "confirmar" || d.accion === "pospago") && d.devolver) avisarCambio("leads");
    return Response.json({ ok: true });
  } catch (error) {
    const mensaje = error instanceof ErrorVenta ? error.message : (error as { code?: string }).code === "23505"
      ? "Ya hay una oportunidad abierta para ese cliente y artículo." : null;
    if (mensaje) return Response.json({ error: mensaje }, { status: 409 });
    throw error;
  }
}
