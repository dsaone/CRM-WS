"use client";

import { useEffect, useState } from "react";
import { confirmar } from "../confirmaciones";

const API = "/api/articulos/autocompletar";
export function AjustesCatalogo() {
  const [config, setConfig] = useState<{ modelo: string; web: boolean; tieneClave: boolean } | null>(null);
  const [modelos, setModelos] = useState<{ id: string; nombre: string }[]>([]);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    void fetch(API).then(async r => {
      if (!r.ok) throw new Error();
      setConfig(await r.json());
    }).catch(() => setError("No se pudieron cargar los ajustes del catálogo."));
  }, []);

  async function actuar(accion: "modelos" | "guardar") {
    if (!config || ocupado) return;
    setOcupado(true);
    setError("");
    try {
      const r = accion === "modelos" ? await fetch(API + "?modelos=1") : await fetch(API, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...config, accion: "ajustes" }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      if (accion === "modelos") setModelos(d);
      else confirmar("Ajustes del catálogo guardados");
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo completar la operación."); }
    finally { setOcupado(false); }
  }

  return <section className="space-y-3 rounded-xl border border-linea bg-white p-4">
    <h2 className="text-sm font-semibold">Autocompletado de fichas</h2>
    {config && <>
      <p className="text-xs text-secundario">{config.tieneClave ? "Usa la clave global de OpenRouter." : "Configura la clave global de OpenRouter en Asistente."}</p>
      <label className="block text-sm">Modelo de OpenRouter
        <input value={config.modelo} list="modelos-catalogo" maxLength={180} placeholder="Identificador del modelo"
          onChange={e => setConfig({ ...config, modelo: e.target.value })} className="mt-1 w-full rounded-lg border border-linea px-3 py-2" />
        <datalist id="modelos-catalogo">{modelos.map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}</datalist>
      </label>
      <label className="block text-sm"><input type="checkbox" checked={config.web}
        onChange={e => setConfig({ ...config, web: e.target.checked })} /> Buscar fuentes web para productos, licencias y suscripciones</label>
      <div className="flex gap-2">
        <button type="button" disabled={ocupado} className="rounded-lg border border-linea px-3 py-2 text-xs" onClick={() => void actuar("modelos")}>Cargar modelos</button>
        <button type="button" disabled={ocupado} className="rounded-lg bg-tinta px-3 py-2 text-xs text-white" onClick={() => void actuar("guardar")}>Guardar</button>
      </div>
    </>}
    {error && <p role="alert" className="text-xs text-error-texto">{error}</p>}
  </section>;
}
