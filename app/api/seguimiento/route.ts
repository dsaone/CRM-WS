import { z } from "zod";
import { ES_ID } from "@/lib/archivos-crm";
import { cancelarSeguimiento, listarSeguimientos, programarSeguimientos } from "@/lib/seguimiento-db";

export const dynamic = "force-dynamic";
const id = z.string().regex(ES_ID);
const texto = z.string().trim().min(1).max(1000);
const accion = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("programar"), aprobado: z.literal(true), comun: texto.optional(),
    seleccion: z.array(z.object({ id, texto: texto.optional() })).min(1).max(50) }),
  z.object({ accion: z.literal("cancelar"), id }),
]);

export async function GET(request: Request) {
  const filas = await listarSeguimientos();
  const d = new URL(request.url).searchParams.has("avisos") ? { pendientes: filas.filter(f => f.enviable).length } : filas;
  return Response.json(d, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const r = accion.safeParse(await request.json().catch(() => null));
  if (!r.success) return Response.json({ error: "Revisa la selección y confirma los mensajes." }, { status: 400 });
  const d = r.data;
  if (d.accion === "cancelar") {
    const n = await cancelarSeguimiento(d.id);
    return n ? Response.json({ ok: true }) : Response.json({ error: "Ese envío ya no está programado." }, { status: 409 });
  }
  return Response.json(await programarSeguimientos(d.seleccion, d.comun));
}
