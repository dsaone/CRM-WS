"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { importeTienda, type ArticuloInventario } from "@/lib/tienda";
import type { Lead } from "@/lib/tipos";
import { estadoPedido, ETAPAS_VENTA, type Oportunidad } from "@/lib/ventas";
import { confirmar } from "./confirmaciones";
import { hrefDe } from "./navegacion";
import type { ContactoSeguimiento, Seguimiento } from "@/lib/seguimiento";
import { VistaSeguimiento } from "./seguimiento";

const CAMPO = "mt-1 w-full rounded-lg border border-linea bg-white px-3 py-2 text-sm";
const BOTON = "rounded-lg border border-linea bg-white px-3 py-2 text-sm hover:bg-lienzo disabled:opacity-50";
const PRINCIPAL = "rounded-lg bg-tinta px-3 py-2 text-sm text-white disabled:opacity-50";
type Foto = { mensajeId: string; archivoId: string; ts: number; texto: string };

async function datos(r: Response) {
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(d?.error ?? "No se pudo completar la operación.");
  return d;
}
const medio = (id: string) => "/api/medio?id=" + encodeURIComponent(id);
const fecha = (ts: number) => new Intl.DateTimeFormat("es-DO", { dateStyle: "short", timeStyle: "short" }).format(ts);

function DetalleVenta({ o, articulos, operar, ocupado }: {
  o: Oportunidad; articulos: ArticuloInventario[]; operar: (v: object) => Promise<void>; ocupado: boolean;
}) {
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [carga, setCarga] = useState("");
  const [elegida, setElegida] = useState("");
  const [verificado, setVerificado] = useState(false);
  const [avisarPago, setAvisarPago] = useState(false);
  const [devolverChat, setDevolverChat] = useState(false);
  const [externo, setExterno] = useState("");
  const [modalidad, setModalidad] = useState<"envio" | "retiro" | "">(o.pedido?.modalidad ?? "");
  const abierto = o.etapa !== "cerrada";
  useEffect(() => {
    if (o.etapa !== "pago") return;
    const c = new AbortController();
    setCarga("Cargando adjuntos del chat…");
    void fetch("/api/ventas?comprobantes=" + encodeURIComponent(o.id), { signal: c.signal }).then(datos).then((v: Foto[]) => {
      setFotos(v);
      setCarga("");
    }).catch(() => { if (!c.signal.aborted) setCarga("No se pudieron cargar los adjuntos."); });
    return () => c.abort();
  }, [o.id,o.etapa,o.actualizadoEn]);

  function avanzar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const monto = String(f.get("importe") ?? "").trim().replace(",", ".");
    if (monto && !/^\d{1,7}(?:\.\d{1,2})?$/.test(monto)) {
      setExterno("Escribe el monto en pesos con hasta dos decimales.");
      return;
    }
    setExterno("");
    void operar({ accion: "avanzar", id: o.id, etapa: f.get("etapa"), ...(monto ? { importe: Math.round(Number(monto) * 100) } : {}) });
  }

  return <section aria-label="Detalle de oportunidad" className="space-y-4 rounded-xl border border-linea bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-semibold">{o.cliente}</h2><p className="text-sm text-secundario">{o.articulo ?? "Sin artículo vinculado"}</p></div>
      <a className={BOTON} href={hrefDe({ vista: "chats", cliente: o.leadId })}>Abrir chat</a>
    </div>
    {abierto && !o.articuloId && <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
      e.preventDefault();
      void operar({ accion: "vincular", id: o.id, articuloId: new FormData(e.currentTarget).get("articulo") });
    }}>
      <label className="grow text-sm">Artículo
        <select name="articulo" required className={CAMPO}><option value="">Selecciona un artículo</option>
          {articulos.map(a => <option key={a.id} value={a.id}>{a.nombre} · {a.sku}</option>)}
        </select>
      </label>
      <button className={BOTON} disabled={ocupado}>Vincular artículo</button>
    </form>}
    {abierto && o.articuloId && <form key={o.actualizadoEn} onSubmit={avanzar} className="flex flex-wrap items-end gap-2">
      <label className="grow text-sm">Etapa
        <select name="etapa" className={CAMPO} defaultValue={o.etapa}>
          {ETAPAS_VENTA.filter(([id]) => id !== "cerrada").map(([id,nombre]) => <option key={id} value={id}>{nombre}</option>)}
        </select>
      </label>
      <label className="grow text-sm">Monto acordado (RD$)
        <input name="importe" className={CAMPO} inputMode="decimal"
          defaultValue={o.importe === null ? "" : (o.importe / 100).toFixed(2)} />
      </label>
      <button className={BOTON} disabled={ocupado}>Guardar etapa</button>
    </form>}
    {externo && <p role="alert" className="text-sm text-error-texto">{externo}</p>}
    {(o.etapa === "pago" || o.comprobantes.length > 0) && <div className="space-y-3 border-t border-linea pt-3">
      <h3 className="text-sm font-semibold">Comprobantes</h3>
      <ul className="flex flex-wrap gap-3">
        {o.comprobantes.map(f => <li key={f.mensajeId} className="max-w-44 text-xs">
          <a className="underline" href={medio(f.archivoId)} target="_blank" rel="noopener noreferrer">Ver imagen · {fecha(f.ts)}</a>
          {f.referencia && <p className="break-words">{f.referencia}</p>}
        </li>)}
      </ul>
      {o.etapa === "pago" && <>
        <form className="space-y-2" onSubmit={e => {
          e.preventDefault();
          const ref = String(new FormData(e.currentTarget).get("referencia") ?? "");
          void operar({ accion: "comprobante", id: o.id, mensajeId: elegida, referencia: ref });
        }}>
          <label className="block text-sm">Imagen recibida en el chat
            <select required className={CAMPO} value={elegida} onChange={e => setElegida(e.target.value)}>
              <option value="">Selecciona el comprobante</option>
              {fotos.map(f => <option key={f.mensajeId} value={f.mensajeId}>{fecha(f.ts)} · {f.texto.slice(0, 60)}</option>)}
            </select>
          </label>
          {fotos.find(f => f.mensajeId === elegida) && <a className="text-sm underline" href={medio(fotos.find(f => f.mensajeId === elegida)!.archivoId)} target="_blank" rel="noopener noreferrer">Abrir imagen seleccionada</a>}
          <label className="block text-sm">Referencia (opcional)<input className={CAMPO} name="referencia" maxLength={150} /></label>
          <button className={BOTON} disabled={ocupado || !elegida}>Registrar comprobante</button>
          {carga && <p role="status" className="text-xs text-secundario">{carga}</p>}
          {!carga && !fotos.length && <p className="text-xs text-secundario">Este chat aún no tiene imágenes recibidas disponibles.</p>}
        </form>
        {o.comprobantes.length > 0 && <div className="space-y-2 rounded-lg border border-linea p-3">
          <p className="text-sm font-medium">Por verificar{ o.importe !== null ? " · " + importeTienda(o.importe) : ""}</p>
          <label className="block text-sm"><input type="checkbox" checked={verificado} onChange={e => setVerificado(e.target.checked)} /> Verifiqué el abono en el medio de pago.</label>
          <label className="block text-sm"><input type="checkbox" checked={avisarPago} onChange={e => setAvisarPago(e.target.checked)} /> Avisar al cliente por WhatsApp</label>
          {o.responsable === "equipo" && <label className="block text-sm"><input type="checkbox" checked={devolverChat}
            onChange={e => setDevolverChat(e.target.checked)} /> Devolver el chat al asistente</label>}
          {o.importe === null && <p className="text-xs text-secundario">Guarda el monto acordado antes de confirmar.</p>}
          <button className={PRINCIPAL} disabled={ocupado || !verificado || o.importe === null}
            onClick={() => void operar({ accion: "confirmar", id: o.id, revisado: verificado, avisar: avisarPago, devolver: devolverChat })}>Confirmar pago</button>
        </div>}
      </>}
    </div>}
    {o.pagoConfirmadoEn && <div className="space-y-2">
      <p className="text-sm font-medium">Pago confirmado · {fecha(o.pagoConfirmadoEn)}</p>
      {o.avisoPago && <p role="status" className="text-xs text-secundario">{{
        pendiente: "Aviso de pago en cola", enviando: "Enviando aviso de pago", enviado: "Aviso de pago enviado",
        omitido: "Aviso omitido. Revisa la ventana de WhatsApp y si el contacto acepta mensajes.",
        incierto: "WhatsApp no confirmó el aviso. Revisa el chat antes de escribirle.",
      }[o.avisoPago]}</p>}
      <div className="flex flex-wrap gap-2">
        {(!o.avisoPago || o.avisoPago === "omitido") && <button type="button" className={BOTON} disabled={ocupado}
          onClick={() => void operar({ accion: "pospago", id: o.id, avisar: true })}>Avisar pago confirmado</button>}
        {o.responsable === "equipo" && <button type="button" className={BOTON} disabled={ocupado}
          onClick={() => void operar({ accion: "pospago", id: o.id, devolver: true })}>Devolver al asistente</button>}
      </div>
    </div>}
    {o.pedido && <div className="space-y-3 border-t border-linea pt-3">
      <h3 className="text-sm font-semibold">Pedido</h3>
      <p className="text-sm">{estadoPedido(o.pedido)}{o.pedido.completadoEn && " · " + fecha(o.pedido.completadoEn)}</p>
      {o.suscripcion && <a className="inline-block text-sm underline" href={hrefDe({ vista: "renovaciones", cliente: null })}>Registrar fechas en Renovaciones</a>}
      {o.pedido.completadoEn === null && <>
        {o.pedido.tipo === "fisico" && <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
          e.preventDefault();
          if (modalidad) void operar({ accion: "modalidad-pedido", id: o.id, modalidad });
        }}>
          <label className="grow text-sm">Modalidad
            <select className={CAMPO} value={modalidad} onChange={e => setModalidad(e.target.value as typeof modalidad)}>
              <option value="">Elige envío o retiro</option>
              <option value="envio">Envío</option><option value="retiro">Retiro</option>
            </select>
          </label>
          <button className={BOTON} disabled={ocupado || !modalidad || modalidad === o.pedido.modalidad}>Guardar modalidad</button>
        </form>}
        <button className={PRINCIPAL} disabled={ocupado || (o.pedido.tipo === "fisico" && (!o.pedido.modalidad || modalidad !== o.pedido.modalidad))}
          onClick={() => void operar({ accion: "completar-pedido", id: o.id })}>
          {o.pedido.tipo === "digital" ? "Marcar como activado" : o.pedido.tipo === "servicio" ? "Marcar servicio como completado" :
            o.pedido.modalidad === "retiro" ? "Marcar como retirado" : "Marcar como entregado"}
        </button>
      </>}
    </div>}
    {o.resultado === "perdida" && <p className="text-sm">Perdida · {o.motivo}</p>}
    {abierto && <details className="border-t border-linea pt-3">
      <summary className="cursor-pointer text-sm">Cerrar como perdida</summary>
      <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={e => {
        e.preventDefault(); void operar({ accion: "perder", id: o.id, motivo: new FormData(e.currentTarget).get("motivo") });
      }}>
        <label className="grow text-sm">Motivo<input name="motivo" required maxLength={150} className={CAMPO} /></label>
        <button className={BOTON} disabled={ocupado}>Cerrar oportunidad</button>
      </form>
    </details>}
  </section>;
}

export function VistaVentas({ leads }: { leads: Record<string, Lead> }) {
  const [ventas, setVentas] = useState<Oportunidad[]>([]);
  const [articulos, setArticulos] = useState<ArticuloInventario[]>([]);
  const [seleccion, setSeleccion] = useState("");
  const [crear, setCrear] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");
  const [lista, setLista] = useState(false);
  const [vista, setVista] = useState<"embudo" | "pedidos" | "seguimiento">("embudo");
  const [seguimiento, setSeguimiento] = useState<{ filas: Seguimiento[]; contactos: ContactoSeguimiento[]; horas: number; ahora: number }>({
    filas: [], contactos: [], horas: 12, ahora: 0,
  });
  const [mostrarCompletados, setMostrarCompletados] = useState(false);

  const cargar = useCallback(async () => {
    const [v, s] = await Promise.all([fetch("/api/ventas", { cache: "no-store" }).then(datos), fetch("/api/seguimiento?contactos=1", { cache: "no-store" }).then(datos)]);
    setVentas(v);
    setSeguimiento(s);
    setLista(true);
  }, []);
  useEffect(() => {
    void cargar().catch(e => setError(e.message));
    void fetch("/api/articulos", { cache: "no-store" }).then(datos)
      .then(v => setArticulos(v.articulos)).catch(e => setError(e.message));
    const reloj = setInterval(() => { if (document.visibilityState === "visible") void cargar().catch(() => {}); }, 12000);
    return () => clearInterval(reloj);
  }, [cargar]);

  async function operar(v: object) {
    if (ocupado) return;
    setOcupado(true);
    setError("");
    try {
      const d = await datos(await fetch("/api/ventas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(v) }));
      if (d.id) { setSeleccion(d.id); setCrear(false); }
      await cargar();
      confirmar("Oportunidad actualizada");
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo actualizar la oportunidad."); }
    finally { setOcupado(false); }
  }
  const abierta = ventas.find(v => v.id === seleccion);
  const pedidos = ventas.filter(o => o.pedido && (mostrarCompletados || o.pedido.completadoEn === null));
  const enSeguimiento = new Set(seguimiento.filas.filter(f => f.estado || f.desde <= seguimiento.ahora).map(f => f.id));
  const porRevisar = new Set(seguimiento.filas.filter(f => f.enviable && f.desde <= seguimiento.ahora).map(f => f.leadId)).size;
  const clientes = Object.values(leads).filter(l => l.estado !== "spam" && l.origen !== "prueba").sort((a,b) => a.nombre.localeCompare(b.nombre, "es"));

  return <div className="space-y-4">
    <div className="flex flex-wrap justify-between gap-2">
      <div className="flex flex-wrap gap-2" aria-label="Vistas de ventas">
        <button type="button" aria-pressed={vista === "embudo"} className={vista === "embudo" ? PRINCIPAL : BOTON}
          onClick={() => { setVista("embudo"); setSeleccion(""); }}>Embudo</button>
        <button type="button" aria-pressed={vista === "pedidos"} className={vista === "pedidos" ? PRINCIPAL : BOTON}
          onClick={() => { setVista("pedidos"); setSeleccion(""); setCrear(false); }}>Pedidos</button>
        <button type="button" aria-pressed={vista === "seguimiento"} className={vista === "seguimiento" ? PRINCIPAL : BOTON}
          onClick={() => { setVista("seguimiento"); setSeleccion(""); setCrear(false); }}>Seguimiento{porRevisar ? " · " + porRevisar : ""}</button>
        {vista === "embudo" && <button type="button" className={BOTON} onClick={() => setCrear(!crear)}>{crear ? "Cancelar alta" : "Nueva oportunidad"}</button>}
      </div>
      <button type="button" className={BOTON} onClick={() => void cargar().catch(e => setError(e.message))}>Actualizar</button>
    </div>
    {crear && <form className="flex flex-wrap items-end gap-3 rounded-xl border border-linea bg-white p-4" onSubmit={e => {
      e.preventDefault(); const f = new FormData(e.currentTarget);
      void operar({ accion: "crear", leadId: f.get("cliente"), articuloId: f.get("articulo") || null });
    }}>
      <label className="grow text-sm">Cliente<select required name="cliente" className={CAMPO}>
        <option value="">Selecciona un cliente</option>
        {clientes.map(l => <option key={l.id} value={l.id}>{l.nombre} · +{l.telefono}</option>)}
      </select></label>
      <label className="grow text-sm">Artículo<select name="articulo" className={CAMPO}>
        <option value="">Por definir</option>
        {articulos.map(a => <option key={a.id} value={a.id}>{a.nombre} · {a.sku}</option>)}
      </select></label>
      <button className={BOTON} disabled={ocupado}>Crear oportunidad</button>
    </form>}
    {error && <p role="alert" className="text-sm text-error-texto">{error}</p>}
    {abierta && <DetalleVenta key={abierta.id} o={abierta} articulos={articulos} operar={operar} ocupado={ocupado} />}
    {!lista && !error && <p role="status" className="text-sm text-secundario">Cargando oportunidades…</p>}
    {lista && vista === "seguimiento" && <VistaSeguimiento {...seguimiento} recargar={cargar} />}
    {lista && vista === "pedidos" && <section aria-label="Pedidos" className="space-y-3">
      <label className="block text-sm"><input type="checkbox" checked={mostrarCompletados}
        onChange={e => setMostrarCompletados(e.target.checked)} /> Mostrar también pedidos completados</label>
      {pedidos.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {pedidos.map(o => <button type="button" key={o.id} aria-pressed={o.id === seleccion}
          className="block w-full rounded-lg border border-linea bg-white p-3 text-left text-sm hover:border-tinta aria-pressed:border-tinta"
          onClick={() => setSeleccion(seleccion === o.id ? "" : o.id)}>
          <span className="block font-semibold">{o.articulo}</span>
          <span className="block text-xs">{o.cliente}</span>
          <span className="mt-1 block text-xs text-secundario">{estadoPedido(o.pedido!)}</span>
        </button>)}
      </div> : <p className="text-sm text-secundario">No hay pedidos que mostrar.</p>}
    </section>}
    {lista && vista === "embudo" && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      {ETAPAS_VENTA.map(([id,nombre]) => {
        const grupo = ventas.filter(o => o.etapa === id && !enSeguimiento.has(o.id));
        return <section key={id} aria-label={nombre} className="min-w-0 space-y-2 rounded-xl border border-linea p-3">
          <h2 className="text-sm font-semibold">{nombre} <span className="text-xs font-normal text-secundario">{grupo.length}</span></h2>
          {!grupo.length && <p className="text-xs text-secundario">Sin oportunidades</p>}
          {grupo.map(o => <button key={o.id} type="button" aria-pressed={o.id === seleccion} onClick={() => setSeleccion(seleccion === o.id ? "" : o.id)}
            className="block w-full break-words rounded-lg border border-linea bg-white p-3 text-left text-sm hover:border-tinta aria-pressed:border-tinta">
            <span className="block font-semibold">{o.cliente}</span>
            <span className="block text-xs">{o.articulo ?? "Sin artículo vinculado"}</span>
            {o.importe !== null && <span className="block text-xs">{importeTienda(o.importe)}</span>}
            <span className="mt-1 block text-xs text-secundario">{o.resultado === "ganada" ? "Ganada · " + (o.pedido ? estadoPedido(o.pedido) : "Pago confirmado") :
              o.resultado === "perdida" ? "Perdida" : o.etapa === "pago" && o.comprobantes.length ? "Por verificar" :
              o.responsable === "equipo" ? "Te toca" : "Con tu asistente"}</span>
          </button>)}
        </section>;
      })}
    </div>}
  </div>;
}
