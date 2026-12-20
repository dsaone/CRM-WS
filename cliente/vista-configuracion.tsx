"use client";

import { useCallback, useEffect, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from "react";
import type { EstadoPlantilla } from "@/lib/api-tipos";
import { SECCIONES_CONFIGURACION, type IdSeccionConfiguracion } from "@/lib/configuracion";
import type { Bd } from "@/lib/tipos";
import { leerPlantillas } from "./api-sistema";
import { confirmar } from "./confirmaciones";
import { BloqueAgenda } from "./configuracion/agenda";
import { useConfiguracion } from "./configuracion/api";
import { AjustesMultimedia } from "./configuracion/multimedia";
import { AjustesCatalogo } from "./configuracion/catalogo";
import { AjustesDePago } from "./configuracion/pagos";
import { SelectorIA } from "./selector-ia";
import { BloqueAsistente } from "./configuracion/asistente";
import { Avanzado } from "./configuracion/avanzado";
import { Conexiones } from "./configuracion/conexiones";
import { Bloque, BOTON } from "./configuracion/controles";
import { BloqueNegocio } from "./configuracion/negocio";
import { BloqueWeb } from "./configuracion/web";
import { Pie } from "./configuracion/pie";
import { irA } from "./navegacion";

export function VistaConfiguracion(p: { bd: Bd; refrescar: () => Promise<void>; bloque: IdSeccionConfiguracion | null }): JSX.Element {
  const { bd, refrescar, bloque } = p;
  const { datos, error, recargar } = useConfiguracion(bd.configuracion?.firma);
  const activa = bloque ?? SECCIONES_CONFIGURACION[0].id;
  const [visitadas, setVisitadas] = useState(() => new Set([activa]));
  const raiz = useRef<HTMLDivElement>(null);
  const barra = useRef<HTMLDivElement>(null);
  const botones = useRef<Partial<Record<IdSeccionConfiguracion, HTMLButtonElement | null>>>({});
  const [plantillas, setPlantillas] = useState<EstadoPlantilla[] | null>(null);
  const [informacionNueva, setInformacionNueva] = useState<{ texto: string; vez: number } | null>(null);

  const releerPlantillas = useCallback(async () => {
    setPlantillas(await leerPlantillas());
  }, []);
  const cargoAsistente = activa === "asistente" || visitadas.has("asistente");
  useEffect(() => {
    if (cargoAsistente) void releerPlantillas();
  }, [cargoAsistente, releerPlantillas]);

  // Los avisos del servidor, una vez cada uno.
  const vistos = useRef(new Set<string>());
  useEffect(() => {
    for (const aviso of datos?.avisos ?? []) {
      if (vistos.current.has(aviso)) continue;
      vistos.current.add(aviso);
      confirmar(aviso, { ms: 6_000 });
    }
  }, [datos?.avisos]);

  useEffect(() => {
    // Los formularios visitados conservan sus borradores al cambiar de pestaña.
    setVisitadas(anteriores => anteriores.has(activa) ? anteriores : new Set([...anteriores, activa]));
    const fila = barra.current;
    const boton = botones.current[activa];
    if (!fila || !boton) return;
    const borde = fila.getBoundingClientRect();
    const tab = boton.getBoundingClientRect();
    if (tab.left < borde.left) fila.scrollLeft -= borde.left - tab.left;
    if (tab.right > borde.right) fila.scrollLeft += tab.right - borde.right;
    if (raiz.current && raiz.current.getBoundingClientRect().top < borde.top - 1) {
      raiz.current.scrollIntoView({ block: "start" });
    }
  }, [activa]);

  const irABloque = (id: IdSeccionConfiguracion) => {
    irA("configuracion", { bloque: id });
    botones.current[id]?.focus({ preventScroll: true });
  };
  const navegarPestanas = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = SECCIONES_CONFIGURACION.length;
    const destino = e.key === "ArrowLeft" ? (i + n - 1) % n : e.key === "ArrowRight" ? (i + 1) % n
      : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (destino === null) return;
    e.preventDefault();
    irABloque(SECCIONES_CONFIGURACION[destino].id);
  };

  const comun = datos && { datos, recargar, refrescar };
  const paneles: Partial<Record<IdSeccionConfiguracion, ReactNode>> = {
    pagos: <AjustesDePago />,
    multimedia: <AjustesMultimedia />,
    catalogo: <AjustesCatalogo />,
    web: <Bloque id="web" titulo="Tienda en línea"><BloqueWeb /></Bloque>,
    whatsapp: <Bloque id="conexiones" titulo="Conexiones de WhatsApp"><div className="py-3"><Conexiones /></div></Bloque>,
    ...(comun && {
      negocio: <Bloque id="negocio" titulo="Tu negocio"><BloqueNegocio {...comun} /></Bloque>,
      asistente: <Bloque id="asistente" titulo="Tu asistente">
        <SelectorIA />
        <BloqueAsistente {...comun} bd={bd} plantillas={plantillas} releerPlantillas={releerPlantillas} informacionNueva={informacionNueva} />
      </Bloque>,
      agenda: <Bloque id="horario" titulo="Horario de citas"><BloqueAgenda {...comun} bd={bd} /></Bloque>,
      datos: <Bloque id="datos" titulo="Datos del CRM"><Pie {...comun} /></Bloque>,
      avanzado: <Avanzado {...comun} irABloque={irABloque}
        alGuardarInstrucciones={(texto) => setInformacionNueva((antes) => ({ texto, vez: (antes?.vez ?? 0) + 1 }))} />,
    }),
  };

  return (
    <div ref={raiz} className="flex w-full min-w-0 scroll-mt-[120px] flex-col gap-5 pb-10 lg:scroll-mt-16">
      <div className="sticky top-[120px] z-10 bg-lienzo lg:top-16">
        <div ref={barra} role="tablist" aria-label="Categorías de ajustes"
          className="flex gap-0.5 overflow-x-auto overscroll-x-contain border-b border-linea">
          {SECCIONES_CONFIGURACION.map(({ id, nombre }, i) => (
            <button key={id} id={`pestana-ajustes-${id}`} type="button" role="tab"
              ref={el => { botones.current[id] = el; }}
              aria-selected={activa === id}
              aria-controls={`contenido-ajustes-${id}`}
              tabIndex={activa === id ? 0 : -1}
              onClick={() => irABloque(id)}
              onKeyDown={e => navegarPestanas(e, i)}
              className={`h-11 shrink-0 cursor-pointer whitespace-nowrap border-b-2 px-3 text-[14px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tinta ${activa === id
                ? "border-marca font-semibold text-tinta"
                : "border-transparent font-medium text-secundario hover:bg-white/60 hover:text-tinta"}`}>
              {nombre}
            </button>
          ))}
        </div>
      </div>
      {SECCIONES_CONFIGURACION.map(({ id }) => (
        <section key={id} id={`contenido-ajustes-${id}`} role="tabpanel" aria-labelledby={`pestana-ajustes-${id}`}
          tabIndex={0} hidden={activa !== id}>
          {(activa === id || visitadas.has(id)) && (paneles[id] ?? (error
            ? <div role="alert" className="flex items-center justify-between gap-4 rounded-[14px] border border-linea bg-white px-6 py-5">
                <p className="text-sm">No se han podido cargar los ajustes.</p>
                <button type="button" onClick={() => void recargar()} className={BOTON}>Reintentar</button>
              </div>
            : <p role="status" className="px-1 py-5 text-sm text-secundario">Cargando ajustes…</p>))}
        </section>
      ))}
    </div>
  );
}
