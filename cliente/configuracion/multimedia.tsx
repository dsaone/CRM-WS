"use client";

import { ImagePlus, Mic, RefreshCw, Volume2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MAX_PROMPT_IMAGEN, MAX_VOCABULARIO_AUDIO, MODELO_WHISPER_LOCAL, PROMPT_IMAGEN_PREDETERMINADO, type MotorAudio } from "@/lib/multimedia-ajustes";
import { confirmar } from "../confirmaciones";

type Canal = "imagen" | "audio";
type Estado = { activo: boolean; modelo: string; origen: "general" | "propia"; tieneClave: boolean; prompt?: string; vocabulario?: string; motor?: MotorAudio };
type EstadoVoz = { activo: boolean; modelo: string; voz: string };
type Config = { imagen: Estado; audio: Estado; voz: EstadoVoz; tieneGeneral: boolean; whisperLocalDisponible: boolean };
type Modelo = { id: string; nombre: string };
const CAMPO = "mt-1 w-full rounded-lg border border-linea px-3 py-2 text-sm font-normal";

function CanalEditor({ canal, estado, general, whisperLocalDisponible, alGuardar }: {
  canal: Canal; estado: Estado; general: boolean; whisperLocalDisponible?: boolean; alGuardar: (c: Config) => void;
}) {
  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [modelo, setModelo] = useState(estado.modelo);
  const [origen, setOrigen] = useState(estado.origen);
  const [activo, setActivo] = useState(estado.activo);
  const [motor, setMotor] = useState<MotorAudio>(estado.motor ?? "openrouter");
  const [prompt, setPrompt] = useState(estado.prompt ?? PROMPT_IMAGEN_PREDETERMINADO);
  const [vocabulario, setVocabulario] = useState(estado.vocabulario ?? "");
  const local = canal === "audio" && motor === "whisper-local";
  const Icono = canal === "imagen" ? ImagePlus : Mic;
  const titulo = canal === "imagen" ? "Análisis de imágenes" : "Transcripción de audio";

  const cargar = useCallback(async () => {
    setCargando(true);
    setMensaje("");
    try {
      const r = await fetch("/api/multimedia?modelos=" + canal, { cache: "no-store" });
      if (!r.ok) throw new Error();
      setModelos(await r.json());
    } catch {
      setMensaje("No se pudo cargar la lista de OpenRouter. Puedes escribir el identificador del modelo.");
    } finally { setCargando(false); }
  }, [canal]);

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (guardando) return;
    const form = evento.currentTarget;
    const clave = String(new FormData(form).get("clave") ?? "").trim();
    setGuardando(true);
    setMensaje("");
    try {
      const r = await fetch("/api/multimedia", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canal, activo, modelo, origen, ...(clave ? { clave } : {}),
          ...(canal === "imagen" ? { prompt } : { motor, vocabulario }),
        }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "No se guardaron los ajustes.");
      const input = form.elements.namedItem("clave") as HTMLInputElement | null;
      if (input) input.value = "";
      if (canal === "imagen") setPrompt(d.imagen.prompt);
      else setVocabulario(d.audio.vocabulario);
      alGuardar(d);
      confirmar(titulo + " guardado");
    } catch (e) { setMensaje(e instanceof Error ? e.message : "No se guardaron los ajustes."); }
    finally { setGuardando(false); }
  }

  return (
    <form onSubmit={guardar} className="space-y-3 rounded-xl border border-linea bg-white p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Icono className="size-4" aria-hidden />{titulo}</h3>
      <label className="block text-sm"><input type="checkbox" checked={activo} onChange={e => setActivo(e.target.checked)} /> {canal === "imagen" ? "Activar análisis con OpenRouter" : "Activar transcripción"}</label>
      {canal === "audio" && <label className="block text-sm font-medium">Motor de transcripción
        <select className={CAMPO} value={motor} onChange={e => setMotor(e.target.value as MotorAudio)}>
          <option value="openrouter">OpenRouter</option>
          <option value="whisper-local" disabled={!whisperLocalDisponible && !local}>Whisper local{whisperLocalDisponible ? "" : " · sin configurar"}</option>
        </select>
      </label>}
      {local ? <p className="text-sm text-secundario">Modelo Whisper {MODELO_WHISPER_LOCAL}. La nota se procesa en la VPS.</p> : <>
      <label className="block text-sm font-medium">Clave API
        <select className={CAMPO} value={origen} onChange={e => setOrigen(e.target.value as Estado["origen"])}>
          <option value="general">{general ? "Usar la clave general de OpenRouter" : "Clave general de OpenRouter sin configurar"}</option>
          <option value="propia">Usar una clave distinta para esta función</option>
        </select>
      </label>
      {origen === "propia" && <label className="block text-sm font-medium">Clave de OpenRouter
        <input type="password" name="clave" autoComplete="new-password" className={CAMPO} placeholder={estado.tieneClave ? "Guardada · escribe solo para reemplazar" : "Pega una clave"} />
      </label>}
      <label className="block text-sm font-medium">Modelo compatible
        <input list={"modelos-" + canal} className={CAMPO} value={modelo} onChange={e => setModelo(e.target.value)} placeholder="Identificador de OpenRouter" />
        <datalist id={"modelos-" + canal}>{modelos.map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}</datalist>
      </label>
      </>}
      {canal === "imagen" ? (
        <div>
          <label className="block text-sm font-medium">Prompt de análisis
            <textarea className={CAMPO} rows={5} value={prompt} maxLength={MAX_PROMPT_IMAGEN} onChange={e => setPrompt(e.target.value)} />
          </label>
          <button type="button" onClick={() => setPrompt(PROMPT_IMAGEN_PREDETERMINADO)}
            className="text-xs font-medium underline">Restaurar texto original</button>
        </div>
      ) : (
        <label className="block text-sm font-medium">Vocabulario de transcripción
          <textarea className={CAMPO} rows={3} value={vocabulario} maxLength={MAX_VOCABULARIO_AUDIO} onChange={e => setVocabulario(e.target.value)}
            placeholder="MEDANA Solutions, Ryzen, NVMe, pesos dominicanos" />
          <span className="block text-xs font-normal text-secundario">{local
            ? "Añade nombres y términos que suelen aparecer en las notas."
            : "OpenRouter aplica esta pista cuando la transcripción se ejecuta con Groq."}</span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {!local && <button type="button" onClick={() => void cargar()} disabled={cargando}
          className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-linea px-3 text-xs font-medium disabled:opacity-50">
          <RefreshCw className="size-3.5" aria-hidden />{cargando ? "Cargando…" : modelos.length ? "Actualizar modelos" : "Cargar modelos"}
        </button>}
        <button disabled={guardando} className="min-h-9 rounded-lg bg-tinta px-3 text-xs font-medium text-white disabled:opacity-50">
          {guardando ? "Guardando…" : "Guardar"}
        </button>
      </div>
      {mensaje && <p role="status" className="text-xs text-error-texto">{mensaje}</p>}
    </form>
  );
}

function EditorVoz({ estado, general, alGuardar }: { estado: EstadoVoz; general: boolean; alGuardar: (c: Config) => void }) {
  const [ajuste, setAjuste] = useState(estado);
  const [modelos, setModelos] = useState<(Modelo & { voces: string[] })[]>([]);
  const [cargando, setCargando] = useState(false);
  const [ocupado, setOcupado] = useState<"muestra" | "guardar" | null>(null);
  const [mensaje, setMensaje] = useState("");
  const [muestra, setMuestra] = useState("");
  const voces = modelos.find(m => m.id === ajuste.modelo)?.voces ?? [];

  const cargar = useCallback(async () => {
    setCargando(true);
    setMensaje("");
    try {
      const r = await fetch("/api/multimedia/voz", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setModelos(d);
    } catch (e) {
      setMensaje(e instanceof Error ? e.message : "No se pudo cargar el catálogo de voz.");
    } finally { setCargando(false); }
  }, []);
  useEffect(() => { if (general) void cargar(); }, [cargar, general]);
  useEffect(() => () => { if (muestra) URL.revokeObjectURL(muestra); }, [muestra]);

  async function enviar(accion: "muestra" | "guardar") {
    if (ocupado) return;
    setOcupado(accion);
    setMensaje("");
    if (accion === "muestra") setMuestra("");
    try {
      const r = await fetch("/api/multimedia/voz", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...ajuste, accion }),
      });
      if (!r.ok) throw new Error((await r.json()).error || "No se pudo completar la operación.");
      if (accion === "muestra") setMuestra(URL.createObjectURL(await r.blob()));
      else {
        const d = await r.json();
        setAjuste(d.voz);
        alGuardar(d);
        confirmar("Respuestas por voz guardadas");
      }
    } catch (e) {
      setMensaje(e instanceof Error ? e.message : "No se pudo completar la operación.");
    } finally { setOcupado(null); }
  }

  const seleccionValida = general && voces.includes(ajuste.voz);
  return <form onSubmit={e => { e.preventDefault(); void enviar("guardar"); }} className="space-y-3 rounded-xl border border-linea bg-white p-4 sm:col-span-2">
    <h3 className="flex items-center gap-2 text-sm font-semibold"><Volume2 className="size-4" aria-hidden />Respuestas por nota de voz</h3>
    <label className="block text-sm"><input type="checkbox" disabled={!!ocupado} checked={ajuste.activo}
      onChange={e => setAjuste({ ...ajuste, activo: e.target.checked })} /> Responder por voz cuando el cliente envíe audio</label>
    <p className="text-xs text-secundario">{general
      ? "Usa la clave general de OpenRouter. Los datos de pago se envían por escrito."
      : "Configura la clave general de OpenRouter para usar esta función."}</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm font-medium">Modelo de voz
        <select className={CAMPO} value={ajuste.modelo} disabled={cargando || !!ocupado} onChange={e => {
          setAjuste({ ...ajuste, modelo: e.target.value, voz: "" });
          setMuestra("");
        }}>
          <option value="">{cargando ? "Cargando modelos…" : "Selecciona un modelo"}</option>
          {ajuste.modelo && !modelos.some(m => m.id === ajuste.modelo) && <option value={ajuste.modelo}>{ajuste.modelo}</option>}
          {modelos.map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium">Voz
        <input className={CAMPO} list="voces-openrouter" value={ajuste.voz} disabled={!voces.length || !!ocupado}
          placeholder="Busca por nombre o código" onChange={e => {
            setAjuste({ ...ajuste, voz: e.target.value });
            setMuestra("");
          }} />
        <datalist id="voces-openrouter">{voces.map(voz => <option key={voz} value={voz} />)}</datalist>
      </label>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={() => void cargar()} disabled={!general || cargando || !!ocupado}
        className="min-h-9 rounded-lg border border-linea px-3 text-xs font-medium disabled:opacity-50">Actualizar modelos</button>
      <button type="button" onClick={() => void enviar("muestra")} disabled={!seleccionValida || !!ocupado}
        className="min-h-9 rounded-lg border border-linea px-3 text-xs font-medium disabled:opacity-50">
        {ocupado === "muestra" ? "Generando…" : "Escuchar muestra"}
      </button>
      <button disabled={!!ocupado || (ajuste.activo && !seleccionValida)}
        className="min-h-9 rounded-lg bg-tinta px-3 text-xs font-medium text-white disabled:opacity-50">
        {ocupado === "guardar" ? "Guardando…" : "Guardar"}
      </button>
    </div>
    <p className="text-xs text-secundario">La muestra usa saldo de OpenRouter y se reproduce aquí.</p>
    {muestra && <audio controls className="w-full max-w-sm" src={muestra} aria-label="Muestra de voz" />}
    {mensaje && <p role="status" className="text-xs text-error-texto">{mensaje}</p>}
  </form>;
}

export function AjustesMultimedia() {
  const [config, setConfig] = useState<Config | null>(null);
  const [fallo, setFallo] = useState(false);
  const cargar = useCallback(async () => {
    setFallo(false);
    try {
      const r = await fetch("/api/multimedia", { cache: "no-store" });
      if (!r.ok) throw new Error();
      setConfig(await r.json());
    } catch { setFallo(true); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  return <section aria-labelledby="ajustes-multimedia-titulo" className="rounded-xl border border-linea bg-white/60 p-4">
    <h2 id="ajustes-multimedia-titulo" className="mb-3 text-[15px] font-medium">Multimedia de WhatsApp</h2>
    {config ? <div className="grid gap-3 sm:grid-cols-2">
      <CanalEditor canal="imagen" estado={config.imagen} general={config.tieneGeneral} alGuardar={setConfig} />
      <CanalEditor canal="audio" estado={config.audio} general={config.tieneGeneral} whisperLocalDisponible={config.whisperLocalDisponible} alGuardar={setConfig} />
      <EditorVoz estado={config.voz} general={config.tieneGeneral} alGuardar={setConfig} />
    </div> : fallo ? <button type="button" onClick={() => void cargar()} className="text-sm underline">Volver a cargar los ajustes multimedia</button>
      : <p className="text-sm text-secundario">Cargando ajustes…</p>}
  </section>;
}
