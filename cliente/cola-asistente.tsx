"use client";

import { ChevronRight, CircleAlert, Clock3, MessageCircle } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import type { ChatEnCola } from "@/lib/api-tipos";
import { fallosDeRespuesta } from "@/lib/cola-panel";
import { duracion } from "@/lib/inicio";
import { idDeLead } from "@/lib/negocio";
import type { Bd } from "@/lib/tipos";
import { confirmar } from "./confirmaciones";
import { abrirCliente } from "./navegacion";
import { useNegocio } from "./negocio";

const FILA = "flex w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm";
const SUBTITULO = "text-xs font-medium text-secundario";

function Fila({ children, leadId }: { children: ReactNode; leadId?: string }) {
  if (!leadId) return <div className={FILA}>{children}</div>;
  return (
    <button type="button" onClick={() => abrirCliente(leadId)} className={FILA + " cursor-pointer hover:bg-lienzo focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tinta"}>
      {children}
      <ChevronRight aria-hidden className="ml-auto size-4 shrink-0 text-secundario" strokeWidth={1.75} />
    </button>
  );
}

function Chat({ chat, bd, ahora, nota }: { chat: ChatEnCola; bd: Bd; ahora: Date; nota: string }) {
  const { formato, cfg } = useNegocio();
  const lead = bd.leads[idDeLead(chat.telefono, cfg.perfil.id)];
  const telefono = formato.telefono(chat.telefono);
  const nombre = lead?.nombre || chat.nombre || telefono;
  const ms = Math.max(0, ahora.getTime() - chat.desde);
  const tiempo = ms < 60_000 ? Math.floor(ms / 1000) + " s" : duracion(ms);
  const cantidad = chat.mensajes === 1 ? "1 mensaje" : chat.mensajes + " mensajes";
  return (
    <Fila leadId={lead?.id}>
      <span className="min-w-0 flex-1">
        <span className="block break-words font-medium">{nombre}</span>
        <span className="block text-xs text-secundario">
          {nombre !== telefono && telefono + " · "}{cantidad} · {nota}
        </span>
      </span>
      <span className="shrink-0 whitespace-nowrap text-xs text-secundario tabular-nums">
        {tiempo}
      </span>
    </Fila>
  );
}

export function ColaAsistente({ bd, ahora, conectado, refrescar }: { bd: Bd; ahora: Date; conectado: boolean; refrescar: () => Promise<void> }) {
  const { cfg, formato } = useNegocio();
  const fallos = useMemo(() => fallosDeRespuesta(bd.leads), [bd.leads]);
  const [limiteFallos, setLimiteFallos] = useState(8);
  const [reintentando, setReintentando] = useState<string | null>(null);

  async function reintentar(leadId: string, mensajeId: string) {
    if (reintentando) return;
    setReintentando(mensajeId);
    try {
      const r = await fetch("/api/reintentar-respuesta", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId, mensajeId }),
      });
      const resultado = await r.json();
      if (!r.ok) throw new Error(resultado.error || "No se pudo confirmar el reintento");
      confirmar("Respuesta enviada");
    } catch (e) {
      confirmar(e instanceof Error ? e.message : "No se pudo confirmar el reintento", { tono: "error" });
    } finally {
      await refrescar();
      setReintentando(null);
    }
  }

  const activo = bd.cola?.activo ?? null;
  const pendientes = bd.cola?.pendientes ?? [];
  const estado = activo ? "Atendiendo un chat" : cfg.sistema.asistente.activo ? "Sin chat activo" : "Asistente en pausa";

  return (
    <section aria-labelledby="hoy-cola" className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-1 px-1">
        <h2 id="hoy-cola" className="text-[15px] leading-5 font-medium">Cola del asistente</h2>
        {!conectado && <span role="status" className="text-xs text-atencion-texto">Sin conexión · se muestran los últimos datos</span>}
      </div>
      <div className="grid min-w-0 gap-4 rounded-xl border border-linea bg-white p-3 sm:grid-cols-2 sm:p-4">
        <div className="min-w-0 rounded-lg bg-fondo/60 p-1">
          <h3 className={SUBTITULO + " flex items-center gap-2 px-3 pt-2"}>
            <MessageCircle aria-hidden className="size-4 shrink-0" strokeWidth={1.75} /> Chat activo
          </h3>
          <p className="sr-only" role="status">{estado}</p>
          {activo
            ? <Chat chat={activo} bd={bd} ahora={ahora} nota="Atendiendo" />
            : <p className="px-3 py-2.5 text-sm text-secundario">{estado}</p>}
        </div>
        <div className="min-w-0">
          <h3 className={SUBTITULO + " flex items-center gap-2 px-3 pt-2"}>
            <Clock3 aria-hidden className="size-4 shrink-0" strokeWidth={1.75} /> En espera
            <span className="ml-auto tabular-nums">{pendientes.length}</span>
          </h3>
          {pendientes.length === 0 ? <p className="px-3 py-2.5 text-sm text-secundario">Nadie en espera.</p> : (
            <ul className="mt-1 max-h-64 divide-y divide-linea overflow-y-auto">
              {pendientes.map(chat => (
                <li key={chat.telefono}>
                  <Chat chat={chat} bd={bd} ahora={ahora} nota={chat.fase === "listo" ? "En cola" : chat.fase === "reintento" ? "Volverá a intentarlo" : "Agrupando mensajes"} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="min-w-0 border-t border-linea pt-3 sm:col-span-2">
          <h3 className={SUBTITULO + " flex items-center gap-2 px-3"}>
            <CircleAlert aria-hidden className={"size-4 shrink-0 " + (fallos.length ? "text-error-texto" : "")} strokeWidth={1.75} />
            Fallos de respuesta <span className="ml-auto tabular-nums">{fallos.length}</span>
          </h3>
          {fallos.length === 0 ? <p className="px-3 py-2.5 text-sm text-secundario">Sin fallos registrados.</p> : (
            <div className="mt-1 max-h-72 overflow-y-auto">
              <ul className="divide-y divide-linea">
                {fallos.slice(0, limiteFallos).map(fallo => (
                  <li key={fallo.leadId + "/" + fallo.id} className="flex flex-wrap items-center gap-x-1 sm:flex-nowrap">
                    <div className="min-w-0 flex-1">
                      <Fila leadId={fallo.leadId}>
                        <span className="min-w-0 flex-1">
                          <span className="block break-words font-medium">{fallo.nombre}</span>
                          <span className="block break-words text-xs text-error-texto">{fallo.texto}</span>
                          <time className="block text-xs text-secundario" dateTime={new Date(fallo.ts).toISOString()}>{formato.fechaHora(fallo.ts)}</time>
                        </span>
                      </Fila>
                    </div>
                    {fallo.reintentable && (
                      <button type="button" disabled={!conectado || reintentando !== null}
                        onClick={() => void reintentar(fallo.leadId, fallo.id)}
                        className="mx-3 mb-2 rounded-lg border border-linea px-3 py-2 text-xs font-medium hover:bg-lienzo disabled:opacity-50 sm:mb-0">
                        {reintentando === fallo.id ? "Enviando…" : "Reintentar envío"}
                      </button>
                    )}
                    {(fallo.reintento === "reservado" || fallo.reintento === "incierto") && (
                      <span className="mx-3 text-xs text-atencion-texto">{reintentando === fallo.id ? "Enviando…" : "Envío por verificar"}</span>
                    )}
                    {fallo.reintento === "enviado" && <span className="mx-3 text-xs text-secundario">Reintento enviado</span>}
                    {fallo.reintento === "rechazado" && <span className="mx-3 text-xs text-secundario">Reintento rechazado</span>}
                  </li>
                ))}
              </ul>
              {fallos.length > limiteFallos && (
                <button type="button" onClick={() => setLimiteFallos(limite => limite + 8)} className="w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-lienzo focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tinta">
                  Ver más fallos
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
