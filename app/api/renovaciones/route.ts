import { z } from "zod";
import { fechaEn } from "@/lib/agenda";
import { ES_ID } from "@/lib/archivos-crm";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";
import { avisosRenovaciones, guardarVigencia, listarRenovaciones } from "@/lib/renovaciones-db";
import { ErrorVenta } from "@/lib/ventas-db";

export const dynamic = "force-dynamic";
const entrada = z.object({ id: z.string().regex(ES_ID), activacion: z.string().length(10), vencimiento: z.string().length(10) });
const diaDelNegocio = async () => fechaEn(new Date(), (await configuracionParaPintar()).calendario.zona).fecha;

export async function GET(request: Request) {
  const hoy = await diaDelNegocio();
  const resumen = new URL(request.url).searchParams.has("avisos");
  const datos = resumen ? await avisosRenovaciones(hoy) : { hoy, renovaciones: await listarRenovaciones(hoy) };
  return Response.json(datos, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const r = entrada.safeParse(await request.json().catch(() => null));
  if (!r.success) return Response.json({ error: "Revisa las fechas de la suscripción." }, { status: 400 });
  try {
    await guardarVigencia(r.data.id, r.data.activacion, r.data.vencimiento, await diaDelNegocio());
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof ErrorVenta) return Response.json({ error: e.message }, { status: 409 });
    throw e;
  }
}
