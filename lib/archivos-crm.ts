import { createHmac, timingSafeEqual } from "node:crypto";
import type { Foto } from "./tienda-db";

export const MAX_FOTO = 2_500_000;
export const MAX_AUDIO = 8_000_000;
export const ES_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function prepararArchivo(bytes: Buffer, tipo: string): Foto | null {
  const mime = tipo.split(";")[0].trim().toLowerCase();
  if (!bytes.length || bytes.length > (mime.startsWith("audio/") ? MAX_AUDIO : MAX_FOTO)) return null;
  const s = bytes.toString("ascii", 0, 12);
  const firma = bytes.subarray(0,8).toString("hex");
  const valido = mime === "image/jpeg" ? firma.startsWith("ffd8ff") :
    mime === "image/png" ? firma === "89504e470d0a1a0a" :
    mime === "image/webp" ? s.startsWith("RIFF") && s.slice(8) === "WEBP" :
    ["audio/ogg", "audio/opus"].includes(mime) ? s.startsWith("OggS") :
    mime === "audio/webm" ? firma.startsWith("1a45dfa3") :
    ["audio/mp4", "audio/x-m4a", "audio/m4a"].includes(mime) ? s.slice(4,8) === "ftyp" :
    ["audio/wav", "audio/x-wav"].includes(mime) ? s.startsWith("RIFF") && s.slice(8) === "WAVE" :
    ["audio/mpeg", "audio/mp3"].includes(mime) ? s.startsWith("ID3") || (bytes[0] === 255 && (bytes[1] & 224) === 224) : false;
  return valido ? { mime, datos: bytes.toString("base64") } : null;
}

const firmar = (id: string, exp: string, clave: string) => createHmac("sha256", clave).update("foto-articulo:" + id + ":" + exp).digest("hex");
export function urlFotoArticulo(id: string): string | null {
  const dominio = process.env.CRM_DOMINIO;
  const clave = process.env.WAHA_API_KEY;
  if (!dominio || !clave || !ES_ID.test(id)) return null;
  const exp = String(Math.floor(Date.now() / 1000) + 300);
  return `https://${dominio}/api/foto-articulo?id=${id}&exp=${exp}&firma=${firmar(id, exp, clave)}`;
}

export function firmaFotoValida(id: string, exp: string, firma: string): boolean {
  const clave = process.env.WAHA_API_KEY;
  const ahora = Math.floor(Date.now() / 1000);
  if (!clave || !ES_ID.test(id) || !/^\d{10}$/.test(exp) || !/^[a-f0-9]{64}$/.test(firma) ||
      Number(exp) <= ahora || Number(exp) > ahora + 300) return false;
  return timingSafeEqual(Buffer.from(firma, "hex"), Buffer.from(firmar(id, exp, clave), "hex"));
}

export function respuestaArchivo(archivo: Foto): Response {
  return new Response(new Uint8Array(Buffer.from(archivo.datos, "base64")), {
    headers: {
      "Content-Type": archivo.mime, "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'",
    },
  });
}
