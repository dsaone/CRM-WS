import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import {
  ArrowDown,
  ArrowRight,
  Cable,
  CheckCircle2,
  KeyRound,
  Laptop,
  MessageCircle,
  Phone,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Truck,
  Wrench,
} from "lucide-react";
import { MarcoCatalogo } from "@/app/catalogo-marco";
import { CatalogoPublico, type FiltroTipo } from "@/cliente/catalogo-publico";
import { enlaceWhatsApp } from "@/lib/configuracion";
import { consultaDeTienda, importeTienda, urlFotoCatalogo } from "@/lib/tienda";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";
import { cifrasDeLaTienda } from "@/lib/numero-web";
import { catalogoTienda } from "@/lib/tienda-db";

export const metadata: Metadata = {
  description: "Equipos tecnológicos, suscripciones digitales y soporte técnico especializado. Consulta precios y disponibilidad por WhatsApp.",
};

const accesosCategoria = [
  { nombre: "Computadoras", Icono: Laptop, href: "/?tipo=producto&categoria=Computadoras#catalogo" },
  { nombre: "Celulares", Icono: Smartphone, href: "/?tipo=producto&categoria=Celulares#catalogo" },
  { nombre: "Accesorios", Icono: Cable, href: "/?tipo=producto&categoria=Accesorios#catalogo" },
  { nombre: "Suscripciones", Icono: Sparkles, href: "/?tipo=servicio&categoria=Suscripciones#catalogo" },
  { nombre: "Licencias", Icono: KeyRound, href: "/?tipo=servicio&categoria=Licencias#catalogo" },
  { nombre: "Reparación", Icono: Wrench, href: "/?tipo=servicio&categoria=Reparaci%C3%B3n#catalogo" },
];

const pasosCompra = [
  { numero: "01", Icono: Laptop, titulo: "Elige tu equipo o servicio", texto: "Explora productos físicos y suscripciones digitales en un solo catálogo." },
  { numero: "02", Icono: MessageCircle, titulo: "Consulta al instante", texto: "Confirmamos precio, especificaciones y disponibilidad directo por WhatsApp." },
  { numero: "03", Icono: Truck, titulo: "Retira o recibe envío", texto: "Coordina la entrega a domicilio o el retiro según te convenga." },
  { numero: "04", Icono: ShieldCheck, titulo: "Compra con respaldo", texto: "Soporte técnico y acompañamiento antes y después de tu compra." },
];

const tipoDeParametro = (valor: string | string[] | undefined): FiltroTipo =>
  valor === "producto" || valor === "servicio" ? valor : "todos";

const textoDeParametro = (valor: string | string[] | undefined): string =>
  typeof valor === "string" ? valor : "";

/** Formatea un número dominicano/NANP (10 u 11 dígitos) como (809) 555-0100 para el bloque de soporte. */
function telefonoLegible(cifras: string | null): string | null {
  if (!cifras) return null;
  const limpio = cifras.replace(/\D/g, "");
  const nanp = limpio.length === 11 && limpio.startsWith("1") ? limpio.slice(1) : limpio;
  if (nanp.length === 10) return `(${nanp.slice(0, 3)}) ${nanp.slice(3, 6)}-${nanp.slice(6)}`;
  return "+" + limpio;
}

export default async function Inicio({ searchParams }: PageProps<"/">) {
  await connection();
  const [c, articulos, numero, parametros] = await Promise.all([configuracionParaPintar(), catalogoTienda(), cifrasDeLaTienda(), searchParams]);
  const contacto = enlaceWhatsApp(numero, consultaDeTienda(c.negocio.nombre));
  const contactoSoporte = enlaceWhatsApp(
    numero,
    `Hola ${c.negocio.nombre.trim()}, necesito soporte técnico o reparación para un equipo.`,
  );
  const telefono = telefonoLegible(numero);
  const conFoto = articulos.filter(a => a.fotoId);
  const destacado = conFoto.find(a => a.tipoCatalogo !== "servicio" && a.stock > 0) ?? conFoto[0];

  return (
    <MarcoCatalogo nombre={c.negocio.nombre} logo={c.negocio.logoUrl} contacto={contacto}>
      <main>
        {/* Bloque superior oscuro continuo: Hero + Banda de exploración por categorías (inspiración Prodacom). */}
        <div className="st-zona-oscura">
          <section className="mx-auto max-w-7xl px-5 pt-10 pb-12 sm:px-8 sm:pt-14 sm:pb-16 lg:pt-18 lg:pb-20" aria-labelledby="titulo-tienda">
            <div className="grid items-center gap-10 md:grid-cols-[1.06fr_0.94fr] lg:gap-14">
              <div className="max-w-xl">
                <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] py-1.5 pr-3.5 pl-2.5 text-[13px] font-medium text-white/90">
                  <span aria-hidden className="size-2 rounded-full bg-[var(--st-brand-bright)] shadow-[0_0_0_4px_rgba(56,189,248,0.2)]" />
                  {c.negocio.nombre}
                </p>
                <h1 id="titulo-tienda" className="st-display mt-6 text-[clamp(2.5rem,5.2vw,4.55rem)] leading-[1.03] font-extrabold tracking-[-0.04em] text-balance">
                  Tecnología y soporte que impulsan tu mundo
                </h1>
                <p className="mt-5 max-w-[44ch] text-[16px] leading-relaxed text-white/72 sm:text-[17.5px]">
                  Computadoras, celulares, accesorios, suscripciones digitales y centro de servicio técnico. Consulta precios y existencias al momento por WhatsApp.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <a href="#catalogo" className="st-btn st-btn-cyan st-btn-lg">
                    Explorar catálogo <ArrowDown aria-hidden className="size-4" />
                  </a>
                  {contacto
                    ? <a href={contacto} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-vidrio st-btn-lg font-medium">
                      <MessageCircle aria-hidden className="size-[18px]" /> Cotizar por WhatsApp
                    </a>
                    : <a href="#soporte-tecnico" className="st-btn st-btn-vidrio st-btn-lg font-medium">
                      <Wrench aria-hidden className="size-[17px]" /> Soporte técnico
                    </a>}
                </div>
              </div>

              <div className="relative mx-auto w-full max-w-[540px] pb-8 md:pb-0">
                <div className="st-hero-foto relative aspect-[5/4] overflow-hidden">
                  <img src="/fotos/catalogo-portada.webp" alt="" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
                  <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#0b1324]/55 via-transparent to-transparent" />
                </div>
                {destacado?.fotoId && <Link href={"/catalogo/" + destacado.id} prefetch={false}
                  className="st-destacado absolute right-3 -bottom-2 flex w-[min(300px,88%)] items-center gap-3.5 p-3 sm:-right-4 md:-bottom-5 md:-left-8 md:right-auto">
                  <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-[var(--st-stage)]">
                    <img src={urlFotoCatalogo(destacado.id, destacado.fotoId)} alt="" className="size-full object-contain p-1.5 mix-blend-multiply" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-medium text-[var(--st-muted)]">Destacado en tienda</span>
                    <span className="st-display block truncate text-[15px] font-bold">{destacado.nombre}</span>
                    <span className="st-precio block text-[17px] font-extrabold text-[var(--st-brand)]">{importeTienda(destacado.precio)}</span>
                  </span>
                </Link>}
              </div>
            </div>
          </section>

          {/* Banda horizontal de categorías sobre la misma superficie oscura. */}
          <section aria-label="Explorar por categoría" className="border-t border-white/10">
            <div className="mx-auto grid max-w-7xl items-center gap-6 px-5 py-8 sm:px-8 lg:grid-cols-[260px_1fr] lg:gap-10">
              <div>
                <p className="text-[12.5px] font-semibold tracking-[0.06em] text-[var(--st-brand-bright)]">Explora la tienda</p>
                <h2 className="st-display mt-1 text-[22px] leading-tight font-bold tracking-[-0.02em] text-white">Encuentra lo que necesitas</h2>
                <span aria-hidden className="mt-3 block h-1 w-10 rounded-full bg-[var(--st-amber)]" />
                <a href="#catalogo" className="mt-3.5 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-white/75 transition hover:text-white">
                  Ver todo el catálogo <ArrowRight aria-hidden className="size-3.5" />
                </a>
              </div>
              <div className="st-scroll-oculto -mx-5 overflow-x-auto px-5 lg:mx-0 lg:px-0">
                <ul className="grid w-max grid-flow-col gap-3 lg:w-full lg:grid-cols-6">
                  {accesosCategoria.map(({ nombre, Icono, href }) => (
                    <li key={nombre}>
                      <Link href={href} prefetch={false} className="st-cat-tile">
                        <Icono aria-hidden className="size-7" strokeWidth={1.6} />
                        <span className="text-[13.5px] font-semibold leading-tight">{nombre}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </div>

        {/* Catálogo principal sobre lienzo claro. */}
        <CatalogoPublico
          articulos={articulos}
          numero={numero}
          tipoInicial={tipoDeParametro(parametros.tipo)}
          categoriaInicial={textoDeParametro(parametros.categoria)}
        />

        {/* Centro de servicio técnico (inspirado en la foto de referencia adjunta). */}
        <section id="soporte-tecnico" aria-labelledby="titulo-soporte" className="border-y border-[var(--st-line)] bg-[var(--st-card)] scroll-mt-24">
          <div className="mx-auto grid max-w-7xl items-center gap-8 px-5 py-14 sm:px-8 md:grid-cols-[1.02fr_1fr] md:gap-12 lg:py-20">
            <div className="overflow-hidden rounded-[22px] border border-[var(--st-line)] bg-[#f4f6f8] shadow-[0_20px_44px_-32px_rgba(15,23,42,0.3)]">
              <img
                src="/fotos/soporte-tecnico.jpg"
                alt="Técnico especialista realizando diagnóstico y reparación en una computadora y una laptop"
                loading="lazy"
                className="aspect-[4/3] w-full object-cover"
              />
            </div>

            <div className="max-w-xl">
              <span className="st-badge bg-[var(--st-brand-soft)] text-[var(--st-brand)]">
                <Wrench aria-hidden className="size-3.5" /> Centro de servicio técnico
              </span>
              <h2 id="titulo-soporte" className="st-display mt-4 text-[clamp(1.9rem,3.4vw,2.85rem)] leading-[1.08] font-extrabold tracking-[-0.035em] text-[var(--st-brand)]">
                ¿Problemas con algún equipo?
              </h2>
              <p className="mt-4 text-[16px] leading-relaxed text-[var(--st-ink)]">
                ¡No dejes tu equipo en manos de cualquiera! Escríbenos y descubre un servicio técnico rápido, transparente y confiable.
              </p>
              <p className="mt-3 text-[15.5px] leading-relaxed text-[var(--st-muted)]">
                Especialistas en diagnóstico, mantenimiento y reparación de laptops, PCs, celulares, instalación de programas y activación de licencias con herramientas de precisión.
              </p>

              <ul className="mt-5 grid gap-2 text-[14px] text-[var(--st-ink)] sm:grid-cols-2">
                {["Diagnóstico transparente", "Repuestos y mantenimiento", "Instalación de software", "Atención directa por WhatsApp"].map(punto => (
                  <li key={punto} className="inline-flex items-center gap-2 font-medium">
                    <CheckCircle2 aria-hidden className="size-4 shrink-0 text-[var(--st-brand)]" /> {punto}
                  </li>
                ))}
              </ul>

              {telefono && (
                <p className="mt-6 flex flex-wrap items-center gap-2 text-[17px] font-semibold text-[var(--st-ink)]">
                  <Phone aria-hidden className="size-4.5 text-[var(--st-amber-text)]" />
                  <span>Contáctanos al</span>
                  {contactoSoporte
                    ? <a href={contactoSoporte} target="_blank" rel="noopener noreferrer" className="st-precio text-[19px] font-extrabold text-[var(--st-amber-text)] hover:underline">
                      {telefono}
                    </a>
                    : <span className="st-precio text-[19px] font-extrabold text-[var(--st-amber-text)]">{telefono}</span>}
                </p>
              )}

              <div className="mt-6 flex flex-wrap items-center gap-3">
                {contactoSoporte && (
                  <a href={contactoSoporte} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-brand st-btn-lg">
                    <MessageCircle aria-hidden className="size-[18px]" /> Solicitar soporte técnico
                  </a>
                )}
                <Link href="/?tipo=servicio#catalogo" prefetch={false} className="st-btn st-btn-linea st-btn-lg">
                  Ver servicios disponibles
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Bloque "Compra como prefieras" (inspirado en Prodacom). */}
        <section id="como-comprar" aria-labelledby="titulo-pasos" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-14 sm:px-8 sm:py-18">
          <div className="st-pasos-card px-6 py-10 sm:px-10 sm:py-12 lg:px-14">
            <div className="max-w-lg">
              <p className="text-[13px] font-semibold tracking-[0.05em] text-[var(--st-brand-bright)]">Compra como prefieras</p>
              <h2 id="titulo-pasos" className="st-display mt-1.5 text-[28px] leading-tight font-extrabold tracking-[-0.03em] sm:text-[34px]">
                Rápido, claro y con respaldo real
              </h2>
            </div>
            <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-white/12">
              {pasosCompra.map(({ numero: paso, Icono, titulo, texto }, idx) => (
                <li key={paso} className={idx === 0 ? "lg:pr-7" : idx === pasosCompra.length - 1 ? "lg:pl-7" : "lg:px-7"}>
                  <div className="flex items-center justify-between">
                    <span className="grid size-10 place-items-center rounded-xl bg-white/10 text-[var(--st-brand-bright)]">
                      <Icono aria-hidden className="size-5" strokeWidth={1.8} />
                    </span>
                    <span className="st-precio text-[13px] font-bold text-white/40">{paso}</span>
                  </div>
                  <h3 className="st-display mt-4 text-[16px] font-bold text-white">{titulo}</h3>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-white/65">{texto}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>
    </MarcoCatalogo>
  );
}
