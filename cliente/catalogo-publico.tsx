"use client";

import Link from "next/link";
import { ArrowUpRight, Box, MessageCircle, Search } from "lucide-react";
import { useState } from "react";
import { enlaceWhatsApp } from "@/lib/configuracion";
import { consultaDeArticulo, detalleArticulo, disponibleArticulo, importeTienda, urlFotoCatalogo, type Articulo } from "@/lib/tienda";

const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es");

export function Disponibilidad({ stock, servicio }: { stock: number; servicio?: boolean }) {
  if (servicio) return <span className="text-[#22604d]">Servicio</span>;
  return <span className={stock > 0 ? "text-[#22604d]" : "text-[#875017]"}>{stock > 0 ? "En stock" : "Agotado"}</span>;
}

export function ConsultarArticulo({ articulo, numero }: { articulo: Articulo; numero: string | null }) {
  const enlace = enlaceWhatsApp(numero, consultaDeArticulo(articulo));
  if (!enlace) return <p className="text-sm text-[#545b79]">WhatsApp no está disponible en este momento.</p>;
  return (
    <a href={enlace} target="_blank" rel="noopener noreferrer" aria-label={"Consultar " + articulo.nombre + " por WhatsApp"}
      className="inline-flex min-h-11 w-fit items-center justify-center gap-2 rounded-md bg-[#453bc4] px-4 py-2.5 text-[14px] font-medium text-white hover:bg-[#3329a5] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#453bc4]">
      <MessageCircle aria-hidden className="size-[17px] shrink-0" />
      {disponibleArticulo(articulo) ? "Consultar por WhatsApp" : "Consultar reposición"}
    </a>
  );
}

function FotoVacia() {
  return <div className="grid size-full place-items-center bg-[#eaeefa] text-[#6573a0]">
    <Box aria-hidden className="size-10" strokeWidth={1.35} />
  </div>;
}

export function GaleriaProducto({ articulo }: { articulo: Articulo }) {
  const fotos = articulo.fotosIds ?? (articulo.fotoId ? [articulo.fotoId] : []);
  const [seleccion, setSeleccion] = useState(0);
  const activa = fotos[seleccion];
  return (
    <div className="min-w-0">
      <div className="grid aspect-[5/4] w-full grid-cols-1 place-items-center overflow-hidden rounded-xl border border-[#dce1f0] bg-white">
        {activa ? <img src={urlFotoCatalogo(articulo.id, activa)} alt={articulo.nombre + " · Foto " + (seleccion + 1)}
          fetchPriority="high" className="size-full object-contain p-3 sm:p-6" /> : <FotoVacia />}
      </div>
      {fotos.length > 1 && <ul className="mt-3 flex flex-wrap gap-2" aria-label="Fotos del artículo">
        {fotos.map((id, indice) => <li key={id}>
          <button type="button" aria-label={"Ver foto " + (indice + 1)} aria-pressed={indice === seleccion} onClick={() => setSeleccion(indice)}
            className={"size-16 overflow-hidden rounded-lg border bg-white p-1 sm:size-20 " + (indice === seleccion ? "border-[#453bc4] outline outline-[#453bc4]" : "border-[#dce1f0]")}>
            <img src={urlFotoCatalogo(articulo.id, id)} alt="" className="size-full object-contain" />
          </button>
        </li>)}
      </ul>}
    </div>
  );
}

export function CatalogoPublico({ articulos, numero }: { articulos: Articulo[]; numero: string | null }) {
  const [busqueda, buscar] = useState("");
  const [categoria, seleccionar] = useState("");
  const categorias = [...new Set(articulos.map(a => a.categoria))].sort((a, b) => a.localeCompare(b, "es"));
  const palabras = normalizar(busqueda).trim().split(/\s+/);
  const visibles = articulos.filter(a => {
    const ficha = normalizar([a.sku, a.nombre, a.categoria, detalleArticulo(a)].join(" "));
    return (!categoria || a.categoria === categoria) && palabras.every(palabra => ficha.includes(palabra));
  });

  return (
    <section id="catalogo" aria-labelledby="titulo-catalogo" className="mx-auto max-w-7xl scroll-mt-6 px-5 pt-11 pb-14 sm:px-8 sm:pt-14">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="titulo-catalogo" className="text-3xl font-semibold tracking-[-0.045em] sm:text-[42px]">Artículos</h2>
          <p aria-live="polite" className="mt-1 text-sm text-[#545b79]">{visibles.length} {visibles.length === 1 ? "artículo" : "artículos"}</p>
        </div>
        {articulos.length > 0 && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md border border-[#dce1f0] bg-white px-3">
            <Search aria-hidden className="size-4 shrink-0 text-[#545b79]" />
            <input type="search" aria-label="Buscar artículos" placeholder="Buscar artículo o SKU" value={busqueda}
              onChange={e => buscar(e.target.value)} className="min-h-10 min-w-0 flex-1 text-sm sm:w-64" />
          </label>
          <select aria-label="Categoría" value={categoria} onChange={e => seleccionar(e.target.value)}
            className="min-h-11 max-w-full rounded-md border border-[#dce1f0] bg-white px-3 text-sm">
            <option value="">Todas las categorías</option>
            {categorias.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>}
      </div>

      {visibles.length ? <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visibles.map(a => <li key={a.id} className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#dce1f0] bg-white">
          <Link href={"/catalogo/" + a.id} prefetch={false} aria-label={"Ver " + a.nombre}
            className="block aspect-[4/3] overflow-hidden border-b border-[#e6e9f4] bg-[#f3f5fc]">
            {a.fotoId ? <img src={urlFotoCatalogo(a.id, a.fotoId)} alt="" loading="lazy" className="size-full object-contain p-4" /> : <FotoVacia />}
          </Link>
          <div className="flex flex-1 flex-col items-start gap-3 p-4 sm:p-5">
            <div className="flex w-full flex-wrap justify-between gap-2 text-[13px]">
              <span className="text-[#545b79]">{a.categoria}</span><Disponibilidad stock={a.stock} servicio={a.tipoCatalogo === "servicio"} />
            </div>
            <Link href={"/catalogo/" + a.id} prefetch={false} className="flex w-full items-start justify-between gap-2 hover:text-[#453bc4]">
              <h3 className="break-words text-xl font-semibold leading-tight">{a.nombre}</h3>
              <ArrowUpRight className="mt-0.5 size-4 shrink-0" aria-hidden />
            </Link>
            <p className="text-[21px] font-semibold tracking-tight">{importeTienda(a.precio)}</p>
            <div className="mt-auto pt-1"><ConsultarArticulo articulo={a} numero={numero} /></div>
          </div>
        </li>)}
      </ul> : <div className="rounded-lg border border-[#dce1f0] bg-white px-5 py-7 text-sm text-[#545b79]">
        {articulos.length ? "No hay artículos que coincidan con tu búsqueda." : "Todavía no hay artículos publicados."}
        {articulos.length > 0 && <button type="button" onClick={() => { buscar(""); seleccionar(""); }}
          className="ml-2 font-medium text-[#453bc4] underline underline-offset-4">Limpiar filtros</button>}
      </div>}
    </section>
  );
}
