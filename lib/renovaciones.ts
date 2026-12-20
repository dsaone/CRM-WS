export const DIAS_AVISO_RENOVACION = 7;
export type Renovacion = {
  id: string; leadId: string; cliente: string; articulo: string; sku: string;
  activacion: string | null; vencimiento: string | null; diasRestantes: number | null;
};
export type AvisosRenovacion = { porVencer: number; vencidas: number };

export function fechaValida(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha < "1900-01-01" || fecha > "9999-12-31") return false;
  const ms = Date.parse(fecha + "T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === fecha;
}

export function estadoRenovacion(dias: number | null) {
  if (dias === null) return "sin-fechas";
  if (dias < 0) return "vencida";
  if (dias <= DIAS_AVISO_RENOVACION) return "por-vencer";
  return "vigente";
}
