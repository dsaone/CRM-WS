import type { EtapaVenta } from "./ventas";

export const ESPERA_SEGUIMIENTO = 12 * 60 * 60_000;
export const VENTANA_SEGUIMIENTO = 24 * 60 * 60_000;
export type EstadoSeguimiento = "programado" | "enviando" | "enviado" | "cancelado" | "incierto";
export type Seguimiento = {
  id: string; leadId: string; cliente: string; articulo: string; etapa: EtapaVenta;
  ultimoCliente: string; ultimaRespuesta: string; desde: number; hasta: number;
  borrador: string; estado: EstadoSeguimiento | null; programadoEn: number | null; enviable: boolean;
};
