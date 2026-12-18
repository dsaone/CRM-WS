import { ES_ID, respuestaArchivo } from "@/lib/archivos-crm";
import { leerArchivo } from "@/lib/tienda-db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const archivo = ES_ID.test(id) ? await leerArchivo(id) : null;
  return archivo ? respuestaArchivo(archivo) : new Response(null, { status: 404 });
}
