import { z } from "zod";
import { ES_ID } from "@/lib/archivos-crm";
import { cancelarSeguimiento, guardarHorasSeguimiento, horasSeguimiento, listarContactosSeguimiento, listarSeguimientos, programarSeguimientos } from "@/lib/seguimiento-db";

export const dynamic = "force-dynamic";
const id = z.string().regex(ES_ID);
const texto = z.string().trim().min(1).max(1000);
const accion = z.discriminatedUnion("accion", [
  z.object({ accion: z.literal("programar"), aprobado: z.literal(true), comun: texto.optional(),
    seleccion: z.array(z.object({ id, texto: texto.optional() })).min(1).max(50) }),
  z.object({ accion: z.literal("cancelar"), id }),
  z.object({ accion: z.literal("plazo"), horas: z.number().int().min(0).max(168) }),
]);

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const ahora = Date.now();
  const contactos = q.has("contactos");
  const filas = await listarSeguimientos(ahora, contactos);
  const d = contactos ? { filas, contactos: await listarContactosSeguimiento(), horas: await horasSeguimiento(), ahora }
    : q.has("avisos") ? { pendientes: new Set(filas.filter(f => f.enviable).map(f => f.leadId)).size } : filas;
  return Response.json(d, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const r = accion.safeParse(await request.json().catch(() => null));
  if (!r.success) return Response.json({ error: "Revisa la selección y confirma los mensajes." }, { status: 400 });
  const d = r.data;
  if (d.accion === "plazo") {
    await guardarHorasSeguimiento(d.horas);
    return Response.json({ ok: true, horas: d.horas });
  }
  if (d.accion === "cancelar") {
    const n = await cancelarSeguimiento(d.id);
    return n ? Response.json({ ok: true }) : Response.json({ error: "Ese envío ya no está programado." }, { status: 409 });
  }
  return Response.json(await programarSeguimientos(d.seleccion, d.comun));
}
