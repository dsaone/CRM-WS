import type { Mensaje } from "./tipos";
import { normalizar } from "./vocabulario";

const DESCRIPCION = "[Descripción automática de la imagen:";
const VENTANA_MS = 3 * 60_000;

function declaraComprobante(texto: string): boolean {
  const t = normalizar(texto).replace(/^[^a-z]+|[^a-z]+$/g, "");
  return /^(?:(?:mi|el) )?(?:comprobante|voucher|recibo de pago)$/.test(t) ||
    /(?:^|[.!?]\s+)(?:(?:hola|listo|buenas)[,!. ]+)?(?:ya (?:pague|transferi|deposite)|(?:aqui (?:esta|tienes)|adjunto|(?:te )?(?:envio|mando|paso|envie|mande)) (?:el |mi |un )?(?:comprobante|voucher|recibo de pago))\b/.test(t);
}

function pareceComprobante(texto: string): boolean {
  const t = normalizar(texto);
  return !/\b(?:parece|posible|podria|ejemplo|simulad[oa]|no (?:es|se ve))\b/.test(t) &&
    /\b(?:comprobante|voucher|recibo) (?:bancario|de (?:pago|transferencia|deposito))\b/.test(t) &&
    /\b(?:importe|monto|rd\$|referencia|transaccion|operacion)\b/.test(t);
}

function foto(m: Mensaje) {
  return m.de === "cliente" && m.adjunto?.mime.startsWith("image/") === true;
}

export function detectarComprobantes(turno: Mensaje[], historial: Mensaje[]): string[] {
  const ids = new Set(turno.map(m => m.id));
  const imagenes = turno.filter(foto);
  const inicio = historial.findIndex(m => ids.has(m.id));
  const anterior = inicio > 0 ? historial.slice(0, inicio).findLast(m => m.de === "cliente") : undefined;
  const conectado = anterior?.de === "cliente" && turno[0] && turno[0].ts >= anterior.ts &&
    turno[0].ts - anterior.ts <= VENTANA_MS ? anterior : undefined;
  const textos = turno.filter(m => !foto(m) && m.de === "cliente" && !m.texto.includes(DESCRIPCION));
  const declaracion = textos.some(m => declaraComprobante(m.texto));
  const confirmados = imagenes.filter(m => {
    const [caption, descripcion = ""] = m.texto.split(DESCRIPCION, 2);
    return declaraComprobante(caption) || pareceComprobante(descripcion);
  });
  if (imagenes.length === 1 && (declaracion || (conectado && !foto(conectado) && declaraComprobante(conectado.texto)))) return [imagenes[0].id];
  if (!imagenes.length && declaracion && conectado && foto(conectado)) return [conectado.id];
  return confirmados.map(m => m.id);
}
