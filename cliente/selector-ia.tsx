"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Database, ExternalLink, RefreshCw } from "lucide-react";
import { proveedores, nombres, etiquetas, type EstadoIA, type Proveedor, type Esfuerzo, type OpcionIA } from "@/lib/proveedores";
import { BOTON, BOTON_PRINCIPAL, FOCO } from "./configuracion/controles";

const campo = "mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-linea bg-white px-3 text-[15px] font-normal text-tinta " + FOCO;
const ayuda = "text-[13px] leading-5 text-secundario";
const enlaces = { anthropic: "https://platform.claude.com/settings/keys", openai: "https://platform.openai.com/api-keys", openrouter: "https://openrouter.ai/settings/keys" };
async function api<T>(body?: object, signal?: AbortSignal): Promise<T> {
  const r = await fetch("/api/asistente/proveedor", { cache: "no-store",signal, ...(body ? { method: "POST", headers: {"Content-Type":"application/json"}, body:JSON.stringify(body) } : {}) });
  const datos = await r.json();
  if (!r.ok) throw new Error(datos.error || "Vuelve a entrar en el panel.");
  return datos;
}
function mensaje(e: unknown) { return e instanceof Error && !(e instanceof TypeError) ? e.message : "No se pudo conectar. Inténtalo otra vez."; }
function base64(b: Uint8Array) { return btoa(String.fromCharCode(...b)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,""); }

export function SelectorIA({alActivar}: {alActivar?: () => void}) {
  const [estado, guardar] = useState<EstadoIA>();
  const [p, elegir] = useState<Proveedor>("anthropic");
  const [clave, escribir] = useState("");
  const [lista, listar] = useState<OpcionIA[]>([]);
  const [modelo, seleccionar] = useState("");
  const [esfuerzo, ajustar] = useState<Esfuerzo>("auto");
  const [busca, buscar] = useState("");
  const [error, avisar] = useState("");
  const [ok, indicar] = useState("");
  const [cargando, cargar] = useState(false);
  const [ocupado, ocupar] = useState(false);
  const [revision, actualizar] = useState(0);
  const [auth, autorizar] = useState<{url:string; verificador:string}>();
  const [codigo, pegar] = useState("");
  const [pine, editar] = useState({host:"",espacio:"",campo:"chunk_text",clave:""});
  useEffect(() => {
    const ctrl = new AbortController();
    api<EstadoIA>(undefined,ctrl.signal).then(e => {
      guardar(e); elegir(e.activo);
      if (e.pinecone) editar({...e.pinecone,clave:""});
    }).catch(e => { if (!ctrl.signal.aborted) avisar(mensaje(e)); });
    return () => ctrl.abort();
  }, []);
  useEffect(() => {
    listar([]); seleccionar(""); buscar(""); ajustar("auto"); cargar(false);
    if (!estado || (p !== "openrouter" && !clave && !estado.guardadas[p])) return;
    if (clave && clave.trim().length < 8) return;
    const ctrl = new AbortController();
    cargar(true);
    const timer = setTimeout(() => {
      api<{lista:OpcionIA[]}>({accion:"listar", proveedor:p, clave}, ctrl.signal).then(({lista}) => {
        if (ctrl.signal.aborted) return;
        listar(lista);
        const anterior = lista.find(m => m.id === estado.modelos[p]);
        if (anterior) {
          seleccionar(anterior.id);
          if (anterior.esfuerzos.includes(estado.esfuerzos[p])) ajustar(estado.esfuerzos[p]);
        }
        if (!lista.length) avisar("La cuenta no tiene modelos compatibles con herramientas.");
      }).catch(e => { if (!ctrl.signal.aborted) avisar(mensaje(e)); }).finally(() => { if (!ctrl.signal.aborted) cargar(false); });
    }, clave ? 700 : 0);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [estado,p,clave,revision]);

  function limpiar() { avisar(""); indicar(""); }
  async function conectar() {
    limpiar();
    const verificador = base64(crypto.getRandomValues(new Uint8Array(32)));
    const reto = base64(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verificador))));
    escribir(""); pegar("");
    autorizar({verificador,url:"https://openrouter.ai/auth?code_challenge_method=S256&key_label=CRM-WS&code_challenge="+reto});
  }
  async function guardarCambios(accion: "activar"|"pinecone"|"quitar") {
    limpiar(); ocupar(true);
    try {
      const resultado = await api<EstadoIA>(accion === "activar" ? {accion, proveedor:p, modelo, esfuerzo, clave, codigo, verificador:auth?.verificador} : {accion,...pine});
      guardar(resultado);
      if (accion === "activar") {
        escribir(""); pegar(""); autorizar(undefined); indicar("Proveedor activado para WhatsApp y el chat de prueba."); alActivar?.();
      } else {
        editar({host:"",espacio:"",campo:"chunk_text", ...resultado.pinecone,clave:""});
        indicar(accion === "quitar" ? "Pinecone desconectado." : "Pinecone conectado. La consulta de prueba devolvió texto.");
      }
    } catch (e) { avisar(mensaje(e)); } finally { ocupar(false); }
  }
  if (!estado) return <p role="status" className={ayuda}>{error || "Cargando proveedores…"}</p>;
  const actual = lista.find(m => m.id === modelo);
  const visibles = lista.filter(m => (m.nombre+" "+m.id).toLowerCase().includes(busca.trim().toLowerCase()));
  const niveles = actual?.esfuerzos ?? [];
  return <fieldset disabled={ocupado} className="mb-5 grid min-w-0 gap-4 rounded-2xl border border-linea bg-lienzo p-4 text-[14px] text-tinta sm:p-5">
    <div className="grid gap-1">
      <h3 className="text-[17px] font-semibold">Proveedor de inteligencia artificial</h3>
      {estado.guardadas[estado.activo] ? <div className="flex items-center gap-2 text-[13px] break-all"><CheckCircle2 size={16} className="shrink-0 text-emerald-700"/>En uso · {nombres[estado.activo]} · {estado.modelos[estado.activo]} · {etiquetas[estado.esfuerzos[estado.activo]]}</div> : <p className={ayuda}>Elige quién responderá a tus clientes.</p>}
    </div>
    <div role="group" aria-label="Proveedor" className="grid grid-cols-3 gap-1 rounded-xl border border-linea bg-white p-1">
      {proveedores.map(x => <button type="button" key={x} aria-pressed={x===p} className={"min-h-10 cursor-pointer rounded-lg text-[13px] font-medium "+FOCO+(x===p?" bg-tinta text-white":" hover:bg-lienzo")} onClick={() => {if (x===p) return; elegir(x); limpiar(); escribir(""); autorizar(undefined); pegar("");}}>{nombres[x]}</button>)}
    </div>
    {p==="openrouter" && <div className="grid gap-2">
      {!auth ? <button type="button" className={BOTON} onClick={conectar}>Conectar con mi cuenta de OpenRouter</button> :
        <><a className={BOTON} href={auth.url} target="_blank" rel="noopener noreferrer">Autorizar en OpenRouter <ExternalLink size={14}/></a>
          <label>Pega el código de autorización<input type="password" autoComplete="off" className={campo} value={codigo} onChange={e=>pegar(e.target.value)}/></label>
          <button type="button" className="cursor-pointer text-left text-sm underline" onClick={()=>{autorizar(undefined);pegar("");}}>Usar una clave API</button></>}
    </div>}
    {!auth && <div><div className="flex flex-wrap items-center justify-between gap-2"><span>Clave API de {nombres[p]}</span><a className="text-[13px] underline" target="_blank" rel="noopener noreferrer" href={enlaces[p]}>Obtener clave ↗</a></div>
      <input aria-label={"Clave API de "+nombres[p]} type="password" autoComplete="new-password" spellCheck={false} className={campo} value={clave} placeholder={estado.guardadas[p] ? "Guardada · deja vacío para conservarla" : "Pega tu clave para consultar los modelos"} onChange={e=>{limpiar();escribir(e.target.value.trim());}}/>
    </div>}
    <div className="grid min-w-0 gap-2">
      <div className="flex items-center justify-between"><span>Modelo {lista.length ? "· "+lista.length : ""}</span>
        <button type="button" disabled={cargando} className="inline-flex cursor-pointer items-center gap-1.5 text-[13px]" onClick={()=>{limpiar();actualizar(v=>v+1);}}><RefreshCw size={14} className={cargando?"animate-spin":""}/>{cargando?"Consultando…":"Actualizar"}</button></div>
      {lista.length>10 && <input type="search" aria-label="Buscar modelo" className={campo} value={busca} placeholder="Buscar por nombre o identificador" onChange={e=>{buscar(e.target.value);seleccionar("");ajustar("auto");limpiar();}}/>}
      <select className={campo} aria-label="Modelo" disabled={!lista.length} value={modelo} onChange={e=>{seleccionar(e.target.value);ajustar("auto");limpiar();}}>
        <option value="">{cargando?"Consultando modelos…":lista.length&&!visibles.length?"Sin resultados":"Elige un modelo"}</option>
        {visibles.map(m=><option key={m.id} value={m.id}>{m.nombre}{m.nombre!==m.id?" · "+m.id:""}</option>)}
      </select>
    </div>
    <label>Esfuerzo de razonamiento
      <select className={campo} value={esfuerzo} disabled={!niveles.length} onChange={e=>{ajustar(e.target.value as Esfuerzo);limpiar();}}>
        <option value="auto">Predeterminado del modelo</option>
        {niveles.map(n=><option key={n} value={n}>{etiquetas[n]}</option>)}
      </select>
      {actual && <span className={ayuda}>{!niveles.length?"El catálogo no indica niveles ajustables.":p==="openrouter"?"OpenRouter adapta el esfuerzo según el modelo y la ruta.":"Un esfuerzo mayor puede aumentar el tiempo de respuesta y el consumo."}</span>}
    </label>
    <p className={ayuda}>La prueba usa una petición breve que puede tener coste. Al activar, el proveedor recibirá las conversaciones e instrucciones del asistente.</p>
    <button type="button" className={BOTON_PRINCIPAL} disabled={!actual || cargando || (auth ? !codigo.trim() : !clave && !estado.guardadas[p])} onClick={()=>guardarCambios("activar")}>Probar y activar {nombres[p]}</button>
    <details className="min-w-0 border-t border-linea pt-3">
      <summary className="cursor-pointer font-medium"><Database size={15} className="mr-1 inline"/> Pinecone · {estado.pinecone?"Conectado":"Base de conocimiento opcional"}</summary>
      <div className="mt-3 grid gap-3">
        <p className={ayuda}>Requiere un índice con búsqueda por texto integrada. Al conectarlo, el último mensaje del cliente se envía a Pinecone y el asistente consulta hasta tres fragmentos. Si la búsqueda falla, continúa sin ellos.</p>
        {(["host","espacio","campo","clave"] as const).map(k=><label key={k}>{{host:"Host del índice",espacio:"Espacio de nombres",campo:"Campo de texto",clave:"Clave API de Pinecone"}[k]}
          <input className={campo} type={k==="clave"?"password":"text"} autoComplete="off" value={pine[k]} onChange={e=>{editar({...pine,[k]:e.target.value});limpiar();}} placeholder={{host:"indice-abc.svc.region.pinecone.io",espacio:"Por defecto",campo:"chunk_text",clave:estado.pinecone?"Guardada":"Pega tu clave"}[k]}/></label>)}
        <div className="flex flex-wrap gap-2"><button className={BOTON} type="button" onClick={()=>guardarCambios("pinecone")}>Probar y conectar Pinecone</button>
        {estado.pinecone && <button className={BOTON} type="button" onClick={()=>guardarCambios("quitar")}>Desconectar</button>}</div>
      </div>
    </details>
    <div aria-live="polite" className={error?"text-red-700":"text-emerald-800"}>{ocupado?"Comprobando la conexión…":error||ok}</div>
  </fieldset>;
}
