export const ETAPAS_VENTA = [
  ["nueva", "Nueva consulta"], ["interes", "Interés definido"], ["oferta", "Oferta presentada"],
  ["pago", "Pendiente de pago"], ["cerrada", "Cerrada"],
] as const;
export type EtapaVenta = typeof ETAPAS_VENTA[number][0];
export type Oportunidad = {
  id: string; leadId: string; cliente: string; responsable: "equipo" | "asistente";
  articuloId: string | null; articulo: string | null; sku: string | null; etapa: EtapaVenta;
  importe: number | null; resultado: "ganada" | "perdida" | null; motivo: string | null;
  pagoConfirmadoEn: number | null; actualizadoEn: number;
  comprobantes: { mensajeId: string; archivoId: string; ts: number; referencia: string }[];
};
