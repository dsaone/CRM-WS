export interface Articulo {
  id: string;
  sku: string;
  nombre: string;
  categoria: string;
  descripcion: string;
  precio: number;
  stock: number;
  fotoId: string | null;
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

const palabras = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
const ignorar = new Set("de la el las los un una para con que me mi en por y o del al quiero busco necesito tengo".split(" "));
const equivalencias: Record<string, string> = { pc: "computadora", laptop: "portatil", notebook: "portatil", celular: "telefono", movil: "telefono", smartphone: "telefono", colegio: "escuela", estudiantil: "escuela", estudiante: "escuela", clases: "escuela", computadoras: "computadora", telefonos: "telefono", celulares: "telefono" };
const terminos = (s: string): string[] => palabras(s).filter(t => !ignorar.has(t)).flatMap(t => {
  const base = Object.hasOwn(equivalencias, t) ? equivalencias[t] : t;
  return base === "portatil" ? ["portatil", "computadora"] : [base];
});

export function buscarArticulos(articulos: Articulo[], consulta: string): Articulo[] {
  const claves = [...new Set(terminos(consulta))];
  if (!claves.length) return [];
  return articulos.filter(a => a.stock > 0).map(a => {
    const principal = new Set(terminos(a.sku + " " + a.categoria + " " + a.nombre));
    const detalle = new Set(terminos(a.descripcion));
    const puntos = claves.reduce((n, t) => n + (principal.has(t) ? 3 : detalle.has(t) ? 1 : 0), 0);
    return { a, puntos };
  }).filter(x => x.puntos > 0).sort((a,b) => b.puntos - a.puntos || a.a.precio - b.a.precio).slice(0, 6).map(x => x.a);
}
