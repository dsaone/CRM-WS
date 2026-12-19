import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { Space_Grotesk } from "next/font/google";
import type { ReactNode } from "react";
import { MarcaNegocio } from "@/app/marca";

const letras = Space_Grotesk({ subsets: ["latin"], variable: "--fuente-catalogo" });

export function MarcoCatalogo({ nombre, logo, contacto, children }: {
  nombre: string; logo: string | null; contacto: string | null; children: ReactNode;
}) {
  return (
    <div className={letras.variable + " flex min-h-screen flex-col bg-[#f6f7fe] text-[#141833] [font-family:var(--fuente-catalogo),sans-serif]"}>
      <header className="border-b border-[#dce1f0] bg-white">
        <div className="mx-auto flex min-h-17 max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
          <Link href="/" prefetch={false} aria-label={nombre + " · Inicio"} className="inline-flex items-center gap-2">
            <MarcaNegocio nombre={nombre} logoUrl={logo} fondo="claro" />
          </Link>
          <nav aria-label="Tienda" className="flex items-center gap-4 text-sm font-medium sm:gap-7">
            <Link href="/#catalogo" prefetch={false} className="hover:text-[#453bc4]">Catálogo</Link>
            {contacto && <a href={contacto} target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-[#dce1f0] px-3 hover:bg-[#f0effc]">
              <MessageCircle aria-hidden className="size-4" /> WhatsApp
            </a>}
          </nav>
        </div>
      </header>
      <div className="flex-1">{children}</div>
      <footer className="border-t border-[#dce1f0] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-3 px-5 py-6 text-sm text-[#545b79] sm:px-8">
          <span>{nombre}</span>
          {contacto && <a href={contacto} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">Consultar por WhatsApp</a>}
        </div>
      </footer>
    </div>
  );
}
