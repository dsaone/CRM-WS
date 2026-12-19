"use client";

import { Archive, Box, CircleDollarSign, ExternalLink, ImagePlus, PackagePlus, Pencil, Plus, Search, ShoppingBag } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { importeTienda, MAX_FOTOS_ARTICULO, type ArticuloInventario, type Inventario } from "@/lib/tienda";
import { confirmar } from "./confirmaciones";

const CAMPO = "mt-1 min-h-10 w-full rounded-lg border border-linea bg-white px-3 py-2 font-normal text-sm";
const BOTON = "inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-linea bg-white px-3 py-2 text-xs font-medium hover:bg-lienzo disabled:opacity-50";
const PRIMARIO = "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-tinta px-4 py-2 text-sm font-medium text-white disabled:opacity-50";

function Campo({ nombre, children }: { nombre: string; children: ReactNode }) {
  return <label className="block text-sm font-medium">{nombre}{children}</label>;
}

async function leerJSON(r: Response) {
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(d?.error ?? "No se pudo completar la operación.");
  return d;
}

function importe(formulario: FormData, nombre: string) {
  const n = String(formulario.get(nombre) ?? "").replace(",", ".").trim();
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(n)) throw new Error("Escribe el importe en pesos con hasta dos decimales.");
  return Math.round(Number(n) * 100);
}

async function fotoDe(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Usa imágenes JPEG, PNG o WebP.");
  const limite = 650_000;
  let archivo: Blob = file;
  if (file.size > limite) {
    const imagen = await createImageBitmap(file);
    try {
      const lienzo = document.createElement("canvas");
      const contexto = lienzo.getContext("2d");
      if (!contexto) throw new Error("El navegador no pudo preparar la foto.");
      for (const lado of [1600, 1200, 900, 640]) {
        const escala = Math.min(1, lado / Math.max(imagen.width, imagen.height));
        lienzo.width = Math.max(1, Math.round(imagen.width * escala));
        lienzo.height = Math.max(1, Math.round(imagen.height * escala));
        contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
        const reducida = await new Promise<Blob | null>(resolver => lienzo.toBlob(resolver, "image/webp", 0.84));
        if (reducida && reducida.size <= limite) { archivo = reducida; break; }
      }
      if (archivo === file) throw new Error("Reduce el tamaño de «" + file.name + "» e inténtalo de nuevo.");
    } finally {
      imagen.close();
    }
  }
  const data = await new Promise<string>((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(String(lector.result).split(",")[1]);
    lector.onerror = rechazar;
    lector.readAsDataURL(archivo);
  });
  return { mime: archivo.type, datos: data };
}

type Editor = { tipo: "articulo"; articulo?: ArticuloInventario } | { tipo: "entrada" | "venta"; articulo: ArticuloInventario; id: string };
type FotoPendiente = string | File;

function Miniatura({ foto }: { foto: FotoPendiente }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (typeof foto === "string") return;
    const temporal = URL.createObjectURL(foto);
    setUrl(temporal);
    return () => URL.revokeObjectURL(temporal);
  }, [foto]);
  const src = typeof foto === "string" ? "/api/medio?id=" + encodeURIComponent(foto) : url;
  return src ? <img src={src} alt="" className="size-16 shrink-0 rounded-lg bg-lienzo object-contain" /> : null;
}

export function VistaArticulos() {
  const [datos, setDatos] = useState<Inventario | null>(null);
  const [filtro, setFiltro] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [galeria, setGaleria] = useState<FotoPendiente[]>([]);
  const formulario = useRef<HTMLFormElement>(null);
  useEffect(() => { if (editor) formulario.current?.querySelector<HTMLInputElement>("input")?.focus(); }, [editor]);
  const refrescar = useCallback(async () => setDatos(await leerJSON(await fetch("/api/articulos", { cache: "no-store" }))), []);
  useEffect(() => { void refrescar().catch(() => setError("No se pudieron cargar los artículos.")); }, [refrescar]);

  function editar(e: Editor | null) {
    setError("");
    setGaleria(e?.tipo === "articulo" ? e.articulo?.fotosIds ?? [] : []);
    setEditor(e);
  }

  async function guardar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!editor || ocupado) return;
    const form = new FormData(ev.currentTarget);
    setOcupado(true);
    setError("");
    try {
      let cuerpo: object;
      if (editor.tipo === "articulo") {
        const fotosAnteriores = editor.articulo?.fotosIds ?? [];
        const cambio = galeria.length !== fotosAnteriores.length || galeria.some((foto, i) => foto !== fotosAnteriores[i]);
        const fotos = cambio ? await Promise.all(galeria.map(foto => typeof foto === "string" ? { id: foto } : fotoDe(foto))) : undefined;
        cuerpo = { accion: "guardar", id: editor.articulo?.id, sku: form.get("sku"), nombre: form.get("nombre"), categoria: form.get("categoria"),
          descripcion: form.get("descripcion"), precio: importe(form, "precio"), visible: !!form.get("visible"),
          ...(fotos ? { galeria: fotos, fotosAnteriores } : {}) };
      } else {
        cuerpo = { accion: "movimiento", tipo: editor.tipo, id: editor.id, articuloId: editor.articulo.id,
          cantidad: Number(form.get("cantidad")), unitario: importe(form, "unitario") };
      }
      await leerJSON(await fetch("/api/articulos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) }));
      editar(null);
      confirmar("Cambios guardados");
      await refrescar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally { setOcupado(false); }
  }

  const t = datos?.totales;
  const a = editor?.articulo;
  const visibles = datos?.articulos.filter(p => (p.sku + " " + p.nombre + " " + p.categoria).toLocaleLowerCase("es").includes(filtro.trim().toLocaleLowerCase("es"))) ?? [];
  return (
    <div className="space-y-5">
      {t && <dl className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        {[
          ["Unidades en stock", t.stock, Box],
          ["Unidades vendidas", t.vendidos, ShoppingBag],
          ["Inversión en compras", importeTienda(t.invertido), PackagePlus],
          ["Valor del stock al costo", importeTienda(t.valorStock), Archive],
          ["Ingresos por ventas", importeTienda(t.ingresos), CircleDollarSign],
          ["Costo de lo vendido", importeTienda(t.costoVendido), PackagePlus],
          ["Ganancia bruta", importeTienda(t.ingresos - t.costoVendido), CircleDollarSign],
        ].map(([nombre, valor, Icono]) => {
          const Icon = Icono as typeof Box;
          return <div key={String(nombre)} className="min-w-0 rounded-xl border border-linea bg-white px-3 py-4 sm:px-4">
            <dt className="flex items-center gap-2 text-xs text-secundario"><Icon className="size-4 shrink-0" aria-hidden />{String(nombre)}</dt>
            <dd className="mt-2 break-words text-lg font-semibold tabular-nums">{String(valor)}</dd>
          </div>;
        })}
      </dl>}
      {t && <p className="text-xs text-secundario">La ganancia bruta resta de las ventas el costo de las unidades vendidas.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-w-0 items-center gap-2 rounded-lg border border-linea bg-white px-3">
          <Search className="size-4 text-secundario" aria-hidden />
          <input value={filtro} onChange={e => setFiltro(e.target.value)} type="search" placeholder="Buscar artículo o SKU" aria-label="Buscar artículo o SKU" className="min-h-10 min-w-0 text-sm outline-none" />
        </label>
        <div className="flex flex-wrap gap-2">
          <a href="/" target="_blank" rel="noopener noreferrer" className={BOTON}>Ver tienda <ExternalLink className="size-3.5" aria-hidden /></a>
          <button type="button" className={PRIMARIO} onClick={() => editar({ tipo: "articulo" })}><Plus className="size-4" aria-hidden />Nuevo artículo</button>
        </div>
      </div>
      {editor && <form ref={formulario} key={editor.tipo + (a?.id ?? "")} onSubmit={guardar} className="rounded-xl border border-linea bg-white p-4 sm:p-5">
        <h2 className="mb-4 text-base font-semibold">{editor.tipo === "articulo" ? (a ? "Editar artículo" : "Nuevo artículo") : (editor.tipo === "entrada" ? "Entrada de stock" : "Registrar venta")}</h2>
        {editor.tipo === "articulo" ? <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo nombre="Nombre"><input name="nombre" className={CAMPO} required maxLength={100} defaultValue={a?.nombre} /></Campo>
            <Campo nombre="Código (SKU)"><input name="sku" className={CAMPO} required maxLength={48} defaultValue={a?.sku} /></Campo>
            <Campo nombre="Categoría"><input name="categoria" className={CAMPO} required maxLength={60} defaultValue={a?.categoria} placeholder="Computadoras, celulares…" /></Campo>
            <Campo nombre="Precio de venta (RD$)"><input name="precio" className={CAMPO} required inputMode="decimal" defaultValue={a ? (a.precio / 100).toFixed(2) : ""} /></Campo>
            <div className="sm:col-span-2"><Campo nombre="Descripción y especificaciones">
              <textarea name="descripcion" className={CAMPO} rows={3} maxLength={2000} defaultValue={a?.descripcion} placeholder="Memoria RAM, almacenamiento y usos recomendados" />
            </Campo></div>
            <div className="sm:col-span-2">
              <Campo nombre={"Fotos del artículo · " + galeria.length + " de " + MAX_FOTOS_ARTICULO}>
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple className={CAMPO}
                  disabled={ocupado || galeria.length >= MAX_FOTOS_ARTICULO} onChange={e => {
                    const fotos = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    if (fotos.length + galeria.length > MAX_FOTOS_ARTICULO) {
                      setError("Puedes añadir hasta " + MAX_FOTOS_ARTICULO + " fotos en total.");
                      return;
                    }
                    setError("");
                    setGaleria([...galeria, ...fotos]);
                  }} />
              </Campo>
              {galeria.length > 0 && <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {galeria.map((foto, i) => <li key={i} className="flex min-w-0 items-center gap-2 rounded-lg border border-linea p-2">
                  <Miniatura foto={foto} />
                  <div className="min-w-0">
                    <p className="mb-1 truncate text-xs font-medium">{i === 0 ? "Foto principal" : "Foto " + (i + 1)}</p>
                    <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs">
                      {i > 0 && <button type="button" className="underline" disabled={ocupado}
                        onClick={() => setGaleria([foto, ...galeria.filter((_, j) => i !== j)])}>Hacer principal</button>}
                      <button type="button" className="underline" disabled={ocupado}
                        onClick={() => setGaleria(galeria.filter((_, j) => i !== j))}>Quitar</button>
                    </div>
                  </div>
                </li>)}
              </ul>}
            </div>
            <label className="block text-sm sm:col-span-2"><input type="checkbox" name="visible" defaultChecked={a?.visible ?? true} /> Mostrar en la tienda y en el catálogo del asistente</label>
          </div>
        </> : <>
          <p className="mb-3 text-sm text-secundario">{a?.nombre} · {a?.stock} en stock</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo nombre="Unidades"><input name="cantidad" className={CAMPO} required type="number" min={1} max={editor.tipo === "venta" ? a?.stock : 10000} defaultValue={1} /></Campo>
            <Campo nombre={editor.tipo === "entrada" ? "Costo por unidad (RD$)" : "Precio cobrado por unidad (RD$)"}>
              <input name="unitario" className={CAMPO} required inputMode="decimal" defaultValue={editor.tipo === "venta" && a ? (a.precio / 100).toFixed(2) : ""} />
            </Campo>
          </div>
        </>}
        {error && <p role="alert" className="mt-3 text-sm text-error-texto">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button className={PRIMARIO} disabled={ocupado}>{ocupado ? "Guardando…" : "Guardar"}</button>
          <button type="button" className={BOTON} disabled={ocupado} onClick={() => editar(null)}>Cancelar</button>
        </div>
      </form>}
      {!editor && error && <p role="alert" className="text-sm text-error-texto">{error}</p>}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {visibles.map(p => <li key={p.id} className="min-w-0 rounded-xl border border-linea bg-white p-4">
          <div className="flex gap-3">
            {p.fotoId ? <img alt="" loading="lazy" src={"/api/medio?id=" + p.fotoId} className="size-20 shrink-0 rounded-lg bg-lienzo object-contain" />
              : <div className="grid size-20 shrink-0 place-items-center rounded-lg bg-lienzo text-secundario"><ImagePlus aria-hidden /></div>}
            <div className="min-w-0">
              <p className="text-xs text-secundario">{p.categoria} · {p.sku}</p>
              <h3 className="break-words text-sm font-semibold">{p.nombre}</h3>
              <span className="text-sm">{importeTienda(p.precio)}</span>
            </div>
          </div>
          <p className="mt-3 text-xs text-secundario">{p.stock} en stock · {p.vendidos} vendidos{p.visible ? "" : " · Oculto"}</p>
          {p.vendidos > 0 && <p className="mt-1 text-xs text-secundario">Ingresos {importeTienda(p.ingresos)} · Ganancia bruta {importeTienda(p.ingresos - p.costoVendido)}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={BOTON} onClick={() => editar({ tipo: "articulo", articulo: p })}><Pencil className="size-3" aria-hidden />Editar</button>
            <button type="button" className={BOTON} onClick={() => editar({ tipo: "entrada", articulo: p, id: crypto.randomUUID() })}>Añadir stock</button>
            <button type="button" className={BOTON} disabled={p.stock === 0} onClick={() => editar({ tipo: "venta", articulo: p, id: crypto.randomUUID() })}>Registrar venta</button>
          </div>
        </li>)}
      </ul>
      {!visibles.length && <p className="rounded-xl border border-linea bg-white p-5 text-sm text-secundario">{datos ? "No hay artículos que mostrar." : "Cargando artículos…"}</p>}
    </div>
  );
}
