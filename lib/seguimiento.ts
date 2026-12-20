import type { EtapaVenta } from "./ventas";

export const HORA_SEGUIMIENTO = 60 * 60_000;
export const HORAS_SEGUIMIENTO_PREDETERMINADAS = 12;
export const ESPERA_SEGUIMIENTO = HORAS_SEGUIMIENTO_PREDETERMINADAS * HORA_SEGUIMIENTO;
export const VENTANA_SEGUIMIENTO = 24 * 60 * 60_000;
export type EstadoSeguimiento = "programado" | "enviando" | "enviado" | "cancelado" | "incierto";
export type Seguimiento = {
  id: string; leadId: string; cliente: string; articulo: string; etapa: EtapaVenta;
  ultimoCliente: string; ultimaRespuesta: string; desde: number; hasta: number;
  borrador: string; estado: EstadoSeguimiento | null; programadoEn: number | null; enviable: boolean;
};
export type ContactoSeguimiento = {
  leadId: string; cliente: string; compro: boolean; esperando: boolean; visto: boolean;
};
