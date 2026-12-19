"use client";

import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { etiquetasBinance, MAX_CUENTAS, MAX_IMAGEN_PAGO, monedasBanco, type AjustesPagos, type CuentaBancaria } from "@/lib/pagos";
import { Bloque, BOTON, BOTON_PRINCIPAL, ENTRADA, SELECT } from "./controles";

const RUTA = "/api/pagos";
const PANEL_INTERNO = "grid gap-3 rounded-xl border border-linea bg-white px-4 py-4";
const COLUMNAS = "grid gap-3 sm:grid-cols-2";
type Vista = { pagos: AjustesPagos; revision: number };

function Campo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium">{titulo}{children}</label>;
}

function ImagenDePago({ imagen, cambiar }: { imagen?: string; cambiar: (imagen?: string) => void }) {
  const [error, setError] = useState("");
  const cargar = async (e: ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    setError("");
    try {
      if (!["image/jpeg", "image/png", "image/webp"].includes(archivo.type) || archivo.size > 8_000_000) {
        throw new Error("Elige un JPG, PNG o WebP de hasta 8 MB.");
      }
      const mapa = await createImageBitmap(archivo);
      try {
        if (mapa.width !== mapa.height) throw new Error("La imagen debe ser cuadrada (1:1).");
        const lienzo = document.createElement("canvas");
        lienzo.width = lienzo.height = Math.min(640, mapa.width);
        const contexto = lienzo.getContext("2d");
        if (!contexto) throw new Error("No se pudo preparar la imagen.");
        contexto.fillStyle = "#fff";
        contexto.fillRect(0, 0, lienzo.width, lienzo.height);
        contexto.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
        const alta = lienzo.toDataURL("image/jpeg", 0.88);
        const resultado = alta.length <= MAX_IMAGEN_PAGO ? alta : lienzo.toDataURL("image/jpeg", 0.68);
        if (resultado.length > MAX_IMAGEN_PAGO) throw new Error("La imagen es demasiado pesada. Prueba con una de menor resolución.");
        cambiar(resultado);
      } finally {
        mapa.close();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo leer la imagen.");
    }
  };
  return <div className="grid content-start gap-2 border-t border-linea pt-3">
    {imagen && <img src={imagen} alt="Vista previa de la imagen de pago" className="aspect-square w-24 rounded-lg border border-linea object-contain" />}
    <Campo titulo="Imagen cuadrada para WhatsApp">
      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => void cargar(e)} className="w-full text-sm" />
    </Campo>
    {imagen && <button type="button" className={`${BOTON} justify-self-start`} onClick={() => cambiar(undefined)}>Quitar imagen</button>}
    {error && <p role="alert" className="text-sm text-error-texto">{error}</p>}
  </div>;
}

export function AjustesDePago() {
  const [vista, setVista] = useState<Vista | null>(null);
  const [estado, setEstado] = useState<"cargando" | "listo" | "guardando" | "guardado">("cargando");
  const [error, setError] = useState("");
  const [conflicto, setConflicto] = useState(false);

  const cargar = useCallback(async (signal?: AbortSignal) => {
    setEstado("cargando");
    setError("");
    try {
      const r = await fetch(RUTA, { cache: "no-store", signal });
      if (!r.ok) throw new Error();
      setVista(await r.json());
      setConflicto(false);
    } catch {
      if (!signal?.aborted) setError("No se pudieron cargar los medios de pago.");
    } finally {
      if (!signal?.aborted) setEstado("listo");
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void cargar(ctrl.signal);
    return () => ctrl.abort();
  }, [cargar]);

  const editar = (cambiar: (actual: AjustesPagos) => AjustesPagos) => {
    setVista(v => v && { ...v, pagos: cambiar(v.pagos) });
    setEstado("listo");
    setError("");
  };
  const editarCuenta = (id: string, cambio: Partial<CuentaBancaria>) => editar(pagos => {
    const cuentas = pagos.cuentas.map(c => c.id !== id ? c : { ...c, ...cambio });
    const actual = cuentas.find(c => c.id === id)!;
    if (!actual.activa || cambio.moneda !== undefined) actual.preferida = false;
    if (actual.preferida) {
      return { ...pagos, cuentas: cuentas.map(c => c.id !== id && c.moneda === actual.moneda ? { ...c, preferida: false } : c) };
    }
    return { ...pagos, cuentas };
  });
  const agregar = () => {
    const id = crypto.randomUUID();
    editar(pagos => pagos.cuentas.length >= MAX_CUENTAS ? pagos : {
      ...pagos, cuentas: [...pagos.cuentas, { id, banco: "", numero: "", titular: "", tipo: "ahorro", moneda: "DOP", activa: false, preferida: false }],
    });
  };
  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (!vista || estado === "guardando" || conflicto) return;
    setEstado("guardando");
    setError("");
    try {
      const r = await fetch(RUTA, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(vista) });
      const datos = await r.json();
      if (!r.ok) {
        setConflicto(r.status === 409);
        throw new Error(datos.error || "No se pudieron guardar los medios de pago.");
      }
      setVista(datos);
      setEstado("guardado");
    } catch (e) {
      setEstado("listo");
      setError(e instanceof Error ? e.message : "No se pudieron guardar los medios de pago.");
    }
  };

  const pagos = vista?.pagos;
  return (
    <Bloque id="medios-de-pago" titulo="Medios de pago" subtitulo="El asistente comparte por WhatsApp los datos de los métodos activos.">
      {!pagos ? <div className="grid justify-items-start gap-2 py-4">
        <p role={error ? "alert" : "status"} className="text-sm text-secundario">{error || "Cargando medios de pago…"}</p>
        {error && <button type="button" className={BOTON} onClick={() => void cargar()}>Reintentar</button>}
      </div> : <form className="grid gap-5 pb-5 pt-2" onSubmit={guardar}>
        <fieldset disabled={estado === "guardando" || estado === "cargando" || conflicto} className="grid min-w-0 gap-5">
          <section className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-medium">Cuentas bancarias</h3>
                <p className="text-sm text-secundario">{pagos.cuentas.length} de {MAX_CUENTAS} cuentas</p>
              </div>
              <button type="button" className={BOTON} disabled={pagos.cuentas.length >= MAX_CUENTAS} onClick={agregar}>
                <Plus size={16} aria-hidden /> Añadir cuenta
              </button>
            </div>
            {pagos.cuentas.map((c, i) => <div key={c.id} className={PANEL_INTERNO}>
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-medium">{c.banco || `Cuenta ${i + 1}`}</h4>
                <button type="button" className={BOTON} aria-label={`Quitar cuenta ${i + 1}`}
                  onClick={() => editar(p => ({ ...p, cuentas: p.cuentas.filter(a => a.id !== c.id) }))}>
                  <Trash2 size={15} aria-hidden /> Quitar
                </button>
              </div>
              <div className={COLUMNAS}>
                <Campo titulo="Banco"><input className={ENTRADA} required maxLength={100} value={c.banco} onChange={e => editarCuenta(c.id, { banco: e.target.value })} /></Campo>
                <Campo titulo="Número de cuenta"><input className={ENTRADA} required inputMode="numeric" maxLength={40} value={c.numero} onChange={e => editarCuenta(c.id, { numero: e.target.value })} /></Campo>
                <Campo titulo="Titular"><input className={ENTRADA} required maxLength={100} value={c.titular} onChange={e => editarCuenta(c.id, { titular: e.target.value })} /></Campo>
                <Campo titulo="Tipo de cuenta"><select className={SELECT} value={c.tipo} onChange={e => editarCuenta(c.id, { tipo: e.target.value as CuentaBancaria["tipo"] })}>
                  <option value="ahorro">Ahorros</option><option value="corriente">Corriente</option>
                </select></Campo>
                <Campo titulo="Moneda"><select className={SELECT} value={c.moneda} onChange={e => editarCuenta(c.id, { moneda: e.target.value as CuentaBancaria["moneda"] })}>
                  {monedasBanco.map(m => <option key={m} value={m}>{m}</option>)}
                </select></Campo>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" checked={c.activa} onChange={e => editarCuenta(c.id, { activa: e.target.checked })} /> Compartir por WhatsApp</label>
                <label className="flex items-center gap-2"><input type="checkbox" disabled={!c.activa} checked={c.preferida} onChange={e => editarCuenta(c.id, { preferida: e.target.checked })} /> Preferida en {c.moneda}</label>
              </div>
              <ImagenDePago imagen={c.imagen} cambiar={imagen => editarCuenta(c.id, { imagen })} />
            </div>)}
          </section>
          <div className={COLUMNAS}>
            <section className={PANEL_INTERNO}>
              <h3 className="font-medium">PayPal</h3>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pagos.paypal.activa}
                onChange={e => editar(p => ({ ...p, paypal: { ...p.paypal, activa: e.target.checked } }))} /> Compartir por WhatsApp</label>
              <Campo titulo="Correo de PayPal"><input className={ENTRADA} type="email" autoComplete="off" value={pagos.paypal.correo} maxLength={200}
                onChange={e => editar(p => ({ ...p, paypal: { ...p.paypal, correo: e.target.value } }))} /></Campo>
              <Campo titulo="Enlace PayPal.Me"><input className={ENTRADA} type="url" placeholder="https://paypal.me/usuario" value={pagos.paypal.enlace} maxLength={250}
                onChange={e => editar(p => ({ ...p, paypal: { ...p.paypal, enlace: e.target.value } }))} /></Campo>
              <ImagenDePago imagen={pagos.paypal.imagen} cambiar={imagen => editar(p => ({ ...p, paypal: { ...p.paypal, imagen } }))} />
            </section>
            <section className={PANEL_INTERNO}>
              <h3 className="font-medium">Binance Pay</h3>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={pagos.binance.activa}
                onChange={e => editar(p => ({ ...p, binance: { ...p.binance, activa: e.target.checked } }))} /> Compartir por WhatsApp</label>
              <Campo titulo="Dato para recibir pagos"><select className={SELECT} value={pagos.binance.tipo} onChange={e =>
                editar(p => ({ ...p, binance: { ...p.binance, tipo: e.target.value as AjustesPagos["binance"]["tipo"], identificador: "" } }))}>
                {Object.entries(etiquetasBinance).map(([id, etiqueta]) => <option key={id} value={id}>{etiqueta}</option>)}
              </select></Campo>
              <Campo titulo={etiquetasBinance[pagos.binance.tipo]}><input className={ENTRADA} value={pagos.binance.identificador} maxLength={200}
                type={pagos.binance.tipo === "correo" ? "email" : pagos.binance.tipo === "telefono" ? "tel" : "text"}
                placeholder={pagos.binance.tipo === "telefono" ? "+18095550100" : undefined}
                onChange={e => editar(p => ({ ...p, binance: { ...p.binance, identificador: e.target.value } }))} /></Campo>
              <ImagenDePago imagen={pagos.binance.imagen} cambiar={imagen => editar(p => ({ ...p, binance: { ...p.binance, imagen } }))} />
            </section>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={BOTON_PRINCIPAL}>{estado === "guardando" ? "Guardando…" : "Guardar medios de pago"}</button>
            {estado === "guardado" && <span role="status" className="text-sm text-secundario">Guardados</span>}
          </div>
        </fieldset>
        {error && <p role="alert" className="text-sm text-error-texto">{error}</p>}
        {conflicto && <button type="button" className={`${BOTON} justify-self-start`} onClick={() => void cargar()}>Recargar datos guardados</button>}
      </form>}
    </Bloque>
  );
}
