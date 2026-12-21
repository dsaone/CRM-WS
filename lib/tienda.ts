import { camposDeCategoria, type TipoCatalogo } from "./ficha-catalogo";

export const camposAtencionServicio = {
  incluye: "Qué incluye y opciones",
  requisitos: "Requisitos del cliente",
  entrega: "Cómo se presta, entrega o activa",
  cierre: "Pregunta de cierre",
} as const;
export type FichaAtencion = Partial<Record<keyof typeof camposAtencionServicio, string>>;

export const guiasProducto: Record<string, string> = {
  computadoras: "Si ya conoces el uso, traduce las especificaciones a una ventaja comprobada para ese uso. Ante una consulta por un equipo concreto, da primero disponibilidad, precio y un beneficio. Pregunta por programas, presupuesto o uso solo si la respuesta ayuda a decidir. Confirma estado y color desde la ficha cuando sean relevantes.",
  celulares: "Para un celular concreto, indica disponibilidad, precio y una ventaja comprobada. Usa capacidad, estado y color de la variante exacta. Si el cliente aún está eligiendo, pregunta qué prioriza entre cámara, batería o presupuesto, una sola cosa a la vez. Cuando ya haya elegido modelo, avanza a la variante disponible o al siguiente paso de compra.",
};

export interface Articulo {
  id: string;
  sku: string;
  nombre: string;
  categoria: string;
  descripcion: string;
  precio: number;
  stock: number;
  fotoId: string | null;
  fotosIds?: string[];
  tipoCatalogo?: TipoCatalogo;
  especificaciones?: Record<string, string>;
  fichaAtencion?: FichaAtencion;
  descuentoPorcentaje?: number;
  entregaEstimada?: string;
}
export interface ArticuloInventario extends Articulo {
  visible: boolean;
  valorStock: number;
  vendidos: number;
  ingresos: number;
  costoVendido: number;
  invertido: number;
}
export interface Inventario {
  articulos: ArticuloInventario[];
  totales: { stock: number; vendidos: number; valorStock: number; ingresos: number; costoVendido: number; invertido: number };
}
export const importeTienda = (centavos: number) =>
  new Intl.NumberFormat("es-DO", { style: "currency", currency: "DOP", currencyDisplay: "symbol" }).format(centavos / 100);

/** Calcula el precio de referencia tachado a partir del precio de venta y el descuento porcentual (1-95 %). */
export function precioReferenciaArticulo(precio: number, descuentoPorcentaje?: number): number | null {
  const d = Math.trunc(Number(descuentoPorcentaje ?? 0));
  if (precio <= 0 || d <= 0 || d > 95) return null;
  return Math.round(precio / (1 - d / 100));
}

export const MAX_FOTOS_ARTICULO = 6;
export const MAX_BYTES_GALERIA = 4_500_000;
export const esArticuloDemo = (a: Pick<Articulo, "sku">) => a.sku.startsWith("DEMO-");
export const disponibleArticulo = (a: Articulo) => a.tipoCatalogo === "servicio" || a.stock > 0;
export const detalleArticulo = (a: Articulo) => [a.descripcion, ...resumenEspecificaciones(a)].filter(Boolean).join("\n");
export function resumenEspecificaciones(a: Articulo): string[] {
  const campos = camposDeCategoria(a.categoria);
  return Object.entries(campos).flatMap(([k, nombre]) => a.especificaciones?.[k] ? [nombre + ": " + a.especificaciones[k]] : []);
}

export const consultaDeTienda = (negocio: string) => "Hola " + negocio.trim() + ", quisiera información sobre el catálogo.";

export function consultaDeArticulo({ nombre, sku }: Pick<Articulo, "nombre" | "sku">): string {
  return "Hola, me interesa " + nombre.replace(/\s+/g, " ") + ".\nSKU del catálogo: " + sku.replace(/[\r\n]+/g, " ");
}

export function skuDeConsultaCatalogo(texto: string): string | undefined {
  return /^SKU del catálogo:[ \t]*([^\r\n]{1,48})[ \t]*$/imu.exec(texto)?.[1].trim().toUpperCase();
}

export function coincideSku(a: Pick<Articulo, "sku">, sku: string): boolean {
  return a.sku.replace(/[\r\n]+/g, " ").toUpperCase() === sku.trim().toUpperCase();
}

/** Resuelve el mensaje que abre la ficha. Una pregunta añadida sigue el flujo del modelo. */
export function respuestaConsultaDeArticulo(a: Articulo, texto: string): string | undefined {
  const reducir = (s: string) => s.replace(/\s+/g, " ").trim();
  if (reducir(texto) !== reducir(consultaDeArticulo(a))) return;
  const ficha = a.nombre;
  if (esArticuloDemo(a)) {
    return ficha + " (SKU " + a.sku + ") figura a " + importeTienda(a.precio) + " con " + a.stock + " unidades simuladas. Es un producto de demostración.";
  }
  if (a.tipoCatalogo === "servicio") return `¡Hola! El servicio de ${ficha} cuesta ${importeTienda(a.precio)}. ¿Quieres que te cuente qué incluye?`;
  if (!disponibleArticulo(a)) return `¡Hola! La ${ficha} se nos agotó por ahora. ¿Quieres que te muestre una opción parecida?`;
  const consulta = a.categoria === "Computadoras" ? "¿La buscas para estudiar, trabajar o para otro uso?"
    : a.categoria === "Celulares" ? "¿Qué te importa más en el celular: cámara, batería o almacenamiento?"
    : a.categoria === "Accesorios" ? "¿Con qué equipo lo quieres usar?" : "¿Quieres que te cuente más o prefieres coordinar la compra?";
  return `¡Hola! Sí, tenemos disponible ${ficha} por ${importeTienda(a.precio)}. ${consulta}`;
}

const turnoSimple = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[.!¿?¡,]+/g, " ").replace(/\s+/g, " ").trim();
export const descartaArticulo = (texto: string) => /^(?:no me interesa(?: (?:este|esta|ese|esa)(?: (?:equipo|computadora|laptop|celular))?)?|no me convence|no gracias|paso)(?: gracias)?$/.test(turnoSimple(texto));
export const terminaConsulta = (texto: string) => /^(?:ya no estoy buscando(?: nada)?|no quiero (?:seguir|comprar nada|ver mas opciones)|no me (?:interesa|interesan) (?:nada|mas opciones)|dej(?:a|alo|emoslo) (?:eso|asi))(?: gracias)?$/.test(turnoSimple(texto));

export const CIERRE_DOBLE_ALTERNATIVA = "¿Te queda mejor retirarla o prefieres que revisemos el envío?";

export function orientarUsoComputadora(a: Articulo, texto: string): string | undefined {
  if (a.categoria !== "Computadoras" || esArticuloDemo(a) || !disponibleArticulo(a)) return;
  const t = turnoSimple(texto);
  if (/^(?:(?:la (?:quiero|busco) )?para (?:mi )?(?:trabajo|trabajar|la oficina)|trabajo)$/.test(t)) {
    return "Para documentos, correo y navegación, esa te puede servir. Puedes trabajar con tus archivos en la nube sin llenar el equipo. " + CIERRE_DOBLE_ALTERNATIVA;
  }
  if (/^(?:(?:la (?:quiero|busco) )?para (?:estudiar|estudio|la escuela|la universidad|el colegio|tareas)|estudio)$/.test(t)) {
    return "Para tareas, documentos y clases en línea, te puede servir. " + CIERRE_DOBLE_ALTERNATIVA;
  }
}

export const urlFotoCatalogo = (articuloId: string, fotoId: string) =>
  "/api/catalogo/foto?articulo=" + encodeURIComponent(articuloId) + "&id=" + encodeURIComponent(fotoId);

const palabras = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
const ignorar = new Set("de la el las los un una para con que me mi en por y o del al quiero busco necesito tengo".split(" "));
const equivalencias: Record<string, string> = { pc: "computadora", laptop: "portatil", notebook: "portatil", celular: "telefono", movil: "telefono", smartphone: "telefono", colegio: "escuela", estudiantil: "escuela", estudiante: "escuela", clases: "escuela", computadoras: "computadora", telefonos: "telefono", celulares: "telefono" };
const terminos = (s: string): string[] => palabras(s).filter(t => !ignorar.has(t)).flatMap(t => {
  const base = Object.hasOwn(equivalencias, t) ? equivalencias[t] : t;
  return base === "portatil" ? ["portatil", "computadora"] : [base];
});

export function buscarArticulos(articulos: Articulo[], consulta: string): Articulo[] {
  const sku = skuDeConsultaCatalogo(consulta);
  const exacto = articulos.find(a => coincideSku(a, sku ?? consulta));
  if (sku || exacto) return exacto && disponibleArticulo(exacto) ? [exacto] : [];
  const claves = [...new Set(terminos(consulta))];
  if (!claves.length) return [];
  return articulos.filter(disponibleArticulo).map(a => {
    const principal = new Set(terminos(a.sku + " " + a.categoria + " " + a.nombre));
    const detalle = new Set(terminos(detalleArticulo(a)));
    const puntos = claves.reduce((n, t) => n + (principal.has(t) ? 3 : detalle.has(t) ? 1 : 0), 0);
    return { a, puntos };
  }).filter(x => x.puntos > 0).sort((a,b) => b.puntos - a.puntos || a.a.precio - b.a.precio).slice(0, 6).map(x => x.a);
}
