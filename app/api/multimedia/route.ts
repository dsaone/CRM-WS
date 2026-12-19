import { z } from "zod";
import { actualizarMultimedia, claveMultimedia, leerMultimedia, modelosMultimedia, urlWhisperLocal, vistaMultimedia } from "@/lib/multimedia-ia";
import { MAX_PROMPT_IMAGEN, MAX_VOCABULARIO_AUDIO } from "@/lib/multimedia-ajustes";
export const dynamic = "force-dynamic";
const canal = z.enum(["imagen", "audio"]);
const ajuste = z.object({
  canal, activo: z.boolean(), modelo: z.string().trim().max(180).regex(/^[\w./:@-]*$/),
  origen: z.enum(["general", "propia"]), clave: z.string().trim().max(500).regex(/^\S*$/).optional(),
  prompt: z.string().trim().max(MAX_PROMPT_IMAGEN).optional(),
  vocabulario: z.string().trim().max(MAX_VOCABULARIO_AUDIO).optional(),
  motor: z.enum(["openrouter", "whisper-local"]).optional(),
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
  if (!d.success) return Response.json({ error: "Revisa el modelo, la clave y la longitud de las instrucciones." }, { status: 400 });
  const { canal, clave, prompt, vocabulario, motor, ...v } = d.data;
  let error = "Para activar la función elige un modelo y guarda una clave de OpenRouter.";
  const c = await actualizarMultimedia(anterior => {
    const motorAudio = motor ?? anterior.audio.motor ?? "openrouter";
    const modalidad = canal === "imagen"
      ? { prompt: prompt ?? anterior.imagen.prompt }
      : { motor: motorAudio, vocabulario: vocabulario ?? anterior.audio.vocabulario };
    const siguiente = { ...v, ...modalidad, configurado: true, clave: clave ?? anterior[canal].clave };
    if (v.activo && canal === "audio" && motorAudio === "whisper-local") {
      if (!urlWhisperLocal()) {
        error = "Whisper local no está configurado en este servidor.";
        return null;
      }
    } else if (v.activo && (!v.modelo || !claveMultimedia(siguiente))) return null;
    return { ...anterior, [canal]: siguiente };
  });
  if (!c) return Response.json({ error }, { status: 400 });
  return Response.json(vistaMultimedia(c));
}
