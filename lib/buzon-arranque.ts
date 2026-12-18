import { buzon, type Procesador } from "./buzon";
import { logError } from "./log";
import { destinoModoPrueba, leerModoPrueba, modoWhatsApp } from "./modo-prueba";
import { estaPermitido } from "./modo-prueba-reglas";
import { procesarLote } from "./proceso";

const procesarRecuperado: Procesador = async (lote, ejecucion) => {
  const porQr = lote.mensajes[0].wamid.startsWith("wamid.prueba.");
  if (porQr !== (modoWhatsApp() === "prueba")) throw new Error("El turno espera su conexión original de WhatsApp");
  if (porQr) {
    if (!estaPermitido(lote.telefono, leerModoPrueba()?.permitidos ?? [])) {
      await buzon.empezarEnvio(ejecucion, lote);
      return;
    }
    const destino = destinoModoPrueba();
    if (!destino) throw new Error("El turno espera la conexión de WAHA");
    const r = await fetch(destino.base + "/recuperar", {
      method: "POST",
      headers: { Authorization: "Bearer " + destino.token, "Content-Type": "application/json" },
      body: JSON.stringify({ telefono: lote.telefono, mensajes: lote.mensajes.flatMap(m => m.waha ? [m.waha] : []) }),
      signal: AbortSignal.any([ejecucion.controlador.signal, AbortSignal.timeout(5000)]),
    });
    if (!r.ok) throw new Error("El turno espera su sesión de WAHA");
  }
  await procesarLote(lote, ejecucion);
};

export function recuperarBuzon(): void {
  void buzon.recuperar(procesarRecuperado).catch(error => {
    logError("al recuperar los turnos pendientes", error);
    setTimeout(recuperarBuzon, 15_000).unref();
  });
}
