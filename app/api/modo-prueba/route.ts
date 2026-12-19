import type { ErrorApi } from "@/lib/api-tipos";
import { cambioDeSistema } from "@/lib/cambio-sistema";
import { telefonoComercial } from "@/lib/configuracion";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";
import { log, logError } from "@/lib/log";
import { wahaGestionada, activarModoPrueba, borrarModoPrueba, guardarLimiteNumeros, guardarPermitidos, guardarPausa, leerModoPrueba } from "@/lib/modo-prueba";
import { consultarInstalacion, consultarPuente, desvincularPuente, prepararModoPrueba, quitarWaha } from "@/lib/modo-prueba-puente";
import { enmascararVinculado, estaPermitido, revisarPermitidos, TEXTO_ACEPTO_WAHA, type EstadoModoPrueba } from "@/lib/modo-prueba-reglas";
import { abrirTunel, cerrarTunel, modoServidor, tokenNgrok } from "@/lib/tunel";

// El «modo prueba» (WhatsApp vinculado con un QR por WAHA, no la vía oficial): elegirlo, arrancar
// WAHA («preparar»), la lista de números permitidos, desvincular el móvil y volver a la vía oficial
// (que para y quita el contenedor de WAHA). En Dokploy el proxy valida la sesión. En local solo
// contesta a quien llama a este ordenador por su nombre (además de proxy.ts).

export const dynamic = "force-dynamic";

const ACCIONES = ["activar", "preparar", "permitidos", "limitar-numeros", "pausa", "desvincular", "oficial"] as const;
type Accion = (typeof ACCIONES)[number];

const SOLO_LOCAL = "WhatsApp por QR (WAHA) solo funciona con el CRM abierto en este ordenador";
const LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function errorApi(status: number, error: string, extra: Omit<ErrorApi, "ok" | "error"> = {}): Response {
  return Response.json({ ok: false, error, ...extra } satisfies ErrorApi, { status });
}

/** null si se puede usar; si no, la respuesta que lo niega. */
function negar(request: Request): Response | null {
  // proxy.ts ya exige dominio, sesión y origen para las escrituras.
  if (modoServidor()) return wahaGestionada() ? null : errorApi(404, SOLO_LOCAL);
  const host = (request.headers.get("host") ?? "").split(",")[0].trim().replace(/:\d+$/, "").toLowerCase();
  const reenviado = request.headers.get("x-forwarded-host");
  if (!LOCALES.has(host) || (reenviado && !LOCALES.has(reenviado.split(",")[0].trim().replace(/:\d+$/, "").toLowerCase()))) return errorApi(404, SOLO_LOCAL);
  return null;
}

/** Lo que se cuenta al navegador: el móvil vinculado, tapado; nunca el secreto ni la clave de WAHA. */
async function estado(): Promise<EstadoModoPrueba> {
  const config = leerModoPrueba();
  const pintar = await configuracionParaPintar();
  const prefijo = pintar.regional.prefijo;
  const [puente, { instalacion, waha }] = await Promise.all([
    config ? consultarPuente() : Promise.resolve({ fase: "parado" as const, qr: null, numero: null, error: null }),
    consultarInstalacion(),
  ]);
  const aviso = telefonoComercial(pintar.sistema, process.env.TELEFONO_COMERCIAL, prefijo);
  return {
    ok: true,
    activo: config !== null,
    gestionada: wahaGestionada(),
    instalacion,
    waha,
    puente: { ...puente, numero: puente.numero ? enmascararVinculado(puente.numero, prefijo) : null },
    permitidos: config?.permitidos ?? [],
    limitarNumeros: config?.limitarNumeros !== false,
    pausaSegundos: config?.pausaSegundos ?? 4,
    avisoPermitido: aviso ? estaPermitido(aviso, config?.permitidos ?? []) : null,
  };
}

export async function GET(request: Request) {
  const negado = negar(request);
  if (negado) return negado;
  return Response.json(await estado());
}

export async function POST(request: Request) {
  const negado = negar(request);
  if (negado) return negado;
  const cuerpo = (await request.json().catch(() => undefined)) as { accion?: unknown; acepto?: unknown; numeros?: unknown; limitar?: unknown; segundos?: unknown } | null | undefined;
  if (cuerpo === undefined || typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) return errorApi(400, "No se ha entendido la petición");
  if (typeof cuerpo.accion !== "string" || !(ACCIONES as readonly string[]).includes(cuerpo.accion)) return errorApi(400, "No se ha entendido la petición");
  const accion = cuerpo.accion as Accion;

  try {
    if (accion === "activar") {
      if (cuerpo.acepto !== true) return errorApi(400, `Marca «${TEXTO_ACEPTO_WAHA}» para seguir`, { campo: "acepto" });
      activarModoPrueba();
      if (wahaGestionada()) prepararModoPrueba();
      // Con WAHA no hay túnel: si estaba abierto para Meta, se cierra.
      await cerrarTunel();
      log("WhatsApp por QR (WAHA) elegido: no es la vía oficial");
    } else if (!leerModoPrueba()) {
      return errorApi(409, "Primero elige WhatsApp por QR (WAHA)");
    } else if (accion === "preparar") {
      prepararModoPrueba();
    } else if (accion === "pausa") {
      if (typeof cuerpo.segundos !== "number" || ![2,4,6,8].includes(cuerpo.segundos)) return errorApi(400, "Elige 2, 4, 6 u 8 segundos");
      guardarPausa(cuerpo.segundos);
    } else if (accion === "limitar-numeros") {
      if (typeof cuerpo.limitar !== "boolean") return errorApi(400, "Elige si quieres limitar las respuestas a la lista");
      guardarLimiteNumeros(cuerpo.limitar);
    } else if (accion === "permitidos") {
      const { regional } = await configuracionParaPintar();
      const revisados = revisarPermitidos(cuerpo.numeros, regional.prefijo);
      if ("error" in revisados) return errorApi(400, revisados.error, { campo: revisados.indice !== undefined ? `numeros.${revisados.indice}` : "numeros" });
      guardarPermitidos(revisados.numeros);
    } else if (accion === "desvincular") {
      await desvincularPuente();
      log("WhatsApp por QR (WAHA): móvil desvinculado y su sesión de WAHA borrada");
    } else {
      await desvincularPuente();
      await quitarWaha();
      borrarModoPrueba();
      log("Vuelta a la vía oficial: WAHA parado y la conexión por QR apagada");
      // Como al arrancar en la vía oficial: con clave de ngrok, el túnel vuelve (sin esperarlo).
      if (tokenNgrok()) void abrirTunel().catch(() => undefined);
    }
  } catch (error) {
    logError(`con WhatsApp por QR (WAHA) (${accion})`, error);
    return errorApi(500, "No se ha podido hacer. Vuelve a intentarlo en un momento.");
  }
  cambioDeSistema();
  return Response.json(await estado());
}
