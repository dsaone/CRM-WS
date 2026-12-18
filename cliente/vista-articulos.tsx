"use client";

import { Archive, Box, CircleDollarSign, ImagePlus, PackagePlus, Pencil, Plus, Search, ShoppingBag } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { importeTienda, type ArticuloInventario, type Inventario } from "@/lib/tienda";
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
  if (file.size > 2_500_000) throw new Error("La foto puede pesar hasta 2,5 MB.");
  const data = await new Promise<string>((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(String(lector.result).split(",")[1]);
    lector.onerror = rechazar;
    lector.readAsDataURL(file);
  });
  return { mime: file.type, datos: data };
}

type Editor = { tipo: "articulo"; articulo?: ArticuloInventario } | { tipo: "entrada" | "venta"; articulo: ArticuloInventario; id: string };

export function VistaArticulos() {
  const [datos, setDatos] = useState<Inventario | null>(null);
  const [filtro, setFiltro] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const formulario = useRef<HTMLFormElement>(null);
  useEffect(() => { if (editor) formulario.current?.querySelector<HTMLInputElement>("input")?.focus(); }, [editor]);
  const refrescar = useCallback(async () => setDatos(await leerJSON(await fetch("/api/articulos", { cache: "no-store" }))), []);
  useEffect(() => { void refrescar().catch(() => setError("No se pudieron cargar los artículos.")); }, [refrescar]);

  function editar(e: Editor | null) { setError(""); setEditor(e); }

  async function guardar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!editor || ocupado) return;
    const form = new FormData(ev.currentTarget);
    setOcupado(true);
    setError("");
    try {
      let cuerpo: object;
      if (editor.tipo === "articulo") {
        const archivo = form.get("foto");
        const foto = archivo instanceof File && archivo.size ? await fotoDe(archivo) : form.get("quitarFoto") ? null : undefined;
        cuerpo = { accion: "guardar", id: editor.articulo?.id, sku: form.get("sku"), nombre: form.get("nombre"), categoria: form.get("categoria"),
          descripcion: form.get("descripcion"), precio: importe(form, "precio"), visible: !!form.get("visible"), foto };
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
        <button type="button" className={PRIMARIO} onClick={() => editar({ tipo: "articulo" })}><Plus className="size-4" aria-hidden />Nuevo artículo</button>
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
            <Campo nombre="Foto principal"><input name="foto" type="file" accept="image/jpeg,image/png,image/webp" className={CAMPO} /></Campo>
            <div className="space-y-1.5">
              <label className="block text-sm"><input type="checkbox" name="visible" defaultChecked={a?.visible ?? true} /> Disponible en el catálogo del asistente</label>
              {a?.fotoId && <label className="block text-sm"><input type="checkbox" name="quitarFoto" /> Quitar la foto actual</label>}
            </div>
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
