"use client";

import Link from "next/link";
import { Box, KeyRound, MessageCircle, Search, Sparkles, Wrench, X } from "lucide-react";
import { useEffect, useState } from "react";
import { enlaceWhatsApp } from "@/lib/configuracion";
import { consultaDeArticulo, detalleArticulo, disponibleArticulo, importeTienda, urlFotoCatalogo, type Articulo } from "@/lib/tienda";

const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es");

export type FiltroTipo = "todos" | "producto" | "servicio";

export const esServicio = (a: Pick<Articulo, "tipoCatalogo">) => a.tipoCatalogo === "servicio";
const esSuscripcion = (a: Pick<Articulo, "categoria">) => a.categoria === "Suscripciones" || a.categoria === "Licencias";
export const etiquetaServicio = (a: Articulo) => (esSuscripcion(a) ? "Suscripción" : "Servicio");

const CLAVES_PRODUCTO = ["procesador", "ram", "almacenamiento", "capacidad", "pantalla", "compatibilidad", "potencia", "estado", "color"];

/** Hasta tres datos clave de un producto, sacados de su ficha. */
function datosClave(a: Articulo): string[] {
  const e = a.especificaciones ?? {};
  return CLAVES_PRODUCTO.map(k => e[k]?.trim()).filter((v): v is string => Boolean(v)).slice(0, 3);
}

/** Lo que incluye un servicio, en una frase corta. */
function resumenServicio(a: Articulo): string {
  const e = a.especificaciones ?? {};
  return (e.incluye || a.fichaAtencion?.incluye || a.descripcion || e.plan || "").trim();
}

const periodoServicio = (a: Articulo) => a.especificaciones?.duracion?.trim() || "";

export function Disponibilidad({ stock, servicio }: { stock: number; servicio?: boolean }) {
  if (servicio) return <span className="st-badge bg-[var(--st-petrol-soft)] text-[var(--st-petrol)]"><span aria-hidden className="st-punto" />Disponible</span>;
  return stock > 0
    ? <span className="st-badge bg-[#e6f3ec] text-[var(--st-ok)]"><span aria-hidden className="st-punto" />En stock</span>
    : <span className="st-badge bg-[#fbf0df] text-[var(--st-warn)]"><span aria-hidden className="st-punto" />Agotado</span>;
}

type Variante = "producto" | "servicio" | "compacto";

export function ConsultarArticulo({ articulo, numero, variante, className = "" }: {
  articulo: Articulo; numero: string | null; variante?: Variante; className?: string;
}) {
  const enlace = enlaceWhatsApp(numero, consultaDeArticulo(articulo));
  if (!enlace) return <p className="text-sm text-[var(--st-muted)]">WhatsApp no está disponible en este momento.</p>;
  const tipo: Variante = variante ?? (esServicio(articulo) ? "servicio" : "producto");
  const disponible = disponibleArticulo(articulo);
  const texto = tipo === "servicio"
    ? (esSuscripcion(articulo) ? "Activar por WhatsApp" : "Solicitar por WhatsApp")
    : tipo === "compacto" ? (disponible ? "Consultar" : "Reposición")
    : disponible ? "Consultar por WhatsApp" : "Consultar reposición";
  const estilo = tipo === "servicio" ? "st-btn-petrol" : tipo === "compacto" ? "st-btn-linea" : "st-btn-ink";
  return (
    <a href={enlace} target="_blank" rel="noopener noreferrer" aria-label={texto.replace("por WhatsApp", "").trim() + " " + articulo.nombre + " por WhatsApp"}
      className={`st-btn ${estilo} ${className}`}>
      <MessageCircle aria-hidden className="size-[17px] shrink-0" />
      {texto}
    </a>
  );
}

function FotoVacia({ articulo }: { articulo: Articulo }) {
  const Icono = !esServicio(articulo) ? Box
    : esSuscripcion(articulo) ? KeyRound
    : articulo.categoria === "Reparación" || articulo.categoria === "Instalación" ? Wrench : Sparkles;
  return <div className="grid size-full place-items-center text-[var(--st-muted)]">
    <span className="grid size-16 place-items-center rounded-2xl bg-white/70 shadow-[0_1px_0_rgba(15,31,38,0.06)]">
      <Icono aria-hidden className="size-7" strokeWidth={1.5} />
    </span>
  </div>;
}

export function GaleriaProducto({ articulo }: { articulo: Articulo }) {
  const fotos = articulo.fotosIds ?? (articulo.fotoId ? [articulo.fotoId] : []);
  const [seleccion, setSeleccion] = useState(0);
  const activa = fotos[seleccion];
  const servicio = esServicio(articulo);
  const fondo = servicio ? "bg-[linear-gradient(150deg,#e3efef,#d3e6e6)]" : "bg-[var(--st-stage)]";
  const mezcla = servicio ? "rounded-xl" : "mix-blend-multiply";
  return (
    <div className="min-w-0">
      <div className={`grid aspect-square w-full place-items-center overflow-hidden rounded-[24px] border border-[var(--st-line)] sm:aspect-[5/4] ${fondo}`}>
        {activa ? <img key={activa} src={urlFotoCatalogo(articulo.id, activa)} alt={articulo.nombre + ", foto " + (seleccion + 1)}
          fetchPriority="high" className={`size-full object-contain p-6 sm:p-10 ${mezcla}`} /> : <FotoVacia articulo={articulo} />}
      </div>
      {fotos.length > 1 && <ul className="mt-3 flex flex-wrap gap-2.5" aria-label="Fotos del artículo">
        {fotos.map((id, indice) => <li key={id}>
          <button type="button" aria-label={"Ver foto " + (indice + 1)} aria-pressed={indice === seleccion} onClick={() => setSeleccion(indice)}
            className={"size-16 cursor-pointer overflow-hidden rounded-xl border bg-[var(--st-stage)] p-1.5 transition sm:size-20 " +
              (indice === seleccion ? "border-[var(--st-petrol)] ring-2 ring-[var(--st-petrol)]/25" : "border-[var(--st-line)] hover:border-[#b9c4c1]")}>
            <img src={urlFotoCatalogo(articulo.id, id)} alt="" className={`size-full object-contain ${mezcla}`} />
          </button>
        </li>)}
      </ul>}
    </div>
  );
}

function TarjetaArticulo({ a, numero, orden }: { a: Articulo; numero: string | null; orden: number }) {
  const servicio = esServicio(a);
  const enlace = "/catalogo/" + a.id;
  const datos = servicio ? [] : datosClave(a);
  const resumen = servicio ? resumenServicio(a) : "";
  const periodo = servicio ? periodoServicio(a) : "";
  return (
    <li className="st-tarjeta" data-tipo={servicio ? "servicio" : "producto"} style={{ animationDelay: Math.min(orden, 8) * 35 + "ms" }}>
      <Link href={enlace} prefetch={false} tabIndex={-1} aria-hidden className="st-escenario">
        {a.fotoId ? <img src={urlFotoCatalogo(a.id, a.fotoId)} alt="" loading="lazy" /> : <FotoVacia articulo={a} />}
        {servicio && <span className="st-badge st-badge-servicio st-badge-flotante">{etiquetaServicio(a)}</span>}
      </Link>
      <div className="flex flex-1 flex-col gap-3 px-5 pt-4 pb-5">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-medium text-[var(--st-muted)]">{a.categoria}</span>
          {!servicio && <Disponibilidad stock={a.stock} />}
        </div>
        <Link href={enlace} prefetch={false} className="rounded-md hover:text-[var(--st-petrol)]">
          <h3 className="st-display line-clamp-2 text-[18px] leading-snug font-bold tracking-[-0.015em] break-words">{a.nombre}</h3>
        </Link>
        {datos.length > 0 && <ul className="flex flex-wrap gap-1.5" aria-label="Datos clave">
          {datos.map(d => <li key={d} className="rounded-md bg-[var(--st-stage)] px-2 py-1 text-[12.5px] font-medium text-[#33454c]">{d}</li>)}
        </ul>}
        {resumen && <p className="line-clamp-2 text-[14px] leading-relaxed text-[var(--st-muted)]">{resumen}</p>}
        <p className="mt-auto flex items-baseline gap-1.5 pt-1">
          <span className="st-precio text-[23px] font-extrabold">{importeTienda(a.precio)}</span>
          {periodo && <span className="text-[13px] font-medium text-[var(--st-muted)]">/ {periodo}</span>}
        </p>
        {servicio
          ? (enlaceWhatsApp(numero, consultaDeArticulo(a))
            ? <ConsultarArticulo articulo={a} numero={numero} className="w-full" />
            : <Link href={enlace} prefetch={false} className="st-btn st-btn-petrol w-full">Ver detalles</Link>)
          : enlaceWhatsApp(numero, consultaDeArticulo(a))
            ? <div className="grid grid-cols-[1fr_auto] gap-2">
              <Link href={enlace} prefetch={false} className="st-btn st-btn-ink">Ver detalles</Link>
              <ConsultarArticulo articulo={a} numero={numero} variante="compacto" />
            </div>
            : <Link href={enlace} prefetch={false} className="st-btn st-btn-ink w-full">Ver detalles</Link>}
      </div>
    </li>
  );
}

const PESTANAS: { id: FiltroTipo; nombre: string }[] = [
  { id: "todos", nombre: "Todos" },
  { id: "producto", nombre: "Productos" },
  { id: "servicio", nombre: "Servicios" },
];

const deTipo = (a: Articulo, tipo: FiltroTipo) => tipo === "todos" || (tipo === "servicio") === esServicio(a);

export function CatalogoPublico({ articulos, numero, tipoInicial = "todos" }: {
  articulos: Articulo[]; numero: string | null; tipoInicial?: FiltroTipo;
}) {
  const [busqueda, buscar] = useState("");
  const [categoria, seleccionar] = useState("");
  const [tipo, cambiarTipo] = useState<FiltroTipo>(tipoInicial);
  useEffect(() => { cambiarTipo(tipoInicial); seleccionar(""); }, [tipoInicial]);

  const delTipo = articulos.filter(a => deTipo(a, tipo));
  const categorias = [...new Set(delTipo.map(a => a.categoria))].sort((a, b) => a.localeCompare(b, "es"));
  const palabras = normalizar(busqueda).trim().split(/\s+/);
  const visibles = delTipo.filter(a => {
    const ficha = normalizar([a.sku, a.nombre, a.categoria, detalleArticulo(a)].join(" "));
    return (!categoria || a.categoria === categoria) && palabras.every(palabra => ficha.includes(palabra));
  });
  const cuenta = (t: FiltroTipo) => articulos.filter(a => deTipo(a, t)).length;
  const indice = PESTANAS.findIndex(p => p.id === tipo);
  const elegirTipo = (t: FiltroTipo) => { cambiarTipo(t); seleccionar(""); };
  const limpiar = () => { buscar(""); seleccionar(""); cambiarTipo("todos"); };

  return (
    <section id="catalogo" aria-labelledby="titulo-catalogo" className="mx-auto max-w-7xl scroll-mt-20 px-5 pt-14 pb-10 sm:px-8 sm:pt-20">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-5">
        <div>
          <h2 id="titulo-catalogo" className="st-display text-[34px] leading-none font-extrabold tracking-[-0.04em] sm:text-[44px]">Catálogo</h2>
          <p aria-live="polite" className="mt-2.5 text-[15px] text-[var(--st-muted)]">
            {visibles.length} {visibles.length === 1 ? "artículo" : "artículos"}{categoria ? " en " + categoria : ""}
          </p>
        </div>
        {articulos.length > 0 && <label className="st-buscador flex min-h-12 w-full items-center gap-2.5 px-3.5 sm:w-80">
          <Search aria-hidden className="size-[18px] shrink-0 text-[var(--st-muted)]" />
          <input type="search" aria-label="Buscar artículos" placeholder="Buscar por nombre, marca o SKU" value={busqueda}
            onChange={e => buscar(e.target.value)} className="min-h-11 min-w-0 flex-1 text-[15px] placeholder:text-[#8a979b]" />
          {busqueda && <button type="button" onClick={() => buscar("")} aria-label="Borrar búsqueda"
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-[var(--st-muted)] hover:bg-[var(--st-stage)] hover:text-[var(--st-ink)]">
            <X aria-hidden className="size-4" />
          </button>}
        </label>}
      </div>

      {articulos.length > 0 && <div className="mt-7 flex flex-col gap-4">
        <div role="tablist" aria-label="Tipo de artículo" className="st-pestanas w-full sm:w-auto sm:self-start">
          <span aria-hidden className="st-pestanas-indicador" style={{ width: "calc((100% - 8px) / 3)", transform: `translateX(${indice * 100}%)` }} />
          {PESTANAS.map(p => <button key={p.id} type="button" role="tab" aria-selected={tipo === p.id} aria-controls="lista-catalogo"
            onClick={() => elegirTipo(p.id)} className="st-pestana">
            {p.nombre} <span className="ml-1 text-[12.5px] font-medium opacity-70">{cuenta(p.id)}</span>
          </button>)}
        </div>
        {categorias.length > 1 && <div className="st-chips-scroll -mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
          <ul className="flex w-max gap-2 sm:w-auto sm:flex-wrap" aria-label="Categorías">
            <li><button type="button" aria-pressed={!categoria} onClick={() => seleccionar("")} className="st-chip">Todas</button></li>
            {categorias.map(c => <li key={c}>
              <button type="button" aria-pressed={categoria === c} onClick={() => seleccionar(categoria === c ? "" : c)} className="st-chip">{c}</button>
            </li>)}
          </ul>
        </div>}
      </div>}

      {visibles.length
        ? <ul id="lista-catalogo" key={tipo + categoria} className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:gap-6">
          {visibles.map((a, i) => <TarjetaArticulo key={a.id} a={a} numero={numero} orden={i} />)}
        </ul>
        : <div id="lista-catalogo" className="mt-8 flex flex-col items-start gap-3 rounded-[20px] border border-dashed border-[#c9d2cf] bg-[var(--st-card)] px-6 py-10">
          <p className="st-display text-lg font-bold">{articulos.length ? "No hay artículos que coincidan" : "Todavía no hay artículos publicados"}</p>
          <p className="text-sm text-[var(--st-muted)]">
            {articulos.length ? "Prueba con otra palabra o quita los filtros." : "Escríbenos por WhatsApp y te contamos qué tenemos disponible."}
          </p>
          {articulos.length > 0 && <button type="button" onClick={limpiar} className="st-btn st-btn-linea mt-1">Quitar filtros</button>}
        </div>}
    </section>
  );
}
