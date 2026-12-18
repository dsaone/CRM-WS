"use client";

import { MessageCircle, Search, UserRound } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { esEjemplo } from "@/lib/negocio";
import { normalizar } from "@/lib/vocabulario";
import type { Bd, Lead } from "@/lib/tipos";
import { Contenido } from "./conversacion";
import { abrirCliente, cerrarCliente, irA } from "./navegacion";
import { useNegocio } from "./negocio";
import { Avatar } from "./piezas";

const ultimo = (l: Lead) => l.mensajes.at(-1);

export function VistaChats({ bd, lead, refrescar }: { bd: Bd; lead?: Lead; refrescar: () => Promise<void> }) {
  const { formato } = useNegocio();
  const [filtro, setFiltro] = useState("");
  const [soloEquipo, setSoloEquipo] = useState(false);
  const chats = useMemo(() => Object.values(bd.leads)
    .filter(l => !esEjemplo(l) && l.mensajes.some(m => m.de === "cliente"))
    .sort((a,b) => (ultimo(b)?.ts ?? 0) - (ultimo(a)?.ts ?? 0)), [bd.leads]);
  const busqueda = filtro.trim();
  const telefono = /^[+\d\s().-]+$/.test(busqueda) ? busqueda.replace(/\D/g, "") : "";
  const visibles = chats.filter(l => (!soloEquipo || l.estado === "persona") &&
    (telefono && l.telefono.includes(telefono) || normalizar(l.nombre + " " + l.telefono).includes(normalizar(busqueda))));

  useEffect(() => {
    if (lead) document.getElementById("titulo-chat-seleccionado")?.focus({ preventScroll: true });
  }, [lead?.id]);

  return (
    <div className="grid h-[calc(100dvh-10rem)] min-h-[26rem] min-w-0 overflow-hidden rounded-xl border border-linea bg-white md:grid-cols-[minmax(230px,30%)_minmax(0,1fr)]">
      <aside aria-label="Lista de conversaciones" className={"flex min-h-0 flex-col md:border-r md:border-linea" + (lead ? " max-md:hidden" : "")}>
        <div className="space-y-3 border-b border-linea p-3">
          <label className="flex items-center gap-2 rounded-lg border border-linea px-3">
            <Search className="size-4 shrink-0 text-secundario" aria-hidden />
            <input type="search" aria-label="Buscar por nombre o teléfono" placeholder="Buscar nombre o teléfono" value={filtro} onChange={e => setFiltro(e.target.value)} className="min-h-10 min-w-0 flex-1 text-sm outline-none" />
          </label>
          <label className="flex items-center gap-2 text-sm text-secundario">
            <input type="checkbox" checked={soloEquipo} onChange={e => setSoloEquipo(e.target.checked)} /> Solo chats del equipo
          </label>
        </div>
        <ul className="min-h-0 flex-1 divide-y divide-linea overflow-y-auto">
          {visibles.map(l => {
            const m = ultimo(l);
            return <li key={l.id}><button type="button" aria-current={lead?.id === l.id ? "true" : undefined} onClick={() => abrirCliente(l.id)}
              className={"flex w-full cursor-pointer gap-3 px-3 py-3 text-left hover:bg-lienzo " + (lead?.id === l.id ? "bg-marca/10" : "")}>
              <Avatar nombre={l.nombre} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{l.nombre}</span>
                <span className="block truncate text-xs text-secundario">{l.estado === "persona" ? "Equipo · " : ""}{m?.texto || formato.telefono(l.telefono)}</span>
              </span>
              {m && <span className="text-xs text-secundario">{formato.hora(m.ts)}</span>}
            </button></li>;
          })}
          {!visibles.length && <li className="p-4 text-sm text-secundario">{chats.length ? "No hay conversaciones que coincidan." : "Aquí aparecerán las personas que te escriban."}</li>}
        </ul>
      </aside>
      <div className={"flex min-h-0 min-w-0 flex-col" + (!lead ? " max-md:hidden" : "")}>
        {lead ? <>
          <div className="flex justify-end border-b border-linea px-4 py-2">
            <button type="button" onClick={() => irA("clientes")} className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium underline-offset-4 hover:underline">
              <UserRound className="size-4" aria-hidden /> Ver ficha
            </button>
          </div>
          <Contenido key={lead.id} lead={lead} escribiendo={!!bd.escribiendo?.includes(lead.id)} cerrar={cerrarCliente}
            refrescar={refrescar} idTitulo="titulo-chat-seleccionado" soloChat />
        </> : <div className="m-auto flex flex-col items-center gap-3 p-4 text-center text-sm text-secundario"><MessageCircle aria-hidden className="size-8" />Abre una conversación para atenderla.</div>}
      </div>
    </div>
  );
}
