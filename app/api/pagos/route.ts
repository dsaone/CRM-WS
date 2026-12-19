import { z } from "zod";
import { guardarAjustesPagos, leerAjustesPagos } from "@/lib/bd";
import { esquemaPagos } from "@/lib/pagos";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const solicitud = z.object({ pagos: esquemaPagos, revision: z.number().int().nonnegative().max(2_147_483_646) });

export async function GET() {
  return Response.json(await leerAjustesPagos(), { headers });
}

export async function POST(request: Request) {
  const datos = solicitud.safeParse(await request.json().catch(() => null));
  if (!datos.success) {
    const problema = datos.error.issues[0];
    const campo = problema?.path[1];
    const fila = problema?.path[2];
    const error = problema?.path.includes("imagen")
      ? "No se pudo guardar la imagen del medio de pago. Vuelve a elegir una imagen cuadrada."
      : campo === "cuentas" && typeof fila === "number"
      ? `Revisa el banco, el titular y el número de la cuenta ${fila + 1}.`
      : problema?.code === "custom" ? problema.message
        : campo === "paypal" ? "Revisa el correo y el enlace PayPal.Me."
          : "Revisa los datos y el límite de diez cuentas bancarias.";
    return Response.json({ error }, { status: 400, headers });
  }
  const { pagos, revision } = datos.data;
  if (!(await guardarAjustesPagos(pagos, revision))) {
    return Response.json({ error: "Los medios de pago cambiaron en otra pestaña. Recarga los datos antes de guardar." }, { status: 409, headers });
  }
  return Response.json({ pagos, revision: revision + 1 }, { headers });
}
