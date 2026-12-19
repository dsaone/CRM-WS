"use client";

import { ExternalLink } from "lucide-react";
import { irA } from "../navegacion";
import { ENLACE } from "./controles";

export function BloqueWeb() {
  return (
    <div className="space-y-3 py-4 text-sm">
      <p className="max-w-xl text-secundario">La tienda muestra los artículos visibles de tu inventario. Cada botón de WhatsApp abre una consulta con el nombre y el SKU del artículo.</p>
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" className={ENLACE} onClick={() => irA("articulos")}>Gestionar artículos</button>
        <a href="/" target="_blank" rel="noopener noreferrer" className={ENLACE + " inline-flex items-center gap-1.5"}>
          Ver tienda <ExternalLink aria-hidden className="size-3.5" />
        </a>
      </div>
    </div>
  );
}
