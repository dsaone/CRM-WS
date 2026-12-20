"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DIAS_AVISO_RENOVACION, estadoRenovacion, type Renovacion } from "@/lib/renovaciones";
import { confirmar } from "./confirmaciones";
import { hrefDe } from "./navegacion";

const CAMPO = "mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm";
const BOTON = "rounded-lg border border-linea bg-white px-3 py-2 text-sm hover:bg-lienzo disabled:opacity-50";

async function leer(response: Response) {
  const d = await response.json().catch(() => null);
  if (!response.ok) throw new Error(d?.error ?? "No se pudo completar la operación.");
  return d;
}
function fechaVisible(s: string | null) {
  if (!s) return "Sin registrar";
  return new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(s + "T00:00:00Z"));
}
function etiqueta(dias: number | null) {
  if (dias === null) return "Fechas pendientes";
  if (dias === 0) return "Vence hoy";
  if (dias < 0) return dias === -1 ? "Venció ayer" : `Venció hace ${-dias} días`;
  if (dias <= DIAS_AVISO_RENOVACION) return dias === 1 ? "Vence mañana" : `Vence en ${dias} días`;
  return "Vigente";
}

export function VistaRenovaciones({ alGuardar }: { alGuardar: () => void }) {
  const [datos, setDatos] = useState<{ hoy: string; renovaciones: Renovacion[] } | null>(null);
  const [editando, setEditando] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState("todas");
  const [busqueda, setBusqueda] = useState("");
  const cargar = useCallback(async () => {
    setDatos(await leer(await fetch("/api/renovaciones", { cache: "no-store" })));
  }, []);
  useEffect(() => {
    void cargar().catch(e => setError(e.message));
    const reloj = setInterval(() => { if (document.visibilityState === "visible") void cargar().catch(() => {}); }, 60000);
    return () => clearInterval(reloj);
  }, [cargar]);

  async function guardar(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    if (ocupado) return;
    const f = new FormData(e.currentTarget);
    setOcupado(true);
    setError("");
    try {
      await leer(await fetch("/api/renovaciones", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, activacion: f.get("activacion"), vencimiento: f.get("vencimiento") }),
      }));
      await cargar();
      setEditando("");
      alGuardar();
      confirmar("Vigencia guardada");
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar la vigencia."); }
    finally { setOcupado(false); }
  }

  const visibles = datos?.renovaciones.filter(r =>
    (filtro === "todas" || filtro === estadoRenovacion(r.diasRestantes)) &&
    `${r.cliente} ${r.articulo} ${r.sku}`.toLocaleLowerCase("es").includes(busqueda.trim().toLocaleLowerCase("es"))
  );
  return <div className="space-y-4">
    <p className="text-sm text-secundario">Los avisos se muestran desde {DIAS_AVISO_RENOVACION} días antes del vencimiento, incluido el día en que vence.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Buscar cliente o suscripción<input className={CAMPO} type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} /></label>
      <label className="text-sm">Estado
        <select className={CAMPO} value={filtro} onChange={e => setFiltro(e.target.value)}>
          <option value="todas">Todas</option><option value="por-vencer">Por vencer</option><option value="vencida">Vencidas</option>
          <option value="sin-fechas">Fechas pendientes</option><option value="vigente">Vigentes</option>
        </select>
      </label>
    </div>
    {error && <p role="alert" className="text-sm text-error-texto">{error}</p>}
    {!datos && !error && <p role="status" className="text-sm text-secundario">Cargando renovaciones…</p>}
    {datos && !visibles?.length && <p className="rounded-xl border border-linea bg-white p-4 text-sm text-secundario">
      {datos.renovaciones.length ? "No hay suscripciones para estos filtros." : "Las suscripciones con pago confirmado aparecerán aquí."}
    </p>}
    <ul className="space-y-3">
      {visibles?.map(r => {
        const estado = estadoRenovacion(r.diasRestantes);
        return <li key={r.id} className="space-y-3 rounded-xl border border-linea bg-white p-4">
          <div className="flex flex-wrap justify-between gap-2">
            <div><h2 className="font-semibold">{r.articulo}</h2><p className="text-sm text-secundario">{r.cliente} · {r.sku}</p></div>
            <span className={`self-start rounded-full px-3 py-1 text-xs font-medium ${estado === "vencida" ? "bg-red-50 text-error-texto" :
              estado === "por-vencer" ? "bg-atencion/15 text-atencion-texto" : "bg-lienzo text-secundario"}`}>{etiqueta(r.diasRestantes)}</span>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-secundario">Activación</dt><dd>{fechaVisible(r.activacion)}</dd></div>
            <div><dt className="text-secundario">Vencimiento</dt><dd>{fechaVisible(r.vencimiento)}</dd></div>
          </dl>
          {editando === r.id && <form className="grid gap-2 sm:grid-cols-2" onSubmit={e => void guardar(e, r.id)}>
            <label className="text-sm">Fecha de activación
              <input type="date" name="activacion" required max={datos?.hoy} defaultValue={r.activacion ?? datos?.hoy} className={CAMPO} />
            </label>
            <label className="text-sm">Fecha de vencimiento
              <input type="date" name="vencimiento" required defaultValue={r.vencimiento ?? ""} className={CAMPO} />
            </label>
            <button disabled={ocupado} className="justify-self-start rounded-lg bg-tinta px-3 py-2 text-sm text-white disabled:opacity-50">Guardar vigencia</button>
          </form>}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={ocupado} className={BOTON} onClick={() => { setError(""); setEditando(editando === r.id ? "" : r.id); }}>
              {editando === r.id ? "Cancelar edición" : r.activacion ? "Editar vigencia" : "Registrar fechas"}
            </button>
            <a className={BOTON} href={hrefDe({ vista: "chats", cliente: r.leadId })}>Abrir chat</a>
          </div>
        </li>;
      })}
    </ul>
  </div>;
}
