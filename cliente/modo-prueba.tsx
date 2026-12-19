"use client";

import { Check, ExternalLink, Plus, RotateCw, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type JSX, type ReactNode } from "react";
import { MAXIMO_PERMITIDOS, TEXTO_ACEPTO_WAHA, type EstadoModoPrueba } from "@/lib/modo-prueba-reglas";
import { qrSvg } from "@/lib/qr";
import { pedirRefrescoConexiones } from "@/lib/refresco-conexiones";
import { formatoTelefono } from "@/lib/regional";
import { ESTILOS } from "./campo-clave";
import { ESTILOS_TOQUE, Interruptor } from "./configuracion/controles";
import { confirmar } from "./confirmaciones";
import { avisarCambioDeConfiguracion } from "./datos";

// WhatsApp conectado con un QR por WAHA (WhatsApp HTTP API en Docker), la vía principal en local.
// Por dentro sigue siendo el «modo prueba» (rutas, ids y campos no cambian de nombre); lo que ve la
// persona es «Conexión por QR · WAHA». Aquí viven los cinco pasos de la puesta en marcha (Docker
// Desktop, arrancar WAHA, números permitidos, el QR y «Conectado»), el bloque de Ajustes → Conexiones
// y los botones de desvincular y de pasar a la vía oficial de Meta. Todo habla con /api/modo-prueba.

const SIN_CONEXION = "Sin conexión con el servidor. Vuelve a intentarlo en un momento.";
const RELEER_MS = 2_000;

export const DESCARGAR_DOCKER = "https://www.docker.com/products/docker-desktop/";

/** El aviso honesto: antes de activar y en Ajustes. Sin dramatismo, pero a la vista. */
export const TEXTO_AVISO_WAHA = "WAHA no es la vía oficial de WhatsApp. WhatsApp puede bloquear el número. Usa un número dedicado al negocio o de pruebas, nunca el personal.";

/** Lo que dice la casilla de «acepto» antes de activar (vive en lib/: el servidor la nombra en su error). */
export { TEXTO_ACEPTO_WAHA };

// ─── Lo que cuenta el servidor ───────────────────────────────────────────────────────────────────

/** Qué está haciendo el ordenador con Docker y WAHA. «sin-instalar» es del servidor de antes (Baileys). */
export type FaseInstalacion = "sin-docker" | "docker-parado" | "sin-instalar" | "instalando" | "preparada" | "error";

/** La versión de WAHA que contesta, su motor y la dirección de su panel (http://localhost:3000/dashboard). */
export interface DatosWaha {
  version: string;
  motor: string;
  panel: string;
}

/**
 * GET /api/modo-prueba tal y como lo lee el navegador: el contrato de `EstadoModoPrueba` con lo que
 * añade WAHA (`instalacion.paso`, `waha`). Más ancho a propósito: vale con el servidor de antes y el nuevo.
 */
export type EstadoConexionQr = Omit<EstadoModoPrueba, "instalacion" | "waha"> & {
  instalacion: { fase: FaseInstalacion; segundos: number | null; error: string | null; paso?: string | null };
  waha?: DatosWaha | null;
};

type Resultado = { ok: true; estado: EstadoConexionQr } | { ok: false; error: string; campo?: string };

async function pedir(cuerpo?: Record<string, unknown>): Promise<Resultado> {
  let respuesta: Response;
  try {
    respuesta =
      cuerpo === undefined
        ? await fetch("/api/modo-prueba", { cache: "no-store" })
        : await fetch("/api/modo-prueba", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo), cache: "no-store" });
  } catch {
    return { ok: false, error: SIN_CONEXION };
  }
  const datos = (await respuesta.json().catch(() => null)) as (EstadoConexionQr & { error?: unknown; campo?: unknown }) | { ok: false; error?: unknown; campo?: unknown } | null;
  if (!respuesta.ok || !datos || datos.ok !== true) {
    const error = datos && typeof datos.error === "string" ? datos.error : `El servidor respondió ${respuesta.status}`;
    return { ok: false, error, ...(datos && typeof datos.campo === "string" ? { campo: datos.campo } : {}) };
  }
  return { ok: true, estado: datos };
}

export function accionModoPrueba(accion: "activar" | "preparar" | "permitidos" | "limitar-numeros" | "pausa" | "desvincular" | "oficial", extra: Record<string, unknown> = {}): Promise<Resultado> {
  return pedir({ accion, ...extra }).then((r) => {
    // El resto del panel (la línea de estado, Conexiones, la puesta en marcha) vuelve a mirar.
    if (r.ok) {
      avisarCambioDeConfiguracion();
      pedirRefrescoConexiones("modo-prueba");
    }
    return r;
  });
}

/** Lo que sabe el servidor de la conexión por QR; con `vigilar`, cada 2 s mientras la pestaña se ve (el QR cambia). */
export function useModoPrueba(vigilar: boolean): { estado: EstadoConexionQr | null; error: string | null; poner: (e: EstadoConexionQr) => void; releer: () => Promise<void> } {
  const [estado, setEstado] = useState<EstadoConexionQr | null>(null);
  const [error, setError] = useState<string | null>(null);
  const montado = useRef(true);
  const vinculado = estado === null ? null : estado.puente.fase === "conectado";
  const vinculadoAntes = useRef<boolean | null>(null);

  // El móvil se acaba de vincular (o se ha soltado): la línea de estado vuelve a mirar al momento.
  useEffect(() => {
    if (vinculado === null) return;
    if (vinculadoAntes.current !== null && vinculadoAntes.current !== vinculado) pedirRefrescoConexiones("modo-prueba");
    vinculadoAntes.current = vinculado;
  }, [vinculado]);

  const releer = useCallback(async () => {
    const r = await pedir();
    if (!montado.current) return;
    if (r.ok) {
      setEstado(r.estado);
      setError(null);
    } else setError(r.error);
  }, []);

  useEffect(() => {
    montado.current = true;
    void releer();
    if (!vigilar) return () => void (montado.current = false);
    const intervalo = setInterval(() => {
      if (document.visibilityState === "visible") void releer();
    }, RELEER_MS);
    return () => {
      montado.current = false;
      clearInterval(intervalo);
    };
  }, [releer, vigilar]);

  return { estado, error, poner: setEstado, releer };
}

// ─── Los cinco pasos ─────────────────────────────────────────────────────────────────────────────

export type EstadoPasoQr = "hecho" | "ahora" | "en-curso" | "error" | "pendiente";
export interface PasosQr {
  docker: EstadoPasoQr;
  waha: EstadoPasoQr;
  numeros: EstadoPasoQr;
  qr: EstadoPasoQr;
  conectado: EstadoPasoQr;
}

/** Sin Docker Desktop, o con él cerrado: lo primero es eso. */
export function faltaDocker(e: EstadoConexionQr): boolean {
  return e.instalacion.fase === "sin-docker" || e.instalacion.fase === "docker-parado";
}

/**
 * Cómo va cada paso, sacado solo de lo que cuenta el servidor. `arrancando`: se acaba de pulsar
 * «Arrancar WAHA» y aún no ha contestado. Los números se pueden escribir mientras WAHA arranca.
 */
export function calcularPasosQr(e: EstadoConexionQr, arrancando = false): PasosQr {
  const { fase } = e.instalacion;
  const conectado = e.puente.fase === "conectado";
  const docker: EstadoPasoQr = faltaDocker(e) ? "ahora" : "hecho";
  // «preparada» es Docker listo; WAHA está en marcha si contesta (`waha`) o si el puente ya ha arrancado.
  const enMarcha = conectado || (fase === "preparada" && (e.puente.fase !== "parado" || !!e.waha));
  const waha: EstadoPasoQr =
    docker !== "hecho" ? "pendiente" : enMarcha ? "hecho" : fase === "instalando" || arrancando ? "en-curso" : fase === "error" ? "error" : "ahora";
  const numeros: EstadoPasoQr = e.limitarNumeros === false || e.permitidos.length > 0 ? "hecho" : docker === "hecho" ? "ahora" : "pendiente";
  const qr: EstadoPasoQr = conectado ? "hecho" : waha !== "hecho" || numeros !== "hecho" ? "pendiente" : e.puente.fase === "error" ? "error" : "ahora";
  return { docker, waha, numeros, qr, conectado: conectado ? "hecho" : "pendiente" };
}

const PALABRA: Record<EstadoPasoQr, string> = { hecho: "Hecho", ahora: "Ahora", "en-curso": "En curso", error: "Revisa", pendiente: "Pendiente" };

const COLOR_PALABRA: Record<EstadoPasoQr, string> = {
  hecho: "bg-ok/12 text-ok-texto",
  ahora: "bg-tinta text-white",
  "en-curso": "bg-lienzo text-tinta",
  error: "bg-error/10 text-error-texto",
  pendiente: "bg-lienzo text-secundario",
};

function Circulo(p: { numero: number; estado: EstadoPasoQr }): JSX.Element {
  const base = "relative z-[1] flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] leading-4 font-medium tabular-nums";
  if (p.estado === "hecho") {
    return (
      <span aria-hidden className={`${base} bg-ok/15 text-ok-texto`}>
        <Check className="size-4" strokeWidth={2.5} />
      </span>
    );
  }
  if (p.estado === "en-curso") {
    return (
      <span aria-hidden className={`${base} bg-white text-tinta`}>
        <span className="absolute inset-0 animate-spin rounded-full border-2 border-linea border-t-tinta motion-reduce:animate-none" />
        {p.numero}
      </span>
    );
  }
  const color = p.estado === "ahora" ? "bg-tinta text-white" : p.estado === "error" ? "bg-error/12 text-error-texto ring-1 ring-error/30" : "border border-linea bg-white text-secundario";
  return (
    <span aria-hidden className={`${base} ${color}`}>
      {p.numero}
    </span>
  );
}

/** Un paso de la lista: su número, su título, cómo va y, si toca, lo que hay que hacer. */
function Paso(p: { numero: number; titulo: string; estado: EstadoPasoQr; palabra?: string; resumen?: ReactNode; abierto: boolean; ultimo?: boolean; children?: ReactNode }): JSX.Element {
  const palabra = p.palabra ?? PALABRA[p.estado];
  const apagado = p.estado === "pendiente";
  return (
    <li className="relative flex gap-4" aria-current={p.abierto && p.estado !== "hecho" ? "step" : undefined}>
      {!p.ultimo && <span aria-hidden className={`absolute top-8 bottom-1 left-[13.5px] w-px ${p.estado === "hecho" ? "bg-ok/30" : "bg-linea"}`} />}
      <Circulo numero={p.numero} estado={p.estado} />
      <div className={`flex min-w-0 flex-1 flex-col ${p.ultimo ? "" : "pb-7"}`}>
        <div className="flex min-h-7 items-start justify-between gap-3 pt-[3px]">
          <h3 className={`min-w-0 text-[15px] leading-[22px] font-medium text-pretty ${apagado ? "text-secundario" : "text-tinta"}`}>
            <span className="sr-only">{`Paso ${p.numero}: `}</span>
            {p.titulo}
          </h3>
          <span className={`mt-px shrink-0 rounded-full px-2 py-0.5 text-[12px] leading-4 font-medium whitespace-nowrap ${COLOR_PALABRA[p.estado]}`}>{palabra}</span>
        </div>
        {p.resumen && !p.abierto && <div className="mt-0.5 text-[13px] leading-[18px] text-secundario">{p.resumen}</div>}
        {p.abierto && p.children && <div className="mt-3 flex flex-col gap-3">{p.children}</div>}
      </div>
    </li>
  );
}

function Espera(p: { children: ReactNode }): JSX.Element {
  return (
    <p className="flex items-center gap-2.5 text-[14px] leading-5 text-secundario">
      <span aria-hidden className="size-4 shrink-0 animate-spin rounded-full border-2 border-linea border-t-tinta motion-reduce:animate-none" />
      {p.children}
    </p>
  );
}

const TEXTO = "text-[14px] leading-[21px] text-tinta text-pretty";

function EnlaceDocker(p: { principal?: boolean }): JSX.Element {
  return (
    <a href={DESCARGAR_DOCKER} target="_blank" rel="noopener noreferrer" className={p.principal ? ESTILOS_TOQUE.boton : `${ESTILOS_TOQUE.botonTexto} text-[13px]`}>
      Descargar Docker Desktop
      <ExternalLink aria-hidden className="size-3.5" strokeWidth={1.75} />
    </a>
  );
}

/** «Volver a comprobar»: lee otra vez (además se mira sola cada 2 s). */
function Recomprobar(p: { releer: () => Promise<void> }): JSX.Element {
  const [mirando, setMirando] = useState(false);
  return (
    <button
      type="button"
      disabled={mirando}
      onClick={() => {
        setMirando(true);
        void p.releer().finally(() => setTimeout(() => setMirando(false), 600));
      }}
      className={ESTILOS_TOQUE.botonSecundario}
    >
      <RotateCw aria-hidden className={`size-3.5 ${mirando ? "animate-spin motion-reduce:animate-none" : ""}`} strokeWidth={1.75} />
      {mirando ? "Comprobando…" : "Volver a comprobar"}
    </button>
  );
}

const BALLENA = "Ábrelo y espera a que la ballena se quede quieta (en Mac, arriba en la barra de menús; en Windows, abajo junto al reloj).";

function CuerpoDocker(p: { estado: EstadoConexionQr; releer: () => Promise<void> }): JSX.Element {
  if (p.estado.instalacion.fase === "docker-parado") {
    return (
      <>
        <p className={TEXTO}>Docker Desktop está instalado, pero cerrado. {BALLENA}</p>
        <p className={ESTILOS.ayuda}>Esto se comprueba solo: en cuanto Docker esté listo, pasas al paso 2.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Recomprobar releer={p.releer} />
          <EnlaceDocker />
        </div>
      </>
    );
  }
  return (
    <>
      <p className={TEXTO}>WAHA funciona dentro de Docker Desktop, un programa gratuito. En este ordenador no está instalado.</p>
      <ol className="flex flex-col gap-1.5 text-[14px] leading-[21px] text-secundario">
        <li className="flex gap-2">
          <span className="w-4 shrink-0 text-tinta tabular-nums">1.</span>
          <span>Descárgalo de la web oficial de Docker e instálalo.</span>
        </li>
        <li className="flex gap-2">
          <span className="w-4 shrink-0 text-tinta tabular-nums">2.</span>
          <span>{BALLENA}</span>
        </li>
        <li className="flex gap-2">
          <span className="w-4 shrink-0 text-tinta tabular-nums">3.</span>
          <span>Vuelve aquí: se comprueba solo.</span>
        </li>
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <EnlaceDocker principal />
        <Recomprobar releer={p.releer} />
      </div>
    </>
  );
}

function CuerpoWaha(p: { estado: EstadoConexionQr; paso: EstadoPasoQr; arrancar: () => void }): JSX.Element {
  const { instalacion } = p.estado;
  if (p.paso === "en-curso") {
    const segundos = instalacion.segundos;
    return (
      <div className="flex flex-col gap-3" aria-live="polite">
        <Espera>{instalacion.paso?.trim() || "Arrancando WAHA…"}</Espera>
        <div className="h-1.5 w-full max-w-[360px] overflow-hidden rounded-full bg-linea" role="progressbar" aria-label="Arrancando WAHA" aria-valuetext={segundos !== null ? `${segundos} s` : undefined}>
          <span className="block h-full w-1/3 animate-progreso rounded-full bg-tinta motion-reduce:animate-none" />
        </div>
        <p className={`${ESTILOS.ayuda} tabular-nums`}>
          {segundos !== null ? `Lleva ${segundos} s. ` : ""}La primera vez se descarga WAHA y puede tardar unos minutos; después arranca en segundos.
        </p>
      </div>
    );
  }
  if (p.paso === "error") {
    return (
      <>
        <p role="alert" className={ESTILOS.error}>
          {instalacion.error ?? "No se ha podido arrancar WAHA."}
        </p>
        <div>
          <button type="button" onClick={p.arrancar} className={ESTILOS_TOQUE.botonSecundario}>
            Reintentar
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <p className={TEXTO}>WAHA conecta WhatsApp a través de Docker. El primer arranque puede tardar unos minutos.</p>
      <div>
        <button type="button" onClick={p.arrancar} className={ESTILOS_TOQUE.boton}>
          Arrancar WAHA
        </button>
      </div>
    </>
  );
}

function resumenWaha(e: EstadoConexionQr): string {
  return e.waha ? `WAHA ${e.waha.version} en marcha · motor ${e.waha.motor}` : "WAHA en marcha";
}

/** El QR como imagen: el SVG va en un data: URL, nunca como HTML. */
function ImagenQr(p: { texto: string }): JSX.Element {
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(p.texto, { tamaño: 512, margen: 2 }))}`;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt="Código QR para vincular el WhatsApp del negocio"
      width={264}
      height={264}
      className="size-[264px] shrink-0 rounded-[12px] border border-linea bg-white p-2.5 [image-rendering:pixelated] max-sm:size-[232px]"
    />
  );
}

function Instruccion(p: { n: number; children: ReactNode }): JSX.Element {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-lienzo text-[12px] font-medium text-tinta tabular-nums">
        {p.n}
      </span>
      <span className="min-w-0">{p.children}</span>
    </li>
  );
}

function CuerpoQr(p: { estado: EstadoConexionQr; paso: EstadoPasoQr; reintentar: () => void }): JSX.Element {
  const { puente } = p.estado;
  if (p.paso === "error") {
    return (
      <>
        <p role="alert" className={ESTILOS.error}>
          {puente.error ? `No se ha podido conectar con WhatsApp: ${puente.error}` : "No se ha podido conectar con WhatsApp."}
        </p>
        <div>
          <button type="button" onClick={p.reintentar} className={ESTILOS_TOQUE.botonSecundario}>
            Reintentar
          </button>
        </div>
      </>
    );
  }
  if (puente.fase !== "qr" || !puente.qr) return <Espera>Preparando el código QR…</Espera>;
  return (
    <div className="flex items-start gap-6 max-sm:flex-col max-sm:items-center">
      <ImagenQr texto={puente.qr} />
      <div className="flex min-w-0 flex-col gap-4 max-sm:self-stretch">
        <ol className="flex flex-col gap-3 text-[14px] leading-[21px] text-secundario">
          <Instruccion n={1}>
            Abre WhatsApp en el móvil del <span className="font-medium text-tinta">número dedicado al negocio</span>, nunca en el personal.
          </Instruccion>
          <Instruccion n={2}>
            Ve a <span className="font-medium text-tinta">Dispositivos vinculados → Vincular un dispositivo</span>. En iPhone está en Ajustes; en Android, en el menú ⋮.
          </Instruccion>
          <Instruccion n={3}>Apunta la cámara a este código.</Instruccion>
        </ol>
        <p className="flex items-center gap-2 text-[13px] leading-[18px] text-secundario">
          <RotateCw aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
          El código se renueva solo cada poco. Si caduca, sale otro aquí.
        </p>
      </div>
    </div>
  );
}

function CuerpoConectado(p: { estado: EstadoConexionQr; releer: () => Promise<void> }): JSX.Element {
  return (
    <>
      <p className="flex items-center gap-2 text-[16px] leading-6 font-medium text-ok-texto">
        <Check aria-hidden className="size-4" strokeWidth={2.5} />
        <span className="tabular-nums">{`Conectado: ${p.estado.puente.numero ?? "el WhatsApp del negocio"}`}</span>
      </p>
      <p className={TEXTO}>Escríbete desde otro móvil para probar: manda «Hola» a este número desde uno de los números de tu lista.</p>
      <div>
        <button type="button" onClick={() => desvincular(() => void p.releer())} className={`${ESTILOS_TOQUE.botonTexto} text-[13px] font-normal text-secundario hover:text-tinta`}>
          Desvincular
        </button>
      </div>
    </>
  );
}

/**
 * El paso 3 de la puesta en marcha con WAHA: cinco pasos con su estado, de arriba abajo. `alListo`
 * se llama cuando hay móvil vinculado y al menos un número en la lista.
 */
export function ConectarPorQr(p: { prefijo: string; alListo: (listo: boolean) => void }): JSX.Element {
  const { estado, error, poner, releer } = useModoPrueba(true);
  const [arrancando, setArrancando] = useState(false);
  const [errorArrancar, setErrorArrancar] = useState<string | null>(null);
  const [editandoNumeros, setEditandoNumeros] = useState(false);
  const reconectado = useRef(false);
  const { alListo } = p;

  const arrancar = useCallback(() => {
    setArrancando(true);
    setErrorArrancar(null);
    void accionModoPrueba("preparar").then((r) => {
      setArrancando(false);
      if (r.ok) poner(r.estado);
      else setErrorArrancar(r.error);
    });
  }, [poner]);

  // WAHA ya estaba en marcha (se ha vuelto a abrir el CRM) pero el puente no: se reconecta solo.
  useEffect(() => {
    if (!estado || reconectado.current) return;
    if (estado.waha && estado.instalacion.fase === "preparada" && estado.puente.fase === "parado") {
      reconectado.current = true;
      arrancar();
    }
  }, [estado, arrancar]);

  const listo = !!estado && estado.puente.fase === "conectado" && (estado.limitarNumeros === false || estado.permitidos.length > 0);
  useEffect(() => {
    alListo(listo);
  }, [listo, alListo]);

  if (!estado) {
    return (
      <section className="min-w-0 rounded-[14px] border border-linea bg-white px-6 py-5 max-sm:px-4">
        {error ? (
          <p role="alert" className={ESTILOS.error}>
            {error}
          </p>
        ) : (
          <Espera>Comprobando…</Espera>
        )}
      </section>
    );
  }

  const pasos = calcularPasosQr(estado, arrancando);
  const numerosAbierto = editandoNumeros || pasos.numeros === "ahora";
  const formateados = estado.permitidos.map((n) => formatoTelefono(n, p.prefijo));

  return (
    <section aria-label="Conectar WhatsApp con un QR" className="min-w-0 rounded-[14px] border border-linea bg-white px-6 pt-6 pb-6 max-sm:px-4">
      <ol className="flex flex-col">
        <Paso numero={1} titulo={estado.gestionada ? "Docker en Dokploy" : "Docker Desktop"} estado={pasos.docker} palabra={pasos.docker === "hecho" ? "Abierto" : estado.instalacion.fase === "sin-docker" ? "Sin instalar" : "Cerrado"} abierto={pasos.docker !== "hecho"} resumen={estado.gestionada ? "Gestionado por el servidor" : "Instalado y abierto en este ordenador"}>
          <CuerpoDocker estado={estado} releer={releer} />
        </Paso>

        <Paso
          numero={2}
          titulo="Arrancar WAHA"
          estado={pasos.waha}
          abierto={pasos.waha !== "hecho" && pasos.waha !== "pendiente"}
          resumen={pasos.waha === "hecho" ? resumenWaha(estado) : "Cuando Docker esté disponible"}
        >
          <CuerpoWaha estado={estado} paso={pasos.waha} arrancar={arrancar} />
          {errorArrancar && (
            <p role="alert" className={ESTILOS.error}>
              {errorArrancar}
            </p>
          )}
        </Paso>

        <Paso
          numero={3}
          titulo="Números permitidos mientras pruebas"
          estado={pasos.numeros}
          palabra={pasos.numeros === "ahora" && pasos.waha === "en-curso" ? "Mientras tanto" : undefined}
          abierto={numerosAbierto && pasos.numeros !== "pendiente"}
          resumen={
            pasos.numeros === "hecho" ? (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="tabular-nums">{estado.limitarNumeros === false ? "Atiende chats individuales" : `Solo contesta a ${formateados.join(", ")}`}</span>
                <button type="button" onClick={() => setEditandoNumeros(true)} className={`${ESTILOS_TOQUE.botonTexto} text-[13px]`}>
                  Cambiar
                </button>
              </span>
            ) : (
              "Los números a los que contestará tu asistente"
            )
          }
        >
          <ListaPermitidos estado={estado} prefijo={p.prefijo} poner={poner} titulo="oculto" alGuardar={() => setEditandoNumeros(false)} />
        </Paso>

        <Paso
          numero={4}
          titulo="Escanea el QR desde WhatsApp"
          estado={pasos.qr}
          abierto={pasos.qr === "ahora" || pasos.qr === "error"}
          resumen={
            pasos.qr === "hecho"
              ? "Móvil vinculado"
              : pasos.waha !== "hecho"
                ? "Cuando WAHA esté en marcha"
                : estado.limitarNumeros === false ? "Continúa con el código QR" : "Primero, los números permitidos"
          }
        >
          <CuerpoQr estado={estado} paso={pasos.qr} reintentar={arrancar} />
        </Paso>

        <Paso numero={5} titulo="Conectado" estado={pasos.conectado} palabra={pasos.conectado === "hecho" ? "Conectado" : undefined} abierto={pasos.conectado === "hecho"} resumen="Verás aquí el número vinculado" ultimo>
          <CuerpoConectado estado={estado} releer={releer} />
        </Paso>
      </ol>
    </section>
  );
}

// ─── Confirmaciones ──────────────────────────────────────────────────────────────────────────────

/** «Pasar a la vía oficial»: se confirma (desvincula el móvil y apaga WAHA en el CRM) y luego `despues`. */
export function pasarAOficial(despues: () => void): void {
  confirmar("¿Pasar a la vía oficial de Meta? Se desvincula el móvil y se apaga la conexión por QR.", {
    accion: {
      texto: "Pasar",
      hacer: () => {
        void accionModoPrueba("oficial").then((r) => {
          if (!r.ok) confirmar(r.error, { tono: "error" });
          else despues();
        });
      },
    },
  });
}

/** «Desvincular»: se confirma, cierra la sesión en el móvil y la borra de este ordenador. */
export function desvincular(despues?: () => void): void {
  confirmar("¿Desvincular el móvil? Para volver a conectarlo tendrás que escanear otra vez el QR.", {
    accion: {
      texto: "Desvincular",
      hacer: () => {
        void accionModoPrueba("desvincular").then((r) => {
          if (!r.ok) confirmar(r.error, { tono: "error" });
          else despues?.();
        });
      },
    },
  });
}

// ─── El aviso ────────────────────────────────────────────────────────────────────────────────────

/** El aviso honesto, en ámbar suave: antes de activar y en Ajustes. */
export function AvisoWaha(p: { className?: string; compacto?: boolean }): JSX.Element {
  return (
    <div className={`flex items-start gap-3 rounded-[12px] border border-atencion/30 bg-atencion/10 ${p.compacto ? "px-3.5 py-3" : "px-4 py-3.5"} ${p.className ?? ""}`}>
      <span aria-hidden className="mt-[7px] size-2 shrink-0 rounded-full bg-atencion" />
      <p className={`${p.compacto ? "text-[13px] leading-5" : "text-[15px] leading-6"} text-tinta text-pretty`}>{TEXTO_AVISO_WAHA}</p>
    </div>
  );
}

// ─── La lista de números permitidos ──────────────────────────────────────────────────────────────

/** «¿A qué números puede contestar tu asistente?»: al menos uno, con el formato del país del negocio. */
/** `titulo`: false, como etiqueta; "oculto", solo para lectores de pantalla (el paso ya lo dice). */
export function ListaPermitidos(p: { estado: EstadoConexionQr; prefijo: string; poner: (e: EstadoConexionQr) => void; alGuardar?: () => void; titulo?: boolean | "oculto"; mostrarFiltro?: boolean }): JSX.Element {
  const id = useId();
  const inicial = p.estado.permitidos.map((n) => formatoTelefono(n, p.prefijo));
  const [numeros, setNumeros] = useState<string[]>(inicial.length > 0 ? inicial : [""]);
  const [error, setError] = useState<{ texto: string; indice?: number } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [cambiandoFiltro, setCambiandoFiltro] = useState(false);
  const [avisoFiltro, setAvisoFiltro] = useState("");
  const limitado = p.estado.limitarNumeros !== false;
  const ejemplo = p.prefijo === "34" ? "612 345 678" : `+${p.prefijo} …`;

  const cambiarFiltro = async (limitar: boolean) => {
    setCambiandoFiltro(true);
    setAvisoFiltro("Guardando…");
    const r = await accionModoPrueba("limitar-numeros", { limitar });
    if (r.ok) p.poner(r.estado);
    setAvisoFiltro(r.ok ? "Guardado" : r.error);
    setCambiandoFiltro(false);
  };

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    setGuardado(false);
    const r = await accionModoPrueba("permitidos", { numeros });
    setGuardando(false);
    if (!r.ok) {
      const indice = r.campo?.startsWith("numeros.") ? Number(r.campo.slice("numeros.".length)) : undefined;
      setError({ texto: r.error, ...(indice !== undefined && Number.isInteger(indice) ? { indice } : {}) });
      return;
    }
    p.poner(r.estado);
    setNumeros(r.estado.permitidos.map((n) => formatoTelefono(n, p.prefijo)));
    setGuardado(true);
    p.alGuardar?.();
  };

  return (
    <form
      className="flex flex-col gap-3"
      noValidate
      aria-labelledby={`${id}-titulo`}
      onSubmit={(evento) => {
        evento.preventDefault();
        if (!guardando && !cambiandoFiltro) void guardar();
      }}
    >
      <div className="flex flex-col gap-1">
        <h3 id={`${id}-titulo`} className={p.titulo === "oculto" ? "sr-only" : p.titulo === false ? ESTILOS.etiqueta : "text-[16px] leading-6 font-medium text-tinta"}>
          ¿A qué números puede contestar tu asistente?
        </h3>
        {p.mostrarFiltro && (
          <div className="flex items-center justify-between gap-4">
            <span id={`${id}-filtro`} className="text-sm font-medium text-tinta">Limitar a números de prueba</span>
            <Interruptor marcado={limitado} cambiar={v => void cambiarFiltro(v)} idEtiqueta={`${id}-filtro`} describe={`${id}-alcance`}
              desactivado={guardando || cambiandoFiltro} />
          </div>
        )}
        <p id={`${id}-alcance`} className={ESTILOS.ayuda}>{limitado
          ? "El asistente solo atiende a los números de esta lista."
          : "Se atienden mensajes nuevos de chats individuales. La lista se conserva para cuando vuelvas a activar el filtro."}</p>
        {avisoFiltro && <p role="status" className={ESTILOS.ayuda}>{avisoFiltro}</p>}
      </div>
      <ul className="flex flex-col gap-2">
        {numeros.map((valor, i) => (
          <li key={i} className="flex items-center gap-2">
            <label htmlFor={`${id}-${i}`} className="sr-only">{`Número permitido ${i + 1}`}</label>
            <input
              id={`${id}-${i}`}
              type="tel"
              inputMode="tel"
              autoComplete="off"
              value={valor}
              placeholder={ejemplo}
              aria-invalid={error?.indice === i}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={(evento) => {
                const otro = [...numeros];
                otro[i] = evento.target.value;
                setNumeros(otro);
                setGuardado(false);
                if (error?.indice === i) setError(null);
              }}
              className={`${ESTILOS_TOQUE.campo} max-w-[260px] tabular-nums max-sm:max-w-none`}
            />
            {numeros.length > 1 && (
              <button
                type="button"
                aria-label={`Quitar el número ${i + 1}`}
                onClick={() => {
                  setNumeros(numeros.filter((_, j) => j !== i));
                  setGuardado(false);
                  setError(null);
                }}
                className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-secundario transition-colors duration-200 ease-out hover:bg-lienzo hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta max-lg:size-11"
              >
                <X aria-hidden className="size-4" strokeWidth={1.75} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {numeros.length < MAXIMO_PERMITIDOS && (
        <div>
          <button type="button" onClick={() => setNumeros([...numeros, ""])} className={`${ESTILOS_TOQUE.botonTexto} text-[13px]`}>
            <Plus aria-hidden className="size-3.5" strokeWidth={2} />
            Añadir otro número
          </button>
        </div>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className={ESTILOS.error}>
          {error.texto}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={guardando || cambiandoFiltro} className={ESTILOS_TOQUE.boton}>
          {guardando ? "Guardando…" : "Guardar"}
        </button>
        {guardado && (
          <span aria-live="polite" className="flex items-center gap-1.5 text-[13px] leading-[18px] text-ok-texto">
            <Check aria-hidden className="size-3.5" strokeWidth={2.5} />
            Guardado
          </span>
        )}
      </div>
    </form>
  );
}

// ─── Ajustes → Conexiones ────────────────────────────────────────────────────────────────────────

/** Solo un panel de este ordenador: lo que no sea http://localhost o 127.0.0.1 no se enlaza. */
function panelLocal(panel: string | undefined): string | null {
  if (!panel) return null;
  try {
    const url = new URL(panel);
    return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1") ? url.href : null;
  } catch {
    return null;
  }
}

function Dato(p: { nombre: string; children: ReactNode }): JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12px] leading-4 text-secundario">{p.nombre}</dt>
      <dd className="text-[14px] leading-5 text-tinta [overflow-wrap:anywhere]">{p.children}</dd>
    </div>
  );
}

/** Cómo está la conexión por QR, en una frase y su tono. */
function estadoEnUnaFrase(e: EstadoConexionQr): { texto: string; tono: "ok" | "atencion" | "error" } {
  const f = e.instalacion.fase;
  if (f === "sin-docker") return { texto: "Docker Desktop no está instalado", tono: "error" };
  if (f === "docker-parado") return { texto: "Docker Desktop está cerrado: ábrelo", tono: "error" };
  if (f === "instalando") return { texto: e.instalacion.paso?.trim() || "Arrancando WAHA…", tono: "atencion" };
  if (f === "error") return { texto: e.instalacion.error ?? "No se ha podido arrancar WAHA", tono: "error" };
  if (e.puente.fase === "conectado") return { texto: `Conectado: ${e.puente.numero ?? "móvil vinculado"}`, tono: "ok" };
  if (e.puente.fase === "qr") return { texto: "Esperando a que escanees el QR", tono: "atencion" };
  if (e.puente.fase === "conectando") return { texto: "Conectando con WhatsApp…", tono: "atencion" };
  if (e.puente.fase === "error") return { texto: e.puente.error ? `No conecta con WhatsApp: ${e.puente.error}` : "No conecta con WhatsApp", tono: "error" };
  return { texto: "WAHA parado", tono: "atencion" };
}

const PUNTO_TONO = { ok: "bg-ok", atencion: "bg-atencion", error: "bg-error" } as const;
const TEXTO_TONO = { ok: "text-ok-texto", atencion: "text-atencion-texto", error: "text-error-texto" } as const;

/**
 * El bloque de WAHA en Ajustes → Conexiones: el aviso, el estado (versión, motor y enlace a su panel),
 * «Desvincular», «Pasar a la vía oficial» y la lista de números permitidos.
 */
export function AjustesWaha(p: { prefijo: string; abrirPasos: () => void; alOficial: () => void; alCambiar?: () => void }): JSX.Element | null {
  // Se vigila cada 2 s mientras no está conectado (el estado cambia solo); conectado, basta con leer al entrar.
  const [vigilar, setVigilar] = useState(true);
  const { estado, poner, releer } = useModoPrueba(vigilar);
  const [guardandoPausa, guardarPausa] = useState(false);
  const [avisoPausa, avisarPausa] = useState("");
  const fasePuente = estado?.puente.fase;
  useEffect(() => {
    if (fasePuente !== undefined) setVigilar(fasePuente !== "conectado");
  }, [fasePuente]);
  if (!estado?.activo) return null;
  const frase = estadoEnUnaFrase(estado);
  const panel = panelLocal(estado.waha?.panel);
  const conectado = estado.puente.fase === "conectado";

  return (
    <section aria-labelledby="titulo-waha" className="flex flex-col gap-4 border-t border-linea pt-5">
      <div className="flex flex-col gap-1">
        <h3 id="titulo-waha" className="text-[14px] leading-5 font-medium text-tinta">
          Conexión por QR · WAHA
        </h3>
        <p className={ESTILOS.ayuda}>Tu WhatsApp está vinculado a WAHA como en WhatsApp Web.</p>
      </div>
      <AvisoWaha compacto />
      <p className={`flex items-start gap-2.5 text-[14px] leading-5 font-medium ${TEXTO_TONO[frase.tono]}`} aria-live="polite">
        <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${PUNTO_TONO[frase.tono]}`} />
        <span className="tabular-nums [overflow-wrap:anywhere]">{frase.texto}</span>
      </p>
      <dl className="grid grid-cols-3 gap-4 rounded-[10px] bg-lienzo px-4 py-3 max-sm:grid-cols-1 max-sm:gap-2.5">
        <Dato nombre="Versión">{estado.waha?.version ?? "—"}</Dato>
        <Dato nombre="Motor">{estado.waha?.motor ?? "—"}</Dato>
        <Dato nombre="Panel de WAHA">
          {panel ? (
            <a href={panel} target="_blank" rel="noopener noreferrer" className={`${ESTILOS_TOQUE.botonTexto} text-[14px]`}>
              Abrir
              <ExternalLink aria-hidden className="size-3.5" strokeWidth={1.75} />
            </a>
          ) : (
            <span className="text-secundario">Cuando WAHA esté en marcha</span>
          )}
        </Dato>
      </dl>
      <div className="grid gap-1.5 text-sm text-tinta">
        <label className="flex flex-wrap items-center justify-between gap-2 font-medium">
          Espera tras el último mensaje
          <select className="min-h-10 rounded-lg border border-linea bg-white px-3" value={estado.pausaSegundos ?? 4}
            disabled={guardandoPausa} onChange={async e => {
              guardarPausa(true);
              avisarPausa("Guardando…");
              const r = await accionModoPrueba("pausa",{segundos:Number(e.target.value)});
              if (r.ok) poner(r.estado);
              avisarPausa(r.ok ? "Guardado" : r.error);
              guardarPausa(false);
            }}>
            {[2,4,6,8].map(s=><option key={s} value={s}>{s} segundos</option>)}
          </select>
        </label>
        <p className={ESTILOS.ayuda}>El asistente agrupa los mensajes de cada cliente. Si llega otro antes de enviar, prepara una sola respuesta con todo el contexto.</p>
        <span role="status" className={ESTILOS.ayuda}>{avisoPausa}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {conectado ? (
          <button
            type="button"
            onClick={() =>
              desvincular(() => {
                void releer();
                p.alCambiar?.();
              })
            }
            className={`${ESTILOS_TOQUE.botonSecundario} h-8 px-3 text-[13px]`}
          >
            Desvincular
          </button>
        ) : (
          <button type="button" onClick={p.abrirPasos} className={`${ESTILOS_TOQUE.boton} h-8 px-3 text-[13px]`}>
            {faltaDocker(estado) ? "Ver qué hacer" : "Vincular el móvil"}
          </button>
        )}
        <button type="button" onClick={() => pasarAOficial(p.alOficial)} className={`${ESTILOS_TOQUE.botonSecundario} h-8 px-3 text-[13px]`}>
          Pasar a la vía oficial
        </button>
      </div>
      <div className="border-t border-linea pt-4">
        <ListaPermitidos estado={estado} prefijo={p.prefijo} poner={poner} titulo={false} mostrarFiltro />
      </div>
    </section>
  );
}
