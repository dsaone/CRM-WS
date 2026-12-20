import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { MarcoCatalogo } from "@/app/catalogo-marco";
import { ConsultarArticulo, Disponibilidad, GaleriaProducto } from "@/cliente/catalogo-publico";
import { ES_ID } from "@/lib/archivos-crm";
import { enlaceWhatsApp } from "@/lib/configuracion";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";
import { cifrasDeLaTienda } from "@/lib/numero-web";
import { consultaDeTienda, detalleArticulo, importeTienda } from "@/lib/tienda";
import { articuloVisible } from "@/lib/tienda-db";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const a = ES_ID.test(id) ? await articuloVisible(id) : null;
  return a ? { title: a.nombre, description: a.descripcion || a.categoria } : { title: "Artículo no disponible" };
}

export default async function DetalleArticulo({ params }: Props) {
  const { id } = await params;
  if (!ES_ID.test(id)) notFound();
  const [articulo, c, numero] = await Promise.all([articuloVisible(id), configuracionParaPintar(), cifrasDeLaTienda()]);
  if (!articulo) notFound();
  const contacto = enlaceWhatsApp(numero, consultaDeTienda(c.negocio.nombre));
  const detalle = detalleArticulo(articulo);

  return (
    <MarcoCatalogo nombre={c.negocio.nombre} logo={c.negocio.logoUrl} contacto={contacto}>
      <main className="mx-auto max-w-7xl px-5 pt-7 pb-16 sm:px-8">
        <Link href="/#catalogo" prefetch={false} className="mb-6 inline-flex min-h-10 items-center gap-2 text-sm font-medium hover:text-[#453bc4]">
          <ArrowLeft aria-hidden className="size-4" /> Volver al catálogo
        </Link>
        <div className="grid grid-cols-1 items-start gap-7 md:grid-cols-2 md:gap-12">
          <GaleriaProducto articulo={articulo} />
          <section className="min-w-0 space-y-5 md:pt-4">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[#545b79]">
              <span>{articulo.categoria}</span><span>SKU {articulo.sku}</span>
            </div>
            <h1 className="break-words text-[clamp(2rem,4.2vw,3.8rem)] font-semibold leading-[1.06] tracking-[-0.05em]">{articulo.nombre}</h1>
            <div className="flex flex-wrap items-center gap-4">
              <p className="text-3xl font-semibold">{importeTienda(articulo.precio)}</p>
              <Disponibilidad stock={articulo.stock} servicio={articulo.tipoCatalogo === "servicio"} />
            </div>
            {detalle && <p className="border-t border-[#dce1f0] pt-5 leading-relaxed whitespace-pre-wrap text-[#545b79]">{detalle}</p>}
            <ConsultarArticulo articulo={articulo} numero={numero} />
          </section>
        </div>
      </main>
    </MarcoCatalogo>
  );
}
