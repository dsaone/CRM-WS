import { z } from "zod";
import { ES_ID, MAX_FOTO, prepararArchivo } from "@/lib/archivos-crm";
import { ErrorInventario, guardarArticulo, leerInventario, registrarMovimiento } from "@/lib/tienda-db";
import { MAX_BYTES_GALERIA, MAX_FOTOS_ARTICULO } from "@/lib/tienda";
import { camposDeCategoria, categoriasCatalogo } from "@/lib/ficha-catalogo";

export const dynamic = "force-dynamic";
const id = z.string().regex(ES_ID);
const precio = z.number().int().min(0).max(100_000_000);
const archivo = z.object({ mime: z.enum(["image/jpeg", "image/png", "image/webp"]), datos: z.string().min(4).max(Math.ceil(MAX_FOTO / 3) * 4).regex(/^[a-zA-Z0-9+/]+={0,2}$/) });
const accion = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("guardar"), id: id.optional(), sku: z.string().trim().min(1).max(48).regex(/^[^\r\n]+$/).transform(s => s.toUpperCase()),
    nombre: z.string().trim().min(1).max(100), categoria: z.string().trim().min(1).max(60),
    descripcion: z.string().trim().max(2000), visible: z.boolean(), precio,
    descuentoPorcentaje: z.number().int().min(0).max(95).optional(),
    entregaEstimada: z.string().trim().max(120).optional(),
    tipoCatalogo: z.enum(["producto", "servicio"]).optional(),
    especificaciones: z.record(z.string().max(40), z.string().trim().max(240)).optional(),
    fichaAtencion: z.object({
      incluye: z.string().trim().max(700).optional(),
      requisitos: z.string().trim().max(700).optional(),
      entrega: z.string().trim().max(700).optional(),
      cierre: z.string().trim().max(240).optional(),
    }).optional(),
    foto: archivo.nullish(),
    galeria: z.array(z.union([z.object({ id }), archivo])).max(MAX_FOTOS_ARTICULO).optional(),
    fotosAnteriores: z.array(id).max(MAX_FOTOS_ARTICULO).optional(),
  }),
  z.object({
    accion: z.literal("movimiento"), id, articuloId: id, tipo: z.enum(["entrada", "venta"]),
    cantidad: z.number().int().min(1).max(10_000), unitario: precio,
  }),
]);

export async function GET() {
  return Response.json(await leerInventario(), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const r = accion.safeParse(await request.json().catch(() => null));
  if (!r.success) return Response.json({ error: "Revisa los datos del artículo o movimiento." }, { status: 400 });
  const d = r.data;
  try {
    if (d.accion === "movimiento") await registrarMovimiento(d);
    else {
      if (d.tipoCatalogo === "servicio" && !categoriasCatalogo.servicio.some(c => c === d.categoria) ||
          Object.keys(d.especificaciones ?? {}).some(c => !Object.hasOwn(camposDeCategoria(d.categoria), c))) {
        return Response.json({ error: "Revisa la categoría y sus especificaciones." }, { status: 400 });
      }
      const foto = d.foto ? prepararArchivo(Buffer.from(d.foto.datos, "base64"), d.foto.mime) : d.foto;
      if (d.foto && !foto) return Response.json({ error: "Usa una imagen JPEG, PNG o WebP de hasta 2,5 MB." }, { status: 400 });
      let bytes = 0;
      const galeria = d.galeria?.map(entrada => {
        if ("id" in entrada) return entrada;
        const datos = Buffer.from(entrada.datos, "base64");
        bytes += datos.length;
        return prepararArchivo(datos, entrada.mime);
      });
      if (bytes > MAX_BYTES_GALERIA || galeria?.some(f => !f)) {
        return Response.json({ error: "Usa fotos JPEG, PNG o WebP de hasta 2,5 MB cada una y 4,5 MB por carga." }, { status: 400 });
      }
      await guardarArticulo({ ...d, foto, galeria: galeria?.filter(f => f !== null) });
    }
    return Response.json({ ok: true });
  } catch (e) {
    const repetido = (e as { code?: string })?.code === "23505";
    if (e instanceof ErrorInventario || repetido) {
      return Response.json({ error: e instanceof ErrorInventario ? e.message : "Ese código ya está registrado." }, { status: 409 });
    }
    throw e;
  }
}
