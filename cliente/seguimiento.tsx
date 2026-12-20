"use client";

import { useState } from "react";
import type { Seguimiento } from "@/lib/seguimiento";
import { ETAPAS_VENTA } from "@/lib/ventas";
import { hrefDe } from "./navegacion";
import { confirmar } from "./confirmaciones";

const BOTON = "rounded-lg border border-linea bg-white px-3 py-2 text-sm disabled:opacity-50";
const CAMPO = "w-full rounded-lg border border-linea px-3 py-2 text-sm";
const formato = new Intl.DateTimeFormat("es-DO", { dateStyle: "short", timeStyle: "short" });

export function VistaSeguimiento({ filas, recargar }: { filas: Seguimiento[]; recargar: () => Promise<void> }) {
  const [ediciones, editar] = useState<Record<string, string>>({});
  const [seleccion, seleccionar] = useState<string[]>([]);
  const [comun, setComun] = useState("");
  const [aprobado, aprobar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState("");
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
      } else confirmar("Seguimiento cancelado");
    } catch (e) { setMensaje(e instanceof Error ? e.message : "No se pudo actualizar el seguimiento."); }
    finally { setOcupado(false); }
  }

  return <section className="space-y-4" aria-label="Seguimiento comercial">
    <div className="space-y-3 rounded-xl border border-linea bg-white p-4">
      <p className="text-sm text-secundario">Después de 12 horas sin respuesta, revisa los borradores y selecciona a quién quieres escribir. Cada contacto recibe un solo seguimiento por conversación, dentro de su ventana de WhatsApp.</p>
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
    {!filas.length && <p className="text-sm text-secundario">No hay oportunidades en seguimiento.</p>}
    <ul className="grid gap-3 lg:grid-cols-2">
      {filas.map(f => <li key={f.id} className="space-y-3 rounded-xl border border-linea bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h3 className="font-semibold">{f.cliente}</h3>
            <p className="text-sm text-secundario">{f.articulo} · {ETAPAS_VENTA.find(([id]) => id === f.etapa)?.[1]}</p></div>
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
    </ul>
  </section>;
}
