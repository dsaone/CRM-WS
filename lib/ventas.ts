export const ETAPAS_VENTA = [
  ["nueva", "Nueva consulta"], ["interes", "Interés definido"], ["oferta", "Oferta presentada"],
  ["pago", "Pendiente de pago"], ["cerrada", "Cerrada"],
] as const;
export type EtapaVenta = typeof ETAPAS_VENTA[number][0];
export type Pedido = { tipo: "fisico" | "digital" | "servicio"; modalidad: "envio" | "retiro" | null; completadoEn: number | null };
export type EstadoAvisoPago = "pendiente" | "enviando" | "enviado" | "omitido" | "incierto";

export function estadoPedido(p: Pedido): string {
  if (p.tipo === "digital") return p.completadoEn ? "Activado" : "Pendiente de activación";
  if (p.tipo === "servicio") return p.completadoEn ? "Servicio completado" : "Servicio pendiente";
  if (p.completadoEn) return p.modalidad === "retiro" ? "Retirado" : "Entregado";
  return p.modalidad === "envio" ? "Pendiente de envío" : p.modalidad === "retiro" ? "Pendiente de retiro" : "Pendiente de envío o retiro";
}

export type Oportunidad = {
  id: string; leadId: string; cliente: string; responsable: "equipo" | "asistente";
  articuloId: string | null; articulo: string | null; sku: string | null; etapa: EtapaVenta;
  importe: number | null; resultado: "ganada" | "perdida" | null; motivo: string | null;
  pagoConfirmadoEn: number | null; actualizadoEn: number;
  pedido: Pedido | null;
  avisoPago: EstadoAvisoPago | null;
  suscripcion: boolean;
  comprobantes: { mensajeId: string; archivoId: string; ts: number; referencia: string }[];
};
