import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import "./tienda.css";

const titulos = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["500", "600", "700", "800"], variable: "--st-fuente-titulo" });
const texto = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--st-fuente-texto" });

// La marca de la tienda: su logo si el CRM lo sirve; si no, un monograma con el nombre.
function MarcaTienda({ nombre, logo }: { nombre: string; logo: string | null }) {
  if (logo?.startsWith("/api/logo?")) return <img src={logo} alt={nombre} className="block h-8 max-w-[170px] object-contain" />;
  const inicial = nombre.trim().charAt(0).toLocaleUpperCase("es") || "M";
  return (
    <span className="inline-flex items-center gap-2.5">
      <span aria-hidden className="st-display grid size-9 place-items-center rounded-[11px] bg-[var(--st-petrol)] text-[17px] font-extrabold text-white shadow-[inset_0_-2px_0_rgba(0,0,0,0.18)]">
        {inicial}
      </span>
      <span className="st-display text-[16px] leading-tight font-bold tracking-[-0.02em] text-balance">{nombre}</span>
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
        <div className="mx-auto flex min-h-[68px] max-w-7xl items-center justify-between gap-3 px-5 sm:px-8">
          <Link href="/" prefetch={false} aria-label={nombre + ", inicio"} className="inline-flex min-w-0 items-center rounded-lg">
            <MarcaTienda nombre={nombre} logo={logo} />
          </Link>
          <nav aria-label="Tienda" className="flex items-center gap-1 text-[14.5px] font-medium sm:gap-6">
            <Link href="/#catalogo" prefetch={false} className="st-enlace hidden px-2 py-2 sm:inline">Catálogo</Link>
            <Link href="/?tipo=servicio#catalogo" prefetch={false} className="st-enlace hidden px-2 py-2 sm:inline">Servicios</Link>
            {contacto && <a href={contacto} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-ink st-btn-sm">
              <MessageCircle aria-hidden className="size-[17px]" /> <span>WhatsApp</span>
            </a>}
          </nav>
        </div>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="mt-10 border-t border-[var(--st-line)] bg-[var(--st-card)]">
        <div className="mx-auto grid max-w-7xl gap-8 px-5 py-10 sm:px-8 md:grid-cols-[1.4fr_1fr_1fr]">
          <div className="max-w-sm space-y-3">
            <MarcaTienda nombre={nombre} logo={logo} />
            <p className="text-sm leading-relaxed text-[var(--st-muted)]">
              Computadoras, celulares, accesorios y servicios tecnológicos. Precios y disponibilidad por WhatsApp.
            </p>
          </div>
          <nav aria-label="Pie de página" className="space-y-2.5 text-sm">
            <p className="st-display font-semibold">Tienda</p>
            <Link href="/?tipo=producto#catalogo" prefetch={false} className="st-enlace block w-fit">Productos</Link>
            <Link href="/?tipo=servicio#catalogo" prefetch={false} className="st-enlace block w-fit">Servicios y suscripciones</Link>
          </nav>
          <div className="space-y-3 text-sm">
            <p className="st-display font-semibold">¿Tienes una duda?</p>
            <p className="text-[var(--st-muted)]">Te respondemos por WhatsApp.</p>
            {contacto && <a href={contacto} target="_blank" rel="noopener noreferrer" className="st-btn st-btn-linea">
              <MessageCircle aria-hidden className="size-4" /> Escribir por WhatsApp
            </a>}
          </div>
        </div>
        <div className="border-t border-[var(--st-line)]">
          <p className="mx-auto max-w-7xl px-5 py-5 text-[13px] text-[var(--st-muted)] sm:px-8">© {anio} {nombre}</p>
        </div>
      </footer>
    </div>
  );
}
