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
import { consultaDeTienda, importeTienda, type Articulo } from "@/lib/tienda";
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
  const garantias = servicio
    ? [{ Icono: Headset, texto: "Te guiamos en la activación por WhatsApp" }]
    : [{ Icono: ShieldCheck, texto: "Garantía en cada equipo" }, { Icono: Truck, texto: "Envíos a todo el país" }];

  return (
    <MarcoCatalogo nombre={c.negocio.nombre} logo={c.negocio.logoUrl} contacto={contacto}>
      <main className="mx-auto max-w-7xl px-5 pt-6 pb-10 sm:px-8 sm:pt-8">
        <Link href="/#catalogo" prefetch={false} className="st-enlace mb-6 inline-flex min-h-10 items-center gap-2 rounded-lg text-sm font-medium">
          <ArrowLeft aria-hidden className="size-4" /> Volver al catálogo
        </Link>
        <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-[1.08fr_1fr] md:gap-12 lg:gap-16">
          <GaleriaProducto articulo={articulo} />
          <section className="min-w-0 md:sticky md:top-24">
            <div className="flex flex-wrap items-center gap-2">
              {servicio && <span className="st-badge st-badge-servicio">{etiquetaServicio(articulo)}</span>}
              <span className="st-badge border border-[var(--st-line)] bg-[var(--st-card)] text-[var(--st-muted)]">{articulo.categoria}</span>
              <Disponibilidad stock={articulo.stock} servicio={servicio} />
            </div>
            <h1 className="st-display mt-4 text-[clamp(2rem,3.8vw,3.25rem)] leading-[1.06] font-extrabold tracking-[-0.04em] break-words text-balance">
              {articulo.nombre}
            </h1>
            <p className="mt-2 text-[13px] text-[var(--st-muted)]">SKU {articulo.sku}</p>
            <p className="mt-6 flex items-baseline gap-2">
              <span className="st-precio text-[36px] leading-none font-extrabold">{importeTienda(articulo.precio)}</span>
              {periodo && <span className="text-[15px] font-medium text-[var(--st-muted)]">/ {periodo}</span>}
            </p>
            {articulo.descripcion && <p className="mt-6 max-w-[62ch] leading-relaxed whitespace-pre-wrap text-[#33454c]">{articulo.descripcion}</p>}

            {ficha.length > 0 && <dl className="mt-6 divide-y divide-[var(--st-line)] overflow-hidden rounded-2xl border border-[var(--st-line)] bg-[var(--st-card)]">
              {ficha.map(({ nombre, valor }) => <div key={nombre} className="grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-4 px-4 py-3 text-[14.5px]">
                <dt className="text-[var(--st-muted)]">{nombre}</dt>
                <dd className="font-medium break-words">{valor}</dd>
              </div>)}
            </dl>}

            <div className="mt-7"><ConsultarArticulo articulo={articulo} numero={numero} className="st-btn-lg w-full sm:w-auto sm:px-6" /></div>
            <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2.5 border-t border-[var(--st-line)] pt-5 text-[13.5px] text-[var(--st-muted)]">
              {garantias.map(({ Icono, texto }) => <li key={texto} className="inline-flex items-center gap-2">
                <Icono aria-hidden className="size-[18px] text-[var(--st-petrol)]" strokeWidth={1.9} /> {texto}
              </li>)}
            </ul>
          </section>
        </div>
      </main>
    </MarcoCatalogo>
  );
}
