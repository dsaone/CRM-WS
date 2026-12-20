import { z } from "zod";
import { actualizarMultimedia, vistaMultimedia } from "@/lib/multimedia-ia";
import { claveVoz, generarVoz, modelosVoz, MUESTRA_VOZ } from "@/lib/voz-openrouter";

export const dynamic = "force-dynamic";
const seleccion = z.object({
  modelo: z.string().trim().max(180).regex(/^[\w./:@-]*$/),
  voz: z.string().trim().max(180),
});
const solicitud = z.discriminatedUnion("accion", [
  seleccion.extend({ accion: z.literal("muestra") }),
  seleccion.extend({ accion: z.literal("guardar"), activo: z.boolean() }),
]);

function error(mensaje: string, status: number) {
  return Response.json({ error: mensaje }, { status });
}

export async function GET() {
  if (!claveVoz()) return error("Configura la clave general de OpenRouter.", 409);
  try {
    return Response.json(await modelosVoz(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return error("OpenRouter no devolvió el catálogo de voz.", 502);
  }
}

export async function POST(request: Request) {
  const d = solicitud.safeParse(await request.json().catch(() => null));
  if (!d.success) return error("Revisa el modelo y la voz.", 400);
  const { accion, modelo, voz } = d.data;
  if (accion === "muestra" || d.data.activo) {
    if (!claveVoz()) return error("Configura la clave general de OpenRouter.", 409);
    try {
      const modelos = await modelosVoz();
      if (!modelos.find(m => m.id === modelo)?.voces.includes(voz)) {
        return error("Selecciona una voz compatible con el modelo.", 400);
      }
      if (accion === "muestra") {
        const audio = await generarVoz(modelo, voz, MUESTRA_VOZ, request.signal);
        return new Response(new Uint8Array(Buffer.from(audio.datos, "base64")), {
          headers: { "Content-Type": audio.mime, "Cache-Control": "no-store" },
        });
      }
    } catch (e) {
      return error(e instanceof Error ? e.message : "No se pudo consultar OpenRouter.", 502);
    }
  }
  if (d.data.accion !== "guardar") return error("Acción inválida.", 400);
  const activo = d.data.activo;
  try {
    const guardado = await actualizarMultimedia(c => ({ ...c, voz: { activo, modelo, voz } }));
    if (guardado) return Response.json(vistaMultimedia(guardado));
  } catch {
    return error("No se pudo guardar la configuración de voz.", 500);
  }
  return error("No se pudo guardar la configuración de voz.", 500);
}
