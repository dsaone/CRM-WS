import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import {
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
  const productosDestacados = articulos.filter(a => a.tipoCatalogo !== "servicio" && a.stock > 0 && a.fotoId);
  const serviciosDestacados = articulos.filter(a => a.tipoCatalogo === "servicio");
  const vitrina = [
    ...productosDestacados.slice(0, 2),
    ...serviciosDestacados.slice(0, 1),
    ...articulos.filter(a => a.fotoId),
    ...articulos,
  ]
    .filter((a, idx, arr) => arr.findIndex(x => x.id === a.id) === idx)
    .slice(0, 3);

  return (
    <MarcoCatalogo nombre={c.negocio.nombre} logo={c.negocio.logoUrl} contacto={contacto}>
      <main>
        {/* Bloque superior oscuro continuo: Hero cinemático a sangre completa + banda de categorías. */}
        <div className="st-zona-oscura">
          <section className="st-hero-stage" aria-labelledby="titulo-tienda">
            {/* Fondo editorial a sangre completa en escritorio: el hardware se funde en el lienzo oscuro. */}
            <div aria-hidden className="st-hero-backdrop hidden md:block">
              <img src="/fotos/catalogo-portada.webp" alt="" fetchPriority="high" />
            </div>

            <div className="mx-auto max-w-7xl px-5 pt-0 pb-10 sm:px-8 md:pt-12 md:pb-11 lg:pt-14 lg:pb-12">
              {/* Visual panorámico pegado a la cabecera en móvil con degradado inferior hacia el fondo. */}
              <div className="relative -mx-5 mb-6 aspect-[16/9] overflow-hidden sm:-mx-8 md:hidden">
                <img src="/fotos/catalogo-portada.webp" alt="" fetchPriority="high" className="size-full object-cover object-center" />
                <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#081020] via-[#081020]/30 to-transparent" />
              </div>

              <div className="max-w-2xl">
                <h1
                  id="titulo-tienda"
                  className="st-display st-hero-enter max-w-[14ch] text-[clamp(2.4rem,4.9vw,4.35rem)] leading-[0.98] font-extrabold tracking-[-0.045em] text-balance"
                >
                  Equipos, software y soporte en un solo lugar
                </h1>
                <p
                  className="st-hero-enter mt-5 max-w-[44ch] text-[16px] leading-relaxed text-white/75 sm:text-[17.5px]"
                  style={{ animationDelay: "70ms" }}
                >
                  Computadoras, celulares, suscripciones digitales y reparación técnica. Consulta existencias y pide directo por WhatsApp.
                </p>
                <div className="st-hero-enter mt-7 flex flex-wrap items-center gap-3" style={{ animationDelay: "130ms" }}>
                  <a href="#catalogo" className="st-btn st-btn-cyan st-btn-lg">
                    Explorar catálogo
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

              {/* Vitrina en vivo de cristal oscuro con artículos reales del catálogo. */}
              {vitrina.length > 0 && (
                <div className="st-hero-enter mt-10 lg:mt-14" style={{ animationDelay: "190ms" }}>
                  <p className="mb-3 text-[12.5px] font-medium text-white/60">En vitrina ahora</p>
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {vitrina.map(item => {
                      const servicio = item.tipoCatalogo === "servicio";
                      return (
                        <li key={item.id}>
                          <Link href={"/catalogo/" + item.id} prefetch={false} className="st-vitrina-item">
                            <span className={"grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl " + (servicio ? "bg-[var(--st-brand-soft)]" : "bg-white")}>
                              {item.fotoId
                                ? <img src={urlFotoCatalogo(item.id, item.fotoId)} alt="" className={"size-full object-contain p-1.5" + (servicio ? "" : " mix-blend-multiply")} />
                                : servicio
                                  ? <Sparkles aria-hidden className="size-5 text-[var(--st-brand)]" />
                                  : <Laptop aria-hidden className="size-5 text-[var(--st-brand)]" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[12px] font-medium text-white/60">
                                {servicio ? (item.categoria === "Suscripciones" || item.categoria === "Licencias" ? "Suscripción" : "Servicio") : item.categoria}
                              </span>
                              <span className="st-display mt-0.5 block truncate text-[14.5px] font-bold text-white">{item.nombre}</span>
                              <span className="st-precio mt-0.5 block text-[16px] font-extrabold text-[var(--st-brand-bright)]">{importeTienda(item.precio)}</span>
                            </span>
                            <ArrowRight aria-hidden className="size-4 shrink-0 text-white/40" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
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
