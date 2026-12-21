import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowDown, Headset, MessageCircle, ShieldCheck, Truck } from "lucide-react";
import { MarcoCatalogo } from "@/app/catalogo-marco";
import { CatalogoPublico, type FiltroTipo } from "@/cliente/catalogo-publico";
import { enlaceWhatsApp } from "@/lib/configuracion";
import { consultaDeTienda, importeTienda, urlFotoCatalogo } from "@/lib/tienda";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";
import { cifrasDeLaTienda } from "@/lib/numero-web";
import { catalogoTienda } from "@/lib/tienda-db";

export const metadata: Metadata = {
  description: "Consulta el catálogo de computadoras, celulares y accesorios. Pregunta por cada artículo directamente en WhatsApp.",
};

const confianza = [
  { Icono: ShieldCheck, titulo: "Garantía en cada equipo", texto: "Revisado antes de entregarlo" },
  { Icono: Truck, titulo: "Envíos a todo el país", texto: "O retíralo cuando te convenga" },
  { Icono: Headset, titulo: "Soporte por WhatsApp", texto: "Antes y después de tu compra" },
];

const tipoDeParametro = (valor: string | string[] | undefined): FiltroTipo =>
  valor === "producto" || valor === "servicio" ? valor : "todos";

export default async function Inicio({ searchParams }: PageProps<"/">) {
  await connection();
  const [c, articulos, numero, parametros] = await Promise.all([configuracionParaPintar(), catalogoTienda(), cifrasDeLaTienda(), searchParams]);
  const contacto = enlaceWhatsApp(numero, consultaDeTienda(c.negocio.nombre));
  const conFoto = articulos.filter(a => a.fotoId);
  const destacado = conFoto.find(a => a.tipoCatalogo !== "servicio" && a.stock > 0) ?? conFoto[0];

  return (
    <MarcoCatalogo nombre={c.negocio.nombre} logo={c.negocio.logoUrl} contacto={contacto}>
      <main>
        <section className="mx-auto max-w-7xl px-3 pt-4 sm:px-6 sm:pt-6" aria-labelledby="titulo-tienda">
          <div className="st-hero grid items-center gap-10 px-6 py-12 sm:px-10 sm:py-14 md:grid-cols-[1fr_1.05fr] lg:px-14 lg:py-20">
            <div className="max-w-xl">
              <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] py-1.5 pr-3.5 pl-2.5 text-[13px] font-medium text-white/85">
                <span aria-hidden className="size-2 rounded-full bg-[var(--st-mango)] shadow-[0_0_0_4px_rgba(242,169,59,0.18)]" />
                {c.negocio.nombre}
              </p>
              <h1 id="titulo-tienda" className="st-display mt-6 text-[clamp(2.6rem,5.4vw,4.75rem)] leading-[1.02] font-extrabold tracking-[-0.045em] text-balance">
                Tecnología lista para tu día a día
              </h1>
              <p className="mt-5 max-w-[42ch] text-[16px] leading-relaxed text-white/72 sm:text-[17.5px]">
                Computadoras, celulares, accesorios y servicios. Pregunta precio y disponibilidad por WhatsApp y te respondemos al momento.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a href="#catalogo" className="st-btn st-btn-claro st-btn-lg">
                  Ver catálogo <ArrowDown aria-hidden className="size-4" />
                </a>
                {contacto && <a href={contacto} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-vidrio st-btn-lg font-medium">
                  <MessageCircle aria-hidden className="size-[18px]" /> Escribir por WhatsApp
                </a>}
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-[560px] pb-10 md:pb-0">
              <div className="st-hero-foto relative aspect-[5/4] overflow-hidden">
                <img src="/fotos/catalogo-portada.webp" alt="" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
                <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#061f24]/45 via-transparent to-transparent" />
              </div>
              {destacado?.fotoId && <Link href={"/catalogo/" + destacado.id} prefetch={false}
                className="st-destacado absolute right-3 -bottom-2 flex w-[min(300px,86%)] items-center gap-3.5 p-3 sm:-right-4 md:-bottom-6 md:-left-8 md:right-auto">
                <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-[var(--st-stage)]">
                  <img src={urlFotoCatalogo(destacado.id, destacado.fotoId)} alt="" className="size-full object-contain p-1.5 mix-blend-multiply" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] font-medium text-[var(--st-muted)]">Destacado</span>
                  <span className="st-display block truncate text-[15px] font-bold">{destacado.nombre}</span>
                  <span className="st-precio block text-[17px] font-extrabold text-[var(--st-petrol)]">{importeTienda(destacado.precio)}</span>
                </span>
              </Link>}
            </div>
          </div>
        </section>

        <section aria-label="Por qué comprar aquí" className="mx-auto max-w-7xl px-5 pt-8 sm:px-8">
          <ul className="grid gap-3 sm:grid-cols-3">
            {confianza.map(({ Icono, titulo, texto }) => <li key={titulo}
              className="flex items-center gap-3.5 rounded-2xl border border-[var(--st-line)] bg-[var(--st-card)] px-4 py-3.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--st-petrol-soft)] text-[var(--st-petrol)]">
                <Icono aria-hidden className="size-5" strokeWidth={1.9} />
              </span>
              <span>
                <span className="st-display block text-[14.5px] font-bold">{titulo}</span>
                <span className="block text-[13px] text-[var(--st-muted)]">{texto}</span>
              </span>
            </li>)}
          </ul>
        </section>

        <CatalogoPublico articulos={articulos} numero={numero} tipoInicial={tipoDeParametro(parametros.tipo)} />
      </main>
    </MarcoCatalogo>
  );
}
