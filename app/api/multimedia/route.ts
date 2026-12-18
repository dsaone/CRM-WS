import { z } from "zod";
import { actualizarMultimedia, claveMultimedia, leerMultimedia, modelosMultimedia, vistaMultimedia } from "@/lib/multimedia-ia";
export const dynamic = "force-dynamic";
const canal = z.enum(["imagen", "audio"]);
const ajuste = z.object({
  canal, activo: z.boolean(), modelo: z.string().trim().max(180).regex(/^[\w./:@-]*$/),
  origen: z.enum(["general", "propia"]), clave: z.string().trim().max(500).regex(/^\S*$/).optional(),
});

export async function GET(request: Request) {
  const q = canal.safeParse(new URL(request.url).searchParams.get("modelos"));
  if (!q.success) return Response.json(vistaMultimedia(), { headers: { "Cache-Control": "no-store" } });
  try {
    return Response.json(await modelosMultimedia(q.data, claveMultimedia(leerMultimedia()[q.data])));
  } catch {
    return Response.json({ error: "OpenRouter no devolvió el catálogo de modelos." }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const d = ajuste.safeParse(await request.json().catch(() => null));
  if (!d.success) return Response.json({ error: "Revisa la clave y el modelo." }, { status: 400 });
  const { canal, clave, ...v } = d.data;
  const c = await actualizarMultimedia(anterior => {
    const siguiente = { ...v, configurado: true, clave: clave ?? anterior[canal].clave };
    if (v.activo && (!v.modelo || !claveMultimedia(siguiente))) return null;
    return { ...anterior, [canal]: siguiente };
  });
  if (!c) return Response.json({ error: "Para activar la función elige un modelo y guarda una clave de OpenRouter." }, { status: 400 });
  return Response.json(vistaMultimedia(c));
}
