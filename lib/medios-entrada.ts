import { prepararArchivo } from "./archivos-crm";
import { descargarMedia } from "./whatsapp";

const cache = new Map<string, ReturnType<typeof descargarMedia>>();
export function bajarMedio(mediaId: string) {
  const previo = cache.get(mediaId);
  if (previo) return previo;
  const actual = descargarMedia(mediaId);
  cache.set(mediaId, actual);
  if (cache.size > 12) cache.delete(cache.keys().next().value!);
  actual.catch(() => cache.delete(mediaId));
  setTimeout(() => { if (cache.get(mediaId) === actual) cache.delete(mediaId); }, 60_000).unref?.();
  return actual;
}

export async function recibirArchivo(mediaId: string) {
  const { datos, mime } = await bajarMedio(mediaId);
  return prepararArchivo(Buffer.from(datos), mime);
}
