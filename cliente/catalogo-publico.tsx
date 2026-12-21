"use client";

import Link from "next/link";
import { ArrowUpDown, Box, KeyRound, MessageCircle, Search, Sparkles, Wrench, X, ZoomIn } from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import { enlaceWhatsApp } from "@/lib/configuracion";
import { consultaDeArticulo, detalleArticulo, disponibleArticulo, importeTienda, precioReferenciaArticulo, urlFotoCatalogo, type Articulo } from "@/lib/tienda";

const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es");

export type FiltroTipo = "todos" | "producto" | "servicio";
type OrdenCatalogo = "destacados" | "menor" | "mayor";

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
  if (servicio) return <span className="st-badge bg-[var(--st-brand-soft)] text-[var(--st-brand)]"><span aria-hidden className="st-punto" />Disponible</span>;
  return stock > 0
    ? <span className="st-badge bg-[#e7f6ec] text-[var(--st-ok)]"><span aria-hidden className="st-punto" />En stock</span>
    : <span className="st-badge bg-[#fef3c7] text-[var(--st-warn)]"><span aria-hidden className="st-punto" />Agotado</span>;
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
  const estilo = tipo === "servicio" ? "st-btn-brand" : tipo === "compacto" ? "st-btn-linea" : "st-btn-ink";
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
    <span className="grid size-16 place-items-center rounded-2xl bg-white/80 shadow-[0_2px_8px_rgba(15,23,42,0.06)]">
      <Icono aria-hidden className="size-7 text-[var(--st-brand)]" strokeWidth={1.6} />
    </span>
  </div>;
}

export function GaleriaProducto({ articulo }: { articulo: Articulo }) {
  const fotos = articulo.fotosIds ?? (articulo.fotoId ? [articulo.fotoId] : []);
  const [seleccion, setSeleccion] = useState(0);
  const [zoom, setZoom] = useState({ activo: false, x: 50, y: 50 });
  const activa = fotos[seleccion];
  const servicio = esServicio(articulo);
  const fondo = servicio ? "bg-[linear-gradient(145deg,#ebf3ff,#dceaff)]" : "bg-[var(--st-stage)]";
  const mezcla = servicio ? "rounded-xl" : "mix-blend-multiply";

  const moverLupa = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100));
    const y = Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100));
    setZoom({ activo: true, x, y });
  };

  return (
    <div className="min-w-0">
      <div
        onMouseEnter={activa ? moverLupa : undefined}
        onMouseMove={activa ? moverLupa : undefined}
        onMouseLeave={() => setZoom(z => (z.activo ? { ...z, activo: false } : z))}
        className={`st-galeria-visor relative flex min-h-[280px] w-full items-center justify-center overflow-hidden rounded-[22px] border border-[var(--st-line)] p-4 sm:min-h-[380px] sm:p-6 ${fondo} ${activa ? "cursor-zoom-in" : ""}`}
      >
        {activa ? (
          <>
            <img
              key={activa}
              src={urlFotoCatalogo(articulo.id, activa)}
              alt={articulo.nombre + ", foto " + (seleccion + 1)}
              fetchPriority="high"
              style={zoom.activo ? { transformOrigin: `${zoom.x}% ${zoom.y}%`, transform: "scale(2.05)" } : undefined}
              className={`block h-auto max-h-[520px] w-auto max-w-full object-contain transition-transform duration-150 ease-out will-change-transform ${mezcla}`}
            />
            <span
              aria-hidden
              className={`pointer-events-none absolute right-3 bottom-3 hidden items-center gap-1.5 rounded-full border border-[var(--st-line)] bg-white/90 px-3 py-1 text-[12px] font-medium text-[var(--st-muted)] shadow-sm backdrop-blur-sm transition-opacity duration-200 sm:inline-flex ${zoom.activo ? "opacity-0" : "opacity-100"}`}
            >
              <ZoomIn className="size-3.5 text-[var(--st-brand)]" /> Pasa el cursor para acercar
            </span>
          </>
        ) : <FotoVacia articulo={articulo} />}
      </div>
      {fotos.length > 1 && <ul className="mt-3 flex flex-wrap gap-2.5" aria-label="Fotos del artículo">
        {fotos.map((id, indice) => <li key={id}>
          <button type="button" aria-label={"Ver foto " + (indice + 1)} aria-pressed={indice === seleccion} onClick={() => { setSeleccion(indice); setZoom({ activo: false, x: 50, y: 50 }); }}
            className={"flex size-16 cursor-pointer items-center justify-center overflow-hidden rounded-xl border bg-[var(--st-stage)] p-1.5 transition sm:size-20 " +
              (indice === seleccion ? "border-[var(--st-brand)] ring-2 ring-[var(--st-brand)]/25" : "border-[var(--st-line)] hover:border-[#94a3b8]")}>
            <img src={urlFotoCatalogo(articulo.id, id)} alt="" className={`max-h-full max-w-full object-contain ${mezcla}`} />
          </button>
        </li>)}
      </ul>}
    </div>
  );
}

function TarjetaArticulo({ a, numero, orden }: { a: Articulo; numero: string | null; orden: number }) {
  const servicio = esServicio(a);
  const enlace = "/catalogo/" + a.id;
  const tieneWhatsApp = Boolean(enlaceWhatsApp(numero, consultaDeArticulo(a)));
  const datos = servicio ? [] : datosClave(a);
  const resumen = servicio ? resumenServicio(a) : "";
  const periodo = servicio ? periodoServicio(a) : "";
  const referencia = precioReferenciaArticulo(a.precio, a.descuentoPorcentaje);
  const descuento = referencia ? a.descuentoPorcentaje : 0;
  const accionFlotante = tieneWhatsApp
    ? <ConsultarArticulo articulo={a} numero={numero} variante={servicio ? "servicio" : "producto"} className="w-full rounded-full shadow-[0_10px_24px_-10px_rgba(29,78,216,0.7)]" />
    : <Link href={enlace} prefetch={false} className="st-btn st-btn-brand w-full rounded-full shadow-[0_10px_24px_-10px_rgba(29,78,216,0.7)]">Ver detalles</Link>;

  return (
    <li className="st-tarjeta" data-tipo={servicio ? "servicio" : "producto"} style={{ animationDelay: Math.min(orden, 8) * 35 + "ms" }}>
      <div className="st-escenario">
        <Link href={enlace} prefetch={false} tabIndex={-1} aria-hidden className="flex size-full items-center justify-center">
          {a.fotoId ? <img src={urlFotoCatalogo(a.id, a.fotoId)} alt="" loading="lazy" /> : <FotoVacia articulo={a} />}
        </Link>
        {(servicio || Boolean(descuento)) && (
          <div className="st-badges-flotantes">
            {Boolean(descuento) && <span className="st-badge st-badge-descuento">-{descuento}%</span>}
            {servicio && <span className="st-badge st-badge-servicio">{etiquetaServicio(a)}</span>}
          </div>
        )}
        <div className="st-accion-hover">{accionFlotante}</div>
      </div>
      <div className="flex flex-1 flex-col gap-2.5 px-5 pt-4 pb-5">
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
          <span className="text-[12.5px] font-medium text-[var(--st-muted)]">{a.categoria}</span>
          {!servicio && <Disponibilidad stock={a.stock} />}
        </div>
        <Link href={enlace} prefetch={false} className="rounded-md hover:text-[var(--st-brand)]">
          <h3 className="st-display line-clamp-2 text-[17.5px] leading-snug font-bold tracking-[-0.015em] break-words">{a.nombre}</h3>
        </Link>
        {datos.length > 0 && <ul className="flex flex-wrap gap-1.5" aria-label="Datos clave">
          {datos.map(d => <li key={d} className="rounded-md bg-[var(--st-stage)] px-2 py-1 text-[12px] font-medium text-[#334155]">{d}</li>)}
        </ul>}
        {resumen && <p className="line-clamp-2 text-[13.5px] leading-relaxed text-[var(--st-muted)]">{resumen}</p>}
        <div className="mt-auto pt-2">
          <p className="text-[11.5px] font-medium text-[var(--st-muted)]">Precio</p>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="st-precio text-[24px] leading-none font-extrabold text-[var(--st-brand)]">{importeTienda(a.precio)}</span>
            {referencia && <span className="st-precio text-[14.5px] font-medium text-[#7b8798] line-through">{importeTienda(referencia)}</span>}
            {periodo && <span className="text-[13px] font-medium text-[var(--st-muted)]">/ {periodo}</span>}
          </p>
          {Boolean(descuento) && <p className="mt-1 text-[12.5px] font-medium text-[var(--st-brand)]">{descuento}% de descuento aplicado.</p>}
          {a.entregaEstimada && <p className="mt-1 text-[12.5px] text-[var(--st-ok)]">Entrega estimada <strong className="font-semibold">{a.entregaEstimada}</strong></p>}
        </div>
        <div className="st-accion-movil pt-1">
          {servicio
            ? (tieneWhatsApp
              ? <ConsultarArticulo articulo={a} numero={numero} className="w-full" />
              : <Link href={enlace} prefetch={false} className="st-btn st-btn-brand w-full">Ver detalles</Link>)
            : tieneWhatsApp
              ? <div className="grid grid-cols-[1fr_auto] gap-2">
                <Link href={enlace} prefetch={false} className="st-btn st-btn-ink">Ver detalles</Link>
                <ConsultarArticulo articulo={a} numero={numero} variante="compacto" />
              </div>
              : <Link href={enlace} prefetch={false} className="st-btn st-btn-ink w-full">Ver detalles</Link>}
        </div>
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

export function CatalogoPublico({ articulos, numero, tipoInicial = "todos", categoriaInicial = "" }: {
  articulos: Articulo[]; numero: string | null; tipoInicial?: FiltroTipo; categoriaInicial?: string;
}) {
  const [busqueda, buscar] = useState("");
  const [categoria, seleccionar] = useState(categoriaInicial);
  const [tipo, cambiarTipo] = useState<FiltroTipo>(tipoInicial);
  const [orden, ordenar] = useState<OrdenCatalogo>("destacados");

  useEffect(() => {
    cambiarTipo(tipoInicial);
    seleccionar(categoriaInicial);
  }, [tipoInicial, categoriaInicial]);

  const delTipo = articulos.filter(a => deTipo(a, tipo));
  const categorias = [...new Set(delTipo.map(a => a.categoria))].sort((a, b) => a.localeCompare(b, "es"));
  const categoriaActiva = categorias.includes(categoria) ? categoria : "";
  const palabras = normalizar(busqueda).trim().split(/\s+/);
  const filtrados = delTipo.filter(a => {
    const ficha = normalizar([a.sku, a.nombre, a.categoria, detalleArticulo(a)].join(" "));
    return (!categoriaActiva || a.categoria === categoriaActiva) && palabras.every(palabra => ficha.includes(palabra));
  });
  const visibles = orden === "menor"
    ? [...filtrados].sort((a, b) => a.precio - b.precio)
    : orden === "mayor"
      ? [...filtrados].sort((a, b) => b.precio - a.precio)
      : filtrados;

  const cuenta = (t: FiltroTipo) => articulos.filter(a => deTipo(a, t)).length;
  const indice = PESTANAS.findIndex(p => p.id === tipo);
  const elegirTipo = (t: FiltroTipo) => { cambiarTipo(t); seleccionar(""); };
  const limpiar = () => { buscar(""); seleccionar(""); cambiarTipo("todos"); ordenar("destacados"); };

  return (
    <section id="catalogo" aria-labelledby="titulo-catalogo" className="mx-auto max-w-7xl scroll-mt-24 px-5 py-14 sm:px-8 sm:py-18">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] font-semibold text-[var(--st-brand)]">Disponible en tienda</p>
          <h2 id="titulo-catalogo" className="st-display mt-1 text-[32px] leading-none font-extrabold tracking-[-0.035em] sm:text-[40px]">Catálogo</h2>
        </div>
        <p aria-live="polite" className="text-[14.5px] font-medium text-[var(--st-muted)]">
          {visibles.length} {visibles.length === 1 ? "artículo encontrado" : "artículos encontrados"}{categoriaActiva ? " en " + categoriaActiva : ""}
        </p>
      </div>

      {articulos.length > 0 && (
        <div className="st-panel-filtro mt-6 space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div role="tablist" aria-label="Tipo de artículo" className="st-pestanas w-full sm:w-auto sm:self-start">
              <span aria-hidden className="st-pestanas-indicador" style={{ width: "calc((100% - 8px) / 3)", transform: `translateX(${indice * 100}%)` }} />
              {PESTANAS.map(p => <button key={p.id} type="button" role="tab" aria-selected={tipo === p.id} aria-controls="lista-catalogo"
                onClick={() => elegirTipo(p.id)} className="st-pestana">
                {p.nombre} <span className="ml-1 text-[12px] font-medium opacity-70">{cuenta(p.id)}</span>
              </button>)}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center lg:flex-1 lg:justify-end">
              <label className="st-buscador flex min-h-11 w-full items-center gap-2.5 px-3.5 sm:max-w-xs lg:max-w-sm">
                <Search aria-hidden className="size-[17px] shrink-0 text-[var(--st-muted)]" />
                <input type="search" aria-label="Buscar artículos" placeholder="Buscar por nombre, marca o SKU" value={busqueda}
                  onChange={e => buscar(e.target.value)} className="min-h-10 min-w-0 flex-1 text-[14.5px] placeholder:text-[#8693a6]" />
                {busqueda && <button type="button" onClick={() => buscar("")} aria-label="Borrar búsqueda"
                  className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-[var(--st-muted)] hover:bg-[var(--st-stage)] hover:text-[var(--st-ink)]">
                  <X aria-hidden className="size-4" />
                </button>}
              </label>

              <label className="st-buscador inline-flex h-11 items-center gap-2 px-3 text-sm text-[var(--st-muted)]">
                <ArrowUpDown aria-hidden className="size-4 shrink-0" />
                <select aria-label="Ordenar catálogo" value={orden} onChange={e => ordenar(e.target.value as OrdenCatalogo)}
                  className="h-full cursor-pointer bg-transparent pr-1 text-[14px] font-medium text-[var(--st-ink)] outline-none">
                  <option value="destacados">Destacados</option>
                  <option value="menor">Menor precio</option>
                  <option value="mayor">Mayor precio</option>
                </select>
              </label>
            </div>
          </div>

          {categorias.length > 1 && <div className="st-scroll-oculto -mx-4 overflow-x-auto border-t border-[var(--st-line)] px-4 pt-3.5 sm:mx-0 sm:px-0">
            <ul className="flex w-max gap-2 sm:w-auto sm:flex-wrap" aria-label="Categorías">
              <li><button type="button" aria-pressed={!categoriaActiva} onClick={() => seleccionar("")} className="st-chip">Todas</button></li>
              {categorias.map(c => <li key={c}>
                <button type="button" aria-pressed={categoriaActiva === c} onClick={() => seleccionar(categoriaActiva === c ? "" : c)} className="st-chip">{c}</button>
              </li>)}
            </ul>
          </div>}
        </div>
      )}

      {visibles.length
        ? <ul id="lista-catalogo" key={tipo + categoriaActiva + orden} className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:gap-6">
          {visibles.map((a, i) => <TarjetaArticulo key={a.id} a={a} numero={numero} orden={i} />)}
        </ul>
        : <div id="lista-catalogo" className="mt-7 flex flex-col items-start gap-3 rounded-[20px] border border-dashed border-[#cbd5e1] bg-[var(--st-card)] px-6 py-10">
          <p className="st-display text-lg font-bold">{articulos.length ? "No hay artículos que coincidan" : "Todavía no hay artículos publicados"}</p>
          <p className="text-sm text-[var(--st-muted)]">
            {articulos.length ? "Prueba con otra palabra o quita los filtros." : "Escríbenos por WhatsApp y te contamos qué tenemos disponible."}
          </p>
          {articulos.length > 0 && <button type="button" onClick={limpiar} className="st-btn st-btn-linea mt-1">Quitar filtros</button>}
        </div>}
    </section>
  );
}
