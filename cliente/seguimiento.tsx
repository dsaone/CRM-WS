"use client";

import { useState } from "react";
import type { ContactoSeguimiento, Seguimiento } from "@/lib/seguimiento";
import { ETAPAS_VENTA } from "@/lib/ventas";
import { hrefDe } from "./navegacion";
import { confirmar } from "./confirmaciones";

const BOTON = "rounded-lg border border-linea bg-white px-3 py-2 text-sm disabled:opacity-50";
const CAMPO = "w-full rounded-lg border border-linea px-3 py-2 text-sm";
const formato = new Intl.DateTimeFormat("es-DO", { dateStyle: "short", timeStyle: "short" });

export function VistaSeguimiento({ filas, contactos, horas, ahora, recargar }: {
  filas: Seguimiento[]; contactos: ContactoSeguimiento[]; horas: number; ahora: number; recargar: () => Promise<void>;
}) {
  const [ediciones, editar] = useState<Record<string, string>>({});
  const [seleccion, seleccionar] = useState<string[]>([]);
  const [comun, setComun] = useState("");
  const [aprobado, aprobar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [filtro, setFiltro] = useState("todos");
  const [buscar, setBuscar] = useState("");
  const visibles = contactos.filter(c => c.cliente.toLowerCase().includes(buscar.trim().toLowerCase()) &&
    (filtro === "todos" || (filtro === "compraron" && c.compro) || (filtro === "no-compraron" && !c.compro) ||
      (filtro === "esperando" && c.esperando) || (filtro === "visto" && c.visto)));
  const porId = new Map(visibles.map(c => [c.leadId, c]));
  const opciones = filas.filter(f => porId.has(f.leadId));
  const sinBorrador = visibles.filter(c => !opciones.some(f => f.leadId === c.leadId));
  const elegidas = filas.filter(f => f.enviable && seleccion.includes(f.id));
  const actuales = new Map(filas.map(f => [f.id, f.leadId]));

  async function operar(v: object) {
    if (ocupado) return;
    setOcupado(true);
    setMensaje("");
    try {
      const r = await fetch("/api/seguimiento", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      await recargar();
      aprobar(false);
      if (typeof d.programados === "number") {
        seleccionar([]);
        setMensaje(`${d.programados} programados${d.omitidos.length ? ` · ${d.omitidos.length} omitidos por disponibilidad, duplicado o ventana vencida` : ""}.`);
      } else confirmar(typeof d.horas === "number" ? "Plazo de aviso guardado" : "Seguimiento cancelado");
    } catch (e) { setMensaje(e instanceof Error ? e.message : "No se pudo actualizar el seguimiento."); }
    finally { setOcupado(false); }
  }

  return <section className="space-y-4" aria-label="Seguimiento comercial">
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-linea bg-white p-4">
      <label className="grow text-sm">Buscar contacto<input type="search" className={CAMPO} value={buscar}
        onChange={e => { setBuscar(e.target.value); seleccionar([]); aprobar(false); }} /></label>
      <label className="grow text-sm">Filtrar contactos<select className={CAMPO} value={filtro}
        onChange={e => { setFiltro(e.target.value); seleccionar([]); aprobar(false); }}>
        <option value="todos">Todos</option><option value="compraron">Compraron</option><option value="no-compraron">No compraron</option>
        <option value="esperando">Esperando respuesta</option><option value="visto">En visto</option>
      </select></label>
      <form key={horas} className="flex items-end gap-2" onSubmit={e => {
        e.preventDefault();
        void operar({ accion: "plazo", horas: Number(new FormData(e.currentTarget).get("horas")) });
      }}>
        <label className="text-sm">Avisar después de (horas)<input name="horas" required type="number" min={0} max={168} className={CAMPO} defaultValue={horas} /></label>
        <button className={BOTON} disabled={ocupado}>Guardar plazo</button>
      </form>
    </div>
    <div className="space-y-3 rounded-xl border border-linea bg-white p-4">
      <p className="text-sm text-secundario">Los avisos aparecen después de {horas} horas sin respuesta. Puedes revisar los contactos y programar seguimientos elegibles antes del aviso, dentro de su ventana de WhatsApp.</p>
      <label className="block text-sm">Mensaje común opcional
        <textarea className={CAMPO} rows={2} maxLength={1000} value={comun} onChange={e => { setComun(e.target.value); aprobar(false); }}
          placeholder="Puedes usar {nombre} y {articulo}. Un mensaje individual editado tiene prioridad." />
      </label>
      <label className="block text-sm"><input type="checkbox" checked={aprobado} onChange={e => aprobar(e.target.checked)} /> Revisé los mensajes y autorizo su envío a los contactos seleccionados.</label>
      <button type="button" className={BOTON} disabled={ocupado || !aprobado || !elegidas.length}
        onClick={() => void operar({ accion: "programar", aprobado, ...(comun.trim() ? { comun: comun.trim() } : {}),
          seleccion: elegidas.map(f => ({ id: f.id, ...(ediciones[f.id]?.trim() ? { texto: ediciones[f.id].trim() } : {}) })),
        })}>Programar seguimiento ({elegidas.length})</button>
      {mensaje && <p role="status" className="text-sm">{mensaje}</p>}
    </div>
    {!visibles.length && <p className="text-sm text-secundario">No hay contactos para este filtro.</p>}
    <ul className="grid gap-3 lg:grid-cols-2">
      {opciones.map(f => <li key={f.id} className="space-y-3 rounded-xl border border-linea bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h3 className="font-semibold">{f.cliente}</h3>
            <p className="text-sm text-secundario">{f.articulo} · {ETAPAS_VENTA.find(([id]) => id === f.etapa)?.[1]}</p>
            <p className="text-xs text-secundario">{etiquetas(porId.get(f.leadId)!)}{f.enviable && f.desde <= ahora ? " · Aviso de seguimiento" : ""}</p></div>
          {f.enviable && <label className="text-sm"><input type="checkbox" checked={seleccion.includes(f.id)} disabled={ocupado}
            onChange={e => {
              const marcado = e.target.checked;
              seleccionar(prev => marcado ? [...prev.filter(id => actuales.get(id) !== f.leadId).slice(0,49), f.id] : prev.filter(id => id !== f.id));
              aprobar(false);
            }} /> Incluir</label>}
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer">Último intercambio</summary>
          <p className="mt-1 break-words">{f.ultimoCliente}</p>
          <p className="mt-1 break-words text-secundario">{f.ultimaRespuesta}</p>
        </details>
        {f.enviable && <label className="block text-sm">Borrador
          <textarea rows={3} maxLength={1000} className={CAMPO} value={ediciones[f.id] ?? (comun.trim() || f.borrador)}
            onChange={e => { editar(prev => ({ ...prev, [f.id]: e.target.value })); aprobar(false); }} />
        </label>}
        <div className="flex flex-wrap items-center gap-2">
          <a className={BOTON} href={hrefDe({ vista: "chats", cliente: f.leadId })}>Abrir chat</a>
          {f.estado === "programado" && <button className={BOTON} disabled={ocupado} onClick={() => void operar({ accion: "cancelar", id: f.id })}>Cancelar envío</button>}
          <span className="text-xs text-secundario">
            {f.estado === "programado" && f.programadoEn ? `Programado · ${formato.format(f.programadoEn)}` :
              f.estado === "incierto" ? "WhatsApp no confirmó el envío" : f.estado === "enviando" ? "Enviando…" :
              f.estado === "enviado" ? "Seguimiento enviado" : f.estado === "cancelado" ? "Envío cancelado" :
              f.enviable ? `Ventana abierta hasta ${formato.format(f.hasta)}` : "Ventana de WhatsApp cerrada"}
          </span>
        </div>
      </li>)}
      {sinBorrador.map(c => <li key={c.leadId} className="space-y-2 rounded-xl border border-linea bg-white p-4">
        <h3 className="font-semibold">{c.cliente}</h3>
        <p className="text-sm text-secundario">{etiquetas(c)}</p>
        <a className={BOTON + " inline-block"} href={hrefDe({ vista: "chats", cliente: c.leadId })}>Abrir chat</a>
      </li>)}
    </ul>
  </section>;
}

function etiquetas(c: ContactoSeguimiento) {
  return [c.compro ? "Compró" : "Sin compra confirmada", c.visto ? "En visto" : c.esperando ? "Esperando respuesta" : null]
    .filter(Boolean).join(" · ");
}
