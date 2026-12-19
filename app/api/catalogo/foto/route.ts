import { ES_ID, respuestaArchivo } from "@/lib/archivos-crm";
import { leerFotoVisible } from "@/lib/tienda-db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const p = new URL(request.url).searchParams;
  const id = p.get("id") ?? "";
  const articulo = p.get("articulo") ?? "";
  if (!ES_ID.test(id) || !ES_ID.test(articulo)) return new Response(null, { status: 404 });
  const foto = await leerFotoVisible(articulo, id);
  return foto ? respuestaArchivo(foto) : new Response(null, { status: 404 });
}
