import { buzon } from "@/lib/buzon";
import { leerBdConConfiguracion } from "@/lib/configuracion-servidor";

export const dynamic = "force-dynamic";

export async function GET() {
  const bd = await leerBdConConfiguracion();
  return Response.json({ ...bd, cola: buzon.estado() }, { headers: { "Cache-Control": "no-store" } });
}
