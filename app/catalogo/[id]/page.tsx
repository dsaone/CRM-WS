import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Headset, ShieldCheck, Truck } from "lucide-react";
import { MarcoCatalogo } from "@/app/catalogo-marco";
import { ConsultarArticulo, Disponibilidad, GaleriaProducto } from "@/cliente/catalogo-publico";
import { ES_ID } from "@/lib/archivos-crm";
import { enlaceWhatsApp } from "@/lib/configuracion";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";
import { camposDeCategoria } from "@/lib/ficha-catalogo";
import { cifrasDeLaTienda } from "@/lib/numero-web";
import { consultaDeTienda, importeTienda, precioReferenciaArticulo, type Articulo } from "@/lib/tienda";
import { articuloVisible } from "@/lib/tienda-db";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

// Copias de servidor de las del catálogo: las funciones de un módulo "use client" no se pueden llamar aquí.
const esServicio = (a: Articulo) => a.tipoCatalogo === "servicio";
const etiquetaServicio = (a: Articulo) => (a.categoria === "Suscripciones" || a.categoria === "Licencias" ? "Suscripción" : "Servicio");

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
  const servicio = esServicio(articulo);
  const campos = camposDeCategoria(articulo.categoria);
  const ficha = Object.entries(campos).flatMap(([k, nombre]) => articulo.especificaciones?.[k] ? [{ nombre, valor: articulo.especificaciones[k] }] : []);
  const periodo = servicio ? articulo.especificaciones?.duracion?.trim() : "";
  const referencia = precioReferenciaArticulo(articulo.precio, articulo.descuentoPorcentaje);
  const descuento = referencia ? articulo.descuentoPorcentaje : 0;
  const garantias = servicio
    ? [{ Icono: Headset, texto: "Activación guiada y soporte por WhatsApp" }]
    : [{ Icono: ShieldCheck, texto: "Garantía y respaldo técnico" }, { Icono: Truck, texto: "Envíos y entrega coordinada" }];

  return (
    <MarcoCatalogo nombre={c.negocio.nombre} logo={c.negocio.logoUrl} contacto={contacto}>
      <div className="border-b border-[var(--st-line)] bg-[var(--st-card)]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3.5 text-[13.5px] sm:px-8">
          <Link href="/#catalogo" prefetch={false} className="st-enlace inline-flex items-center gap-2 font-medium">
            <ArrowLeft aria-hidden className="size-4" /> Volver al catálogo
          </Link>
          <span className="truncate text-[var(--st-muted)]">{articulo.categoria} · SKU {articulo.sku}</span>
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-5 pt-8 pb-16 sm:px-8 sm:pt-10">
        <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-[1.06fr_1fr] md:gap-12 lg:gap-16">
          <GaleriaProducto articulo={articulo} />
          <section className="min-w-0 md:sticky md:top-24">
            <div className="flex flex-wrap items-center gap-2">
              {servicio && <span className="st-badge st-badge-servicio">{etiquetaServicio(articulo)}</span>}
              <span className="st-badge border border-[var(--st-line)] bg-[var(--st-card)] text-[var(--st-muted)]">{articulo.categoria}</span>
              <Disponibilidad stock={articulo.stock} servicio={servicio} />
            </div>
            <h1 className="st-display mt-4 text-[clamp(1.9rem,3.6vw,3.1rem)] leading-[1.08] font-extrabold tracking-[-0.035em] break-words text-balance">
              {articulo.nombre}
            </h1>
            <p className="mt-2 text-[13px] text-[var(--st-muted)]">Referencia: {articulo.sku}</p>

            <div className="mt-6 rounded-2xl border border-[var(--st-line)] bg-[var(--st-card)] p-5">
              <p className="text-[12px] font-medium text-[var(--st-muted)]">Precio</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="st-precio text-[34px] leading-none font-extrabold text-[var(--st-brand)]">{importeTienda(articulo.precio)}</span>
                {referencia && <span className="st-precio text-[20px] font-medium text-[#7b8798] line-through">{importeTienda(referencia)}</span>}
                {periodo && <span className="text-[15px] font-medium text-[var(--st-muted)]">/ {periodo}</span>}
              </p>
              {Boolean(descuento) && <p className="mt-2 text-[14.5px] font-medium text-[var(--st-brand)]">{descuento}% de descuento aplicado.</p>}
              {articulo.entregaEstimada && (
                <p className="mt-1.5 text-[14.5px] text-[var(--st-ok)]">
                  Entrega estimada <strong className="font-semibold">{articulo.entregaEstimada}</strong>
                </p>
              )}
              <div className="mt-5">
                <ConsultarArticulo articulo={articulo} numero={numero} className="st-btn-lg w-full sm:w-auto sm:px-6" />
              </div>
            </div>

            {articulo.descripcion && <p className="mt-6 max-w-[62ch] leading-relaxed whitespace-pre-wrap text-[#334155]">{articulo.descripcion}</p>}

            {ficha.length > 0 && <div className="mt-6">
              <h2 className="st-display mb-3 text-[16px] font-bold">Especificaciones</h2>
              <dl className="divide-y divide-[var(--st-line)] overflow-hidden rounded-2xl border border-[var(--st-line)] bg-[var(--st-card)]">
                {ficha.map(({ nombre, valor }) => <div key={nombre} className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-4 px-4 py-3 text-[14.5px]">
                  <dt className="text-[var(--st-muted)]">{nombre}</dt>
                  <dd className="font-medium break-words">{valor}</dd>
                </div>)}
              </dl>
            </div>}

            <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2.5 border-t border-[var(--st-line)] pt-5 text-[13.5px] text-[var(--st-muted)]">
              {garantias.map(({ Icono, texto }) => <li key={texto} className="inline-flex items-center gap-2">
                <Icono aria-hidden className="size-[18px] text-[var(--st-brand)]" strokeWidth={1.9} /> {texto}
              </li>)}
            </ul>
          </section>
        </div>
      </main>
    </MarcoCatalogo>
  );
}
