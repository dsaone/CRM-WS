"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, Square, Trash2 } from "lucide-react";
import { useEstado } from "./sistema";
import type { Actividad } from "@/lib/actividad-waha";

// Nunca envía el borrador. Cada vista tiene un identificador para cerrar solo su propio turno.
export function useActividad(leadId: string, ejemplo: boolean, ultimo: string) {
  const habilitada = useEstado()?.modoWhatsApp === "prueba" && !ejemplo;
  const turno = useRef("");
  const ultima = useRef(0);
  const pausa = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cola = useRef(Promise.resolve());
  const indicar = useCallback((estado: Actividad) => {
    if (!habilitada) return;
    if (!turno.current) turno.current = crypto.randomUUID();
    clearTimeout(pausa.current);
    if (estado === "typing") {
      pausa.current = setTimeout(() => indicar("paused"), 3500);
      if (Date.now() - ultima.current < 2500) return;
      ultima.current = Date.now();
    } else ultima.current = 0;
    const body = JSON.stringify({leadId, turno: turno.current, actividad:estado});
    cola.current = cola.current.then(async () => {
      await fetch("/api/responder", {method:"POST",headers:{"Content-Type":"application/json"},body,keepalive:true,signal:AbortSignal.timeout(4000)});
    }).catch(()=>undefined);
  }, [habilitada,leadId]);

  useEffect(() => {
    if (!habilitada) return;
    const parar = () => indicar("paused");
    const visible = () => indicar(document.hidden ? "paused" : "abrir");
    visible();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pagehide", parar);
    return () => {
      document.removeEventListener("visibilitychange",visible);
      window.removeEventListener("pagehide",parar);
      parar();
    };
  },[habilitada,indicar]);
  const visto = useRef(ultimo);
  useEffect(() => {
    if (ultimo && ultimo !== visto.current && !document.hidden) indicar("abrir");
    visto.current = ultimo;
  },[ultimo,indicar]);
  return { habilitada, indicar };
}

export function NotaVoz({leadId, indicar, refrescar, bloquear, error}: {
  leadId:string; indicar:(a:Actividad)=>void; refrescar:()=>Promise<void>;
  bloquear:(activo:boolean)=>void; error:(e:string|null)=>void;
}) {
  const [grabando, grabar] = useState(false);
  const [segundos, contar] = useState(0);
  const [enviando, enviar] = useState(false);
  const [nota, guardar] = useState<{blob:Blob;url:string}>();
  const grabador = useRef<MediaRecorder | null>(null);
  const vivo = useRef(true);
  const pendiente = useRef(false);

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
      grabador.current?.stream.getTracks().forEach(t => t.stop());
    };
  }, []);
  useEffect(() => () => { if (nota) URL.revokeObjectURL(nota.url); },[nota]);
  useEffect(() => {
    if (!grabando) return;
    const detener = () => {
      if (grabador.current?.state === "recording") grabador.current.stop();
    };
    const oculta = () => { if (document.hidden) detener(); };
    const reloj = setInterval(() => contar(n => n+1), 1000);
    const pulso = setInterval(() => indicar("recording"), 5500);
    const limite = setTimeout(detener, 60000);
    document.addEventListener("visibilitychange",oculta);
    return () => {
      clearInterval(reloj); clearInterval(pulso); clearTimeout(limite);
      document.removeEventListener("visibilitychange", oculta);
    };
  },[grabando,indicar]);

  async function iniciar() {
    if (pendiente.current || grabando) return;
    error(null);
    pendiente.current = true;
    bloquear(true);
    let micro: MediaStream | undefined;
    try {
      const formato = ["audio/ogg;codecs=opus","audio/webm;codecs=opus","audio/mp4"].find(t => MediaRecorder.isTypeSupported(t));
      if (!formato) throw Error();
      micro = await navigator.mediaDevices.getUserMedia({audio:true});
      if (!vivo.current || document.hidden) throw Error();
      const r = new MediaRecorder(micro,{mimeType:formato,audioBitsPerSecond:32000});
      grabador.current = r;
      const partes: Blob[] = [];
      r.ondataavailable = e => { if (e.data.size) partes.push(e.data); };
      r.onstop = () => {
        r.stream.getTracks().forEach(t => t.stop());
        if (!vivo.current) return;
        indicar("paused"); grabar(false);
        const blob = new Blob(partes,{type:formato});
        if (blob.size < 12 || blob.size > 675000) {
          error("La nota está vacía o es demasiado grande. Graba una nota más corta."); bloquear(false); return;
        }
        guardar({blob,url:URL.createObjectURL(blob)});
      };
      r.start(); contar(0); grabar(true); indicar("recording");
    } catch {
      micro?.getTracks().forEach(t=>t.stop());
      if (vivo.current) { bloquear(false); error("No se pudo grabar. Revisa el permiso del micrófono y el navegador."); }
    } finally { pendiente.current = false; }
  }

  function descartar() { guardar(undefined); bloquear(false); error(null); }
  async function confirmar() {
    if (!nota || enviando) return;
    enviar(true); error(null);
    try {
      const bytes = new Uint8Array(await nota.blob.arrayBuffer());
      let binario = "";
      for (let i=0;i<bytes.length;i+=8192) binario += String.fromCharCode(...bytes.subarray(i,i+8192));
      const r = await fetch("/api/responder", {method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({leadId,audio:btoa(binario),mime:nota.blob.type.split(";")[0]})});
      const d = await r.json();
      if (!r.ok || !d.ok) { error(d.error || "Revisa WhatsApp antes de reenviar."); return; }
      descartar(); void refrescar();
    } catch { error("No se pudo confirmar el envío. Revisa WhatsApp antes de reenviar."); }
    finally { enviar(false); }
  }
  const boton = "inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-linea px-3 text-sm font-medium cursor-pointer disabled:opacity-50";
  if (grabando) return <button type="button" className={boton+" flex-1 text-red-700"} onClick={()=>grabador.current?.stop()}><Square size={16} fill="currentColor"/>Detener · {segundos} / 60 s</button>;
  if (nota) return <div className="grid min-w-0 flex-1 gap-2">
    <audio controls className="w-full" src={nota.url}/>
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" disabled={enviando} className={boton} onClick={descartar}><Trash2 size={16}/>Descartar</button>
      <button type="button" disabled={enviando} className={boton+" bg-tinta text-white"} onClick={confirmar}>{enviando?"Enviando…":"Enviar nota"}</button>
    </div>
  </div>;
  return <button type="button" title="Grabar nota de voz" aria-label="Grabar nota de voz" className={boton} onClick={iniciar}><Mic size={18}/></button>;
}
