import { firmaFotoValida, respuestaArchivo } from "@/lib/archivos-crm";
import { leerArchivo } from "@/lib/tienda-db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const p = new URL(request.url).searchParams;
  const id = p.get("id") ?? "";
  if (!firmaFotoValida(id, p.get("exp") ?? "", p.get("firma") ?? "")) return new Response(null, { status: 404 });
  const foto = await leerArchivo(id, true);
  return foto ? respuestaArchivo(foto) : new Response(null, { status: 404 });
}
