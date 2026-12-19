import type { Metadata } from "next";
import { connection } from "next/server";
import { ArrowDown, MessageCircle } from "lucide-react";
import { MarcoCatalogo } from "@/app/catalogo-marco";
import { CatalogoPublico } from "@/cliente/catalogo-publico";
import { enlaceWhatsApp } from "@/lib/configuracion";
import { consultaDeTienda } from "@/lib/tienda";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";
import { cifrasDeLaTienda } from "@/lib/numero-web";
import { catalogoTienda } from "@/lib/tienda-db";

export const metadata: Metadata = {
  description: "Consulta el catálogo de computadoras, celulares y accesorios. Pregunta por cada artículo directamente en WhatsApp.",
};

export default async function Inicio() {
  await connection();
  const [c, articulos, numero] = await Promise.all([configuracionParaPintar(), catalogoTienda(), cifrasDeLaTienda()]);
  const contacto = enlaceWhatsApp(numero, consultaDeTienda(c.negocio.nombre));

  return (
    <MarcoCatalogo nombre={c.negocio.nombre} logo={c.negocio.logoUrl} contacto={contacto}>
      <main>
        <section className="mx-auto max-w-7xl px-5 pt-6 sm:px-8 sm:pt-9" aria-labelledby="titulo-tienda">
          <div className="grid overflow-hidden rounded-2xl bg-[#202049] text-white md:grid-cols-[0.94fr_1.06fr]">
            <div className="flex flex-col justify-center px-6 py-9 sm:px-9 sm:py-12 xl:px-13 xl:py-16">
              <h1 id="titulo-tienda" className="max-w-[13ch] text-[clamp(2.75rem,5.35vw,5.05rem)] font-semibold leading-[0.98] tracking-[-0.065em] text-balance">
                Tecnología para tu día a día
              </h1>
              <p className="mt-5 max-w-[34ch] text-[15px] leading-relaxed text-[#dcdef6] sm:text-[17px]">
                Computadoras, celulares y accesorios. Consulta precios y disponibilidad por WhatsApp.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <a href="#catalogo" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-white px-4 font-semibold text-[#202049] hover:bg-[#e5e7ff]">
                  Ver catálogo <ArrowDown aria-hidden className="size-4" />
                </a>
                {contacto && <a href={contacto} target="_blank" rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-md border border-[#b9b7e7]/65 px-4 text-sm font-medium text-white hover:bg-white/10">
                  <MessageCircle aria-hidden className="size-4" /> Escribir por WhatsApp
                </a>}
              </div>
            </div>
            <div className="relative aspect-[5/3] min-h-0 md:aspect-auto">
              <img src="/fotos/catalogo-portada.webp" alt="" fetchPriority="high"
                className="absolute inset-0 size-full object-cover object-center" />
            </div>
          </div>
        </section>
        <CatalogoPublico articulos={articulos} numero={numero} />
      </main>
    </MarcoCatalogo>
  );
}
