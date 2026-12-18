import { destinoModoPrueba } from "./modo-prueba";

export type Actividad = "abrir" | "typing" | "recording" | "paused";

async function puente(ruta: "actividad" | "voz" | "imagen", datos: object) {
  const d = destinoModoPrueba();
  if (!d) throw new Error("WAHA no está activo");
  const r = await fetch(d.base + "/" + ruta, {
    method: "POST", headers: { Authorization: "Bearer " + d.token, "Content-Type": "application/json" },
    body: JSON.stringify(datos), signal: AbortSignal.timeout(ruta === "actividad" ? 6500 : 35000),
  });
  if (!r.ok) throw new Error("No se pudo completar la operación de WAHA");
  return r;
}

export async function actividad(telefono: string, estado: Actividad, turno: string, ids: string[] = []) {
  await puente("actividad", {telefono, estado, turno, ids}).catch(() => undefined);
}

export function escribiendo(telefono: string, turno: string, ids: string[], signal: AbortSignal) {
  // El cierre del turno espera la última señal en curso, también si se cancela.
  let cierre: Promise<void> | undefined;
  let pendiente = actividad(telefono, "typing", turno, ids);
  const reloj = setInterval(() => {
    pendiente = pendiente.then(() => cierre ? undefined : actividad(telefono, "typing", turno));
  }, 6000);
  const parar = () => {
    if (!cierre) {
      clearInterval(reloj);
      signal.removeEventListener("abort", parar);
      cierre = pendiente.then(() => actividad(telefono, "paused", turno));
    }
    return cierre;
  };
  if (signal.aborted) parar();
  else signal.addEventListener("abort", parar, {once:true});
  return parar;
}

export async function enviarImagen(telefono: string, archivo: { mime: string; url?: string; datos?: string }, caption: string) {
  const r = await puente("imagen", { telefono, ...archivo, caption });
  const { id } = await r.json();
  if (typeof id !== "string" || !id) throw new Error("Sin confirmación de imagen");
  return id as string;
}

export async function enviarVoz(telefono: string, datos: string, mime: string) {
  const r = await puente("voz", {telefono, datos, mime});
  const {id} = await r.json();
  if (typeof id !== "string" || !id) throw new Error("Sin confirmación de voz");
  return id;
}
