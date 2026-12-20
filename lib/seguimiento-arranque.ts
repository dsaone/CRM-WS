import { buzon } from "./buzon";
import { configuracionParaPintar } from "./configuracion-servidor";
import { logError } from "./log";
import { ejecutarSeguimiento } from "./seguimiento-db";
import { ejecutarAvisoPago } from "./avisos-pago";

const estado = globalThis as typeof globalThis & { __relojSeguimiento?: ReturnType<typeof setInterval> };
export function arrancarSeguimiento() {
  if (estado.__relojSeguimiento) return;
  estado.__relojSeguimiento = setInterval(() => {
    void buzon.cuandoLibre(async () => {
      if (await ejecutarAvisoPago()) return;
      if ((await configuracionParaPintar()).sistema.asistente.activo) await ejecutarSeguimiento();
    }).catch(e => logError("al enviar el seguimiento programado", e));
  }, 5000);
  estado.__relojSeguimiento.unref();
}
