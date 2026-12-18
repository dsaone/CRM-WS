import { z } from "zod";
import { catalogo } from "@/lib/catalogo-ia";
import { buscar, cuenta, guardarIA, indice, leerIA, probarMotor, vistaIA } from "@/lib/motor-ia";
import { niveles, proveedores } from "@/lib/proveedores";
import { configuracionActiva } from "@/lib/configuracion-servidor";
import { modeloEfectivo } from "@/lib/configuracion";

export const dynamic = "force-dynamic";
const json = (dato: unknown, status = 200) => Response.json(dato, { status, headers: { "Cache-Control": "no-store" } });
const fallo = (error: string) => json({error}, 400);
const entrada = z.object({
  accion: z.enum(["listar","activar","pinecone","quitar"]),
  proveedor: z.enum(proveedores).default("anthropic"),
  clave: z.string().trim().max(2048).regex(/^\S*$/).default(""),
  modelo: z.string().max(180).default(""),
  esfuerzo: z.enum(["auto", ...niveles]).default("auto"),
  codigo: z.string().trim().max(2048).default(""),
  verificador: z.string().max(128).default(""),
  host: z.string().max(260).optional(), campo: z.string().max(80).optional(), espacio: z.string().max(128).optional(),
});

async function estado() {
  const anterior = await configuracionActiva().then(({config}) => modeloEfectivo(config.sistema, process.env.MODELO)).catch(() => process.env.MODELO);
  return json(vistaIA(leerIA(), anterior));
}
export async function GET() { return estado(); }

export async function POST(request: Request) {
  const parsed = entrada.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fallo("Revisa los campos y la clave.");
  const d = parsed.data, p = d.proveedor;
  const antes = process.env.CRM_IA;
  const c = leerIA();
  try {
    if (d.accion === "quitar") delete c.pinecone;
    else if (d.accion === "pinecone") {
      const i = indice.safeParse({ ...d, clave: d.clave || (c.pinecone && c.pinecone.host === d.host ? c.pinecone.clave : "") });
      if (!i.success) return fallo("Revisa la clave, el host de Pinecone, el espacio de nombres y el campo de texto.");
      const docs = await buscar(i.data, "Información del negocio");
      if (!docs.length) return fallo("Pinecone no devolvió texto. Revisa el campo y el espacio de nombres.");
      c.pinecone = i.data;
    } else {
      let clave = d.clave || cuenta(c, p).clave;
      if (p === "openrouter" && d.codigo && d.accion === "activar") {
        if (!/^[\w-]{43,128}$/.test(d.verificador)) return fallo("Inicia de nuevo la autorización.");
        const r = await fetch("https://openrouter.ai/api/v1/auth/keys", {
          method: "POST", headers: {"Content-Type":"application/json"}, redirect: "error", signal: AbortSignal.timeout(15000),
          body: JSON.stringify({code: d.codigo, code_verifier: d.verificador, code_challenge_method: "S256"}),
        });
        if (!r.ok) return fallo("El código no es válido o ha caducado. Vuelve a conectar OpenRouter.");
        clave = (await r.json()).key;
      }
      if (!clave && (p !== "openrouter" || d.accion !== "listar")) return fallo("Introduce tu clave o conecta tu cuenta.");
      const lista = await catalogo(p, clave);
      if (d.accion === "listar") return json({lista});
      const opcion = lista.find(m => m.id === d.modelo);
      if (!opcion || (d.esfuerzo !== "auto" && !opcion.esfuerzos.includes(d.esfuerzo))) return fallo("Actualiza los modelos y revisa el esfuerzo.");
      if (!await probarMotor(p, d.modelo, clave, d.esfuerzo)) return fallo("El modelo no confirmó el uso de herramientas. Prueba otro modelo o un esfuerzo menor.");
      c.cuentas[p] = { modelo: d.modelo, clave, esfuerzo: d.esfuerzo };
      c.activo = p;
    }
    if (antes !== process.env.CRM_IA) return fallo("Los ajustes cambiaron en otra pestaña. Recarga la página.");
    await guardarIA(c);
    return estado();
  } catch (e) {
    const status = (e as {statusCode?:number})?.statusCode;
    if (d.accion === "pinecone") return fallo("No se pudo consultar Pinecone. Verifica el host, la clave y que el índice acepte búsquedas por texto.");
    if (status === 401 || status === 403) return fallo("El proveedor rechazó la clave o el acceso al modelo.");
    if (status === 402 || status === 429) return fallo("Revisa el saldo y los límites de tu cuenta.");
    return fallo("No se completó la operación. Revisa la conexión, el modelo y el esfuerzo. Si usaste un código, solicita uno nuevo.");
  }
}
