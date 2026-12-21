import Link from "next/link";
import { MessageCircle, Wrench } from "lucide-react";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import "./tienda.css";

const titulos = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["500", "600", "700", "800"], variable: "--st-fuente-titulo" });
const texto = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--st-fuente-texto" });

// La marca de la tienda: su logo si el CRM lo sirve; si no, un monograma corporativo con el nombre.
function MarcaTienda({ nombre, logo }: { nombre: string; logo: string | null }) {
  if (logo?.startsWith("/api/logo?")) {
    return (
      <span className="inline-flex items-center rounded-lg bg-white px-2.5 py-1">
        <img src={logo} alt={nombre} className="block h-7 max-w-[165px] object-contain" />
      </span>
    );
  }
  const inicial = nombre.trim().charAt(0).toLocaleUpperCase("es") || "M";
  return (
    <span className="inline-flex items-center gap-2.5">
      <span aria-hidden className="st-display grid size-9 shrink-0 place-items-center rounded-[10px] bg-[linear-gradient(135deg,#1d4ed8,#38bdf8)] text-[17px] font-extrabold text-white shadow-[0_6px_16px_-6px_rgba(56,189,248,0.65)]">
        {inicial}
      </span>
      <span className="min-w-0">
        <span className="st-display block truncate text-[16px] leading-tight font-bold tracking-[-0.02em] text-white">{nombre}</span>
        <span className="hidden text-[11px] font-medium tracking-[0.04em] text-white/55 sm:block">Soluciones tecnológicas</span>
      </span>
    </span>
  );
}

export function MarcoCatalogo({ nombre, logo, contacto, children }: {
  nombre: string; logo: string | null; contacto: string | null; children: ReactNode;
}) {
  const anio = new Date().getFullYear();
  return (
    <div className={`${titulos.variable} ${texto.variable} storefront-theme flex min-h-screen flex-col antialiased`}>
      <header className="st-header sticky top-0 z-40">
        <div className="mx-auto flex min-h-[70px] max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/" prefetch={false} aria-label={nombre + ", inicio"} className="inline-flex min-w-0 items-center rounded-lg">
            <MarcaTienda nombre={nombre} logo={logo} />
          </Link>
          <nav aria-label="Navegación principal" className="hidden items-center gap-7 text-[14.5px] font-medium md:flex">
            <Link href="/#catalogo" prefetch={false} className="st-nav-link">Catálogo</Link>
            <Link href="/?tipo=producto#catalogo" prefetch={false} className="st-nav-link">Equipos</Link>
            <Link href="/?tipo=servicio#catalogo" prefetch={false} className="st-nav-link">Servicios y suscripciones</Link>
            <Link href="/#soporte-tecnico" prefetch={false} className="st-nav-link inline-flex items-center gap-1.5">
              <Wrench aria-hidden className="size-3.5 text-[var(--st-amber)]" /> Soporte técnico
            </Link>
          </nav>
          <div className="flex items-center gap-2">
            {contacto
              ? <a href={contacto} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-cyan st-btn-sm">
                <MessageCircle aria-hidden className="size-4" /> <span>WhatsApp</span>
              </a>
              : <Link href="/#catalogo" prefetch={false} className="st-btn st-btn-vidrio st-btn-sm">Ver catálogo</Link>}
          </div>
        </div>
        {/* Segunda fila compacta en móvil (inspirada en Prodacom, sin menú hamburguesa). */}
        <nav aria-label="Accesos rápidos" className="st-scroll-oculto flex items-center gap-5 overflow-x-auto border-t border-white/10 px-5 py-2.5 text-[13px] font-medium md:hidden">
          <Link href="/#catalogo" prefetch={false} className="st-nav-link shrink-0">Catálogo</Link>
          <Link href="/?tipo=producto#catalogo" prefetch={false} className="st-nav-link shrink-0">Equipos</Link>
          <Link href="/?tipo=servicio#catalogo" prefetch={false} className="st-nav-link shrink-0">Servicios</Link>
          <Link href="/#soporte-tecnico" prefetch={false} className="st-nav-link shrink-0 text-[var(--st-amber)]">Soporte técnico</Link>
        </nav>
      </header>

      <div className="flex-1">{children}</div>

      <footer className="bg-[var(--st-obsidian)] text-white">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-12 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr_1.1fr]">
          <div className="max-w-sm space-y-3.5">
            <MarcaTienda nombre={nombre} logo={logo} />
            <p className="text-sm leading-relaxed text-white/65">
              Equipos tecnológicos, accesorios, suscripciones digitales y centro de soporte técnico especializado.
            </p>
          </div>
          <nav aria-label="Productos y categorías" className="space-y-2.5 text-sm">
            <p className="st-display font-semibold text-white">Tienda</p>
            <Link href="/?tipo=producto#catalogo" prefetch={false} className="st-nav-link block w-fit">Computadoras y equipos</Link>
            <Link href="/?tipo=producto&categoria=Celulares#catalogo" prefetch={false} className="st-nav-link block w-fit">Celulares</Link>
            <Link href="/?tipo=producto&categoria=Accesorios#catalogo" prefetch={false} className="st-nav-link block w-fit">Accesorios</Link>
            <Link href="/?tipo=servicio#catalogo" prefetch={false} className="st-nav-link block w-fit">Licencias y suscripciones</Link>
          </nav>
          <nav aria-label="Soporte y compra" className="space-y-2.5 text-sm">
            <p className="st-display font-semibold text-white">Soporte</p>
            <Link href="/#soporte-tecnico" prefetch={false} className="st-nav-link block w-fit">Reparación de equipos</Link>
            <Link href="/#como-comprar" prefetch={false} className="st-nav-link block w-fit">Cómo comprar</Link>
            <Link href="/#catalogo" prefetch={false} className="st-nav-link block w-fit">Disponibilidad en línea</Link>
          </nav>
          <div className="space-y-3.5 text-sm">
            <p className="st-display font-semibold text-white">Atención directa</p>
            <p className="text-white/65">Consulta precios, existencias o coordina el diagnóstico de tu equipo por WhatsApp.</p>
            {contacto && <a href={contacto} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-whatsapp st-btn-sm w-fit">
              <MessageCircle aria-hidden className="size-4" /> Escribir por WhatsApp
            </a>}
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-5 text-[13px] text-white/50 sm:px-8">
            <p>© {anio} {nombre}. Todos los derechos reservados.</p>
            <p>Precios expresados en pesos dominicanos (RD$).</p>
          </div>
        </div>
      </footer>

      {contacto && <a href={contacto} target="_blank" rel="noopener noreferrer" aria-label="Escribir por WhatsApp" title="Escribir por WhatsApp"
        className="st-fab-whatsapp">
        <MessageCircle aria-hidden className="size-7" strokeWidth={2.1} />
      </a>}
    </div>
  );
}
