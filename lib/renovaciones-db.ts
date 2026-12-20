import { abrir } from "./bd";
import { sumarDias } from "./agenda";
import { DIAS_AVISO_RENOVACION, fechaValida, type AvisosRenovacion, type Renovacion } from "./renovaciones";
import { ErrorVenta } from "./ventas-db";

const ES_SUSCRIPCION = "lower(trim(a.categoria))='suscripciones'";

export async function listarRenovaciones(hoy: string): Promise<Renovacion[]> {
  return (await abrir()).filas<Renovacion>(`SELECT o.id, o.lead_id AS "leadId", l.nombre AS cliente, a.nombre AS articulo, a.sku,
    r.activacion::text, r.vencimiento::text, r.vencimiento-$1::date AS "diasRestantes"
    FROM oportunidades_crm o JOIN leads l ON l.id=o.lead_id JOIN articulos_crm a ON a.id=o.articulo_id
    LEFT JOIN renovaciones_crm r ON r.oportunidad_id=o.id
    WHERE o.resultado='ganada' AND (r.oportunidad_id IS NOT NULL OR ${ES_SUSCRIPCION})
    ORDER BY r.vencimiento ASC NULLS FIRST, o.actualizado_en DESC, o.id`, [hoy]);
}

export async function avisosRenovaciones(hoy: string): Promise<AvisosRenovacion> {
  const [r] = await (await abrir()).filas<AvisosRenovacion>(`SELECT
    COUNT(*) FILTER (WHERE vencimiento<$1::date)::int AS vencidas,
    COUNT(*) FILTER (WHERE vencimiento>=$1::date)::int AS "porVencer"
    FROM renovaciones_crm WHERE vencimiento<=$2::date`, [hoy, sumarDias(hoy, DIAS_AVISO_RENOVACION)]);
  return r ?? { porVencer: 0, vencidas: 0 };
}

export async function guardarVigencia(id: string, activacion: string, vencimiento: string, hoy: string) {
  if (!fechaValida(activacion) || !fechaValida(vencimiento)) throw new ErrorVenta("Indica fechas válidas de activación y vencimiento.");
  if (activacion > hoy) throw new ErrorVenta("La activación no puede estar en el futuro.");
  if (vencimiento < activacion) throw new ErrorVenta("El vencimiento debe ser igual o posterior a la activación.");
  await (await abrir()).transaccion(async c => {
    const [o] = await c.filas(`SELECT o.id FROM oportunidades_crm o JOIN articulos_crm a ON a.id=o.articulo_id
      WHERE o.id=$1 AND o.resultado='ganada' AND (${ES_SUSCRIPCION}
        OR EXISTS (SELECT 1 FROM renovaciones_crm WHERE oportunidad_id=o.id)) FOR UPDATE OF o`, [id]);
    if (!o) throw new ErrorVenta("Solo puedes registrar la vigencia de una suscripción con pago confirmado.");
    const ahora = Date.now();
    await c.ejecutar(`INSERT INTO renovaciones_crm (oportunidad_id, activacion, vencimiento, actualizado_en)
      VALUES ($1, $2::date, $3::date, $4)
      ON CONFLICT (oportunidad_id) DO UPDATE SET activacion=excluded.activacion,
        vencimiento=excluded.vencimiento, actualizado_en=excluded.actualizado_en`, [id, activacion, vencimiento, ahora]);
    await c.ejecutar(`UPDATE pedidos_crm SET completado_en=$2
      WHERE oportunidad_id=$1 AND tipo='digital' AND completado_en IS NULL`, [id, ahora]);
  });
}
