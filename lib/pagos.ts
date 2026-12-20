import { z } from "zod";
import { normalizar } from "./vocabulario";

export const MAX_CUENTAS = 10;
export const monedasBanco = ["DOP", "USD", "EUR"] as const;
export const tiposCuenta = ["ahorro", "corriente"] as const;
export const tiposBinance = ["id", "correo", "telefono"] as const;
export const etiquetasBinance = { id: "Binance ID", correo: "Correo de Binance", telefono: "Teléfono de Binance" };
export const MAX_IMAGEN_PAGO = 240_000;
const imagen = z.string().max(MAX_IMAGEN_PAGO).regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/).optional();

const moneda = z.enum(monedasBanco);
const linea = z.string().trim().min(1).max(100).regex(/^[^\p{C}\p{Zl}\p{Zp}*_`~]+$/u);
const correo = z.email().max(200);
const enlacePaypal = z.url({ protocol: /^https$/ }).max(250).refine(texto => {
  if (!URL.canParse(texto)) return false;
  const url = new URL(texto);
  return !url.username && !url.password && !url.port && !url.search && !url.hash && (
    (/^(?:www\.)?paypal\.me$/.test(url.hostname) && /^\/[a-z\d]+\/?$/i.test(url.pathname)) ||
    (/^(?:www\.)?paypal\.com$/.test(url.hostname) && /^\/paypalme\/[a-z\d]+\/?$/i.test(url.pathname))
  );
}, "Usa un enlace de perfil PayPal.Me válido.");

const cuenta = z.object({
  id: z.uuid(), banco: linea, numero: z.string().trim().regex(/^[0-9][0-9 -]{2,38}[0-9]$/),
  titular: linea, tipo: z.enum(tiposCuenta), moneda, activa: z.boolean(), preferida: z.boolean(), imagen,
});
const paypal = z.object({
  activa: z.boolean(), correo: z.union([z.literal(""), correo]),
  enlace: z.union([z.literal(""), enlacePaypal]), imagen,
}).refine(p => !p.activa || p.correo || p.enlace, "Indica el correo o el enlace de PayPal antes de activarlo.");
const binance = z.object({
  activa: z.boolean(), tipo: z.enum(tiposBinance), identificador: z.string().trim().max(200), imagen,
}).refine(b => b.identificador
  ? b.tipo === "correo" ? correo.safeParse(b.identificador).success
    : b.tipo === "id" ? /^\d{4,20}$/.test(b.identificador)
      : /^\+[1-9]\d{6,14}$/.test(b.identificador)
  : !b.activa, "Revisa el dato de Binance Pay. Si usas el teléfono, incluye el código de país.");

export const esquemaPagos = z.object({
  cuentas: z.array(cuenta).max(MAX_CUENTAS),
  paypal,
  binance,
}).superRefine(({ cuentas }, ctx) => {
  const ids = new Set<string>();
  const preferidas = new Set<string>();
  for (const c of cuentas) {
    if (ids.has(c.id)) ctx.addIssue({ code: "custom", message: "Hay una cuenta duplicada en la lista." });
    ids.add(c.id);
    if (!c.preferida) continue;
    if (!c.activa || preferidas.has(c.moneda)) {
      ctx.addIssue({ code: "custom", message: "Solo puedes marcar una cuenta activa como preferida por moneda." });
    }
    preferidas.add(c.moneda);
  }
});

export type AjustesPagos = z.infer<typeof esquemaPagos>;
export type CuentaBancaria = z.infer<typeof cuenta>;
export const PAGOS_VACIOS: AjustesPagos = {
  cuentas: [], paypal: { activa: false, correo: "", enlace: "" },
  binance: { activa: false, tipo: "id", identificador: "" },
};

export const consultaPagos = z.object({
  metodo: z.enum(["opciones", "banco", "paypal", "binance"]),
  banco: z.string().trim().min(1).max(100).optional(),
  moneda: moneda.optional(),
  tipo: z.enum(tiposCuenta).optional(),
  todas: z.boolean().optional(),
  preferida: z.boolean().optional(),
});
export type ConsultaPago = z.infer<typeof consultaPagos>;

export const CABECERA_PAGO = "Datos para pagar";
export const CABECERA_PAGO_WHATSAPP = "💳 *DATOS PARA PAGAR*";
export function formatoPagoWhatsApp(texto: string): string {
  if (!texto.startsWith(CABECERA_PAGO + "\n")) return texto;
  const [, introduccion, ...datos] = texto.split("\n");
  const etiqueta = /^(Cuenta|Titular|Tipo|Moneda|Correo|Enlace|Binance ID|Correo de Binance|Teléfono de Binance): /;
  return [CABECERA_PAGO_WHATSAPP, `_${introduccion}_`, "",
    ...datos.map(linea => linea.replace(etiqueta, "*$1:* "))].join("\n");
}
export function mencionaPagoReal(texto: string): boolean {
  return /\b(?:voucher|comprobante|ya (?:transferi|deposite|pague)|valid(?:ar|en|a) (?:el|mi|este) pago|confirm(?:ar|a) (?:el|mi|este) pago)\b/.test(normalizar(texto));
}
const monedaVisible = { DOP: "DOP (RD$)", USD: "USD", EUR: "EUR" };
const sinMetodo = "Por ahora no tengo ese medio de pago disponible.";
const ordenar = (a: CuentaBancaria, b: CuentaBancaria) => a.moneda.localeCompare(b.moneda) || Number(b.preferida) - Number(a.preferida) || a.banco.localeCompare(b.banco, "es");
const claveBanco = (texto: string) => normalizar(texto).replace(/^banco\s+/, "").replace(/[^\p{L}\d]+/gu, " ").trim();

export function responderPagos(pagos: AjustesPagos, consulta: ConsultaPago, adjuntar?: (nombre: string, imagen: string) => void): string {
  const cuentas = pagos.cuentas.filter(c => c.activa && (!consulta.moneda || c.moneda === consulta.moneda) &&
    (!consulta.tipo || c.tipo === consulta.tipo)).sort(ordenar);
  const ficha = (introduccion: string, datos: string[]) => [`${CABECERA_PAGO}\n${introduccion}`, ...datos].join("\n");
  if (consulta.metodo === "paypal") {
    const { activa, correo, enlace } = pagos.paypal;
    if (activa && pagos.paypal.imagen) adjuntar?.("PayPal", pagos.paypal.imagen);
    return activa ? ficha(correo ? "Puedes enviar el importe acordado a nuestra cuenta de PayPal." : "Puedes enviar el importe acordado mediante nuestro enlace de PayPal.", [correo && `Correo: ${correo}`, enlace && `Enlace: ${enlace}`].filter(Boolean)) : sinMetodo;
  }
  if (consulta.metodo === "binance") {
    const { activa, tipo, identificador } = pagos.binance;
    if (activa && pagos.binance.imagen) adjuntar?.("Binance Pay", pagos.binance.imagen);
    return activa ? ficha("Puedes enviar el importe acordado a nuestra cuenta de Binance Pay.", [`${etiquetasBinance[tipo]}: ${identificador}`]) : sinMetodo;
  }
  if (consulta.metodo === "opciones") {
    const opciones = [cuentas.length && `transferencia bancaria (${[...new Set(cuentas.map(c => c.banco))].join(", ")})`,
      pagos.paypal.activa && "PayPal", pagos.binance.activa && "Binance Pay"].filter(Boolean);
    return opciones.length ? `Puedes pagar por ${opciones.join(" · ")}. ¿Cuál prefieres?` : "El equipo puede indicarte cómo pagar.";
  }
  const banco = consulta.banco && claveBanco(consulta.banco);
  const elegibles = banco ? cuentas.filter(c => claveBanco(c.banco) === banco) : cuentas;
  if (!elegibles.length) return banco && cuentas.length
    ? `No tengo una cuenta activa en ese banco para esta consulta. Tengo cuentas en ${[...new Set(cuentas.map(c => c.banco))].join(", ")}. ¿Cuál prefieres?`
    : sinMetodo;
  const preferida = (consulta.preferida || banco) && new Set(elegibles.map(c => c.moneda)).size === 1
    ? elegibles.find(c => c.preferida) : undefined;
  const publicar = consulta.todas ? elegibles : preferida ? [preferida]
    : elegibles.length === 1 || (consulta.tipo && elegibles.every(c => c.banco === elegibles[0].banco && c.moneda === elegibles[0].moneda)) ? elegibles : [];
  if (publicar.length) return ficha(publicar.length === 1
    ? "Puedes transferir el importe acordado a esta cuenta bancaria."
    : "Puedes transferir el importe acordado a cualquiera de estas cuentas bancarias.", publicar.map(c => {
    if (c.imagen) adjuntar?.(`${c.banco} · ${c.moneda} · termina en ${c.numero.replace(/\D/g, "").slice(-4)}`, c.imagen);
    return [c.banco, `Cuenta: ${c.numero}`, `Titular: ${c.titular}`, `Tipo: ${c.tipo === "ahorro" ? "Ahorros" : "Corriente"}`, `Moneda: ${monedaVisible[c.moneda]}`].join("\n");
  }));
  const bancos = [...new Set(elegibles.map(c => c.banco))];
  const monedas = [...new Set(elegibles.map(c => monedaVisible[c.moneda]))];
  if (bancos.length === 1 && monedas.length === 1) {
    return `Tengo varias cuentas en ${bancos[0]} en ${monedas[0]}. ¿Quieres una cuenta de ahorros, una corriente o ver todas?`;
  }
  if (banco || consulta.preferida || bancos.length === 1) {
    const destino = bancos.length === 1 ? ` en ${bancos[0]}` : "";
    return `Las monedas disponibles${destino} son ${monedas.join(", ")}. ¿En qué moneda quieres transferir?`;
  }
  return `Tengo cuentas en ${bancos.join(", ")}. ¿De qué banco prefieres la cuenta?`;
}

export function detectarConsultaPagos(texto: string, anterior: string, pagos: AjustesPagos): ConsultaPago | undefined {
  const t = normalizar(texto).replace(/[^\p{L}\d$]+/gu, " ").trim();
  if (!t || mencionaPagoReal(texto)) return;
  const paypal = /\bpaypal\b/.test(t);
  const binance = /\bbinance(?: pay)?\b/.test(t);
  const bancos = [...pagos.cuentas].sort((a, b) => b.banco.length - a.banco.length).map(c => claveBanco(c.banco));
  const banco = bancos.find(b => b && ` ${t} `.includes(` ${b} `));
  const moneda = /\b(?:usd|dolares)\b/.test(t) ? "USD" : /\b(?:dop|pesos)\b|rd\$/.test(t) ? "DOP" : /\b(?:eur|euros)\b/.test(t) ? "EUR" : undefined;
  const todas = /\b(?:todas|todos|lista|listado)\b/.test(t);
  const preferida = /\b(?:preferida|principal|cualquier[ao]?|me da igual|la que sea)\b/.test(t);
  const bancaria = /\b(?:transferencia|transferir(?:te|les?)?|deposit(?:o|ar(?:te|les?)?)|cuentas? (?:de banco|bancarias?))\b/.test(t);
  const pregunta = /[?¿]/.test(texto) || /\b(?:tienen|tienes|aceptan|aceptas|pasa(?:me)?|manda(?:me)?|envia(?:me)?|dime|comparte|dame|como|donde|cual(?:es)?|puedo|datos|enlace|numero)\b/.test(t);
  const opciones = /\b(?:formas|medios|metodos|opciones) (?:de|para) pag[oa]r?\b|\b(?:como|donde) (?:les |te )?(?:puedo )?pagar(?:les|te)?\b/.test(t);
  const siguiendo = /\b(?:Tengo cuentas en |Tengo varias cuentas en |Las monedas disponibles|Puedes pagar por )/.test(anterior);
  const nombreAnterior = anterior.match(/\b(?:Las monedas disponibles en (.+?) son |Tengo varias cuentas en (.+?) en )/);
  const bancoAnterior = nombreAnterior ? claveBanco(nombreAnterior[1] || nombreAnterior[2]) : undefined;
  if (opciones || (paypal && binance && pregunta)) return { metodo: "opciones" };
  if ((paypal || binance) && (pregunta || siguiendo || /^(?:por )?(?:paypal|binance(?: pay)?)$/.test(t))) {
    return { metodo: paypal ? "paypal" : "binance" };
  }
  const tipo = /\b(?:ahorro|ahorros)\b/.test(t) ? "ahorro" : /\bcorriente\b/.test(t) ? "corriente" : undefined;
  const pideCuenta = /\b(?:que cuentas|cuales (?:son )?(?:las |sus )?cuentas|(?:pasa(?:me)?|manda(?:me)?|envia(?:me)?|dame) (?:una |la |tu |su )?cuentas?)\b/.test(t);
  if (pideCuenta || (pregunta && (bancaria || /\bcuentas?\b/.test(t) && (banco || todas || preferida || /\bpago\b/.test(t)))) ||
      (siguiendo && (bancaria || banco || moneda || todas || preferida || tipo)) || (bancaria && (banco || todas))) {
    return { metodo: "banco", banco: banco || (siguiendo ? bancoAnterior : undefined), moneda, todas, preferida, tipo };
  }
}
