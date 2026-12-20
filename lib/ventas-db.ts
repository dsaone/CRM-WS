import { randomUUID } from "node:crypto";
import { abrir, aplicarEtapa } from "./bd";
import type { Consultas } from "./conexion";
import type { EtapaVenta, Oportunidad, Pedido } from "./ventas";

export class ErrorVenta extends Error {}
type Fila = { id: string; lead_id: string; articulo_id: string | null; etapa: EtapaVenta; importe: number | null; resultado: Oportunidad["resultado"] };

export async function oportunidades(): Promise<Oportunidad[]> {
  const bd = await abrir();
  const [filas, adjuntos] = await Promise.all([
    bd.filas<Omit<Oportunidad, "comprobantes">>(`SELECT o.id, o.lead_id AS "leadId", l.nombre AS cliente,
      CASE WHEN l.estado='persona' THEN 'equipo' ELSE 'asistente' END AS responsable,
      o.articulo_id AS "articuloId", a.nombre AS articulo, a.sku, o.etapa, o.importe, o.resultado, o.motivo,
      o.pago_confirmado_en AS "pagoConfirmadoEn", o.actualizado_en AS "actualizadoEn",
      COALESCE(lower(trim(a.categoria))='suscripciones', false) AS suscripcion,
      ap.estado AS "avisoPago",
      CASE WHEN p.oportunidad_id IS NOT NULL THEN jsonb_build_object('tipo',p.tipo,'modalidad',p.modalidad,'completadoEn',p.completado_en) END AS pedido
      FROM oportunidades_crm o JOIN leads l ON l.id=o.lead_id LEFT JOIN articulos_crm a ON a.id=o.articulo_id
      LEFT JOIN pedidos_crm p ON p.oportunidad_id=o.id
      LEFT JOIN avisos_pago_crm ap ON ap.oportunidad_id=o.id
      ORDER BY o.actualizado_en DESC, o.id`),
    bd.filas<Oportunidad["comprobantes"][number] & { id: string }>(`SELECT r.oportunidad_id AS id,
      r.mensaje_id AS "mensajeId", m.adjunto->>'id' AS "archivoId", m.ts, r.referencia
      FROM comprobantes_crm r JOIN mensajes m ON m.lead_id=r.lead_id AND m.id=r.mensaje_id
      ORDER BY r.registrado_en DESC`),
  ]);
  const porVenta = new Map<string, Oportunidad["comprobantes"]>();
  for (const { id, ...a } of adjuntos) {
    const lista = porVenta.get(id) ?? [];
    lista.push(a);
    porVenta.set(id, lista);
  }
  return filas.map(o => ({ ...o, comprobantes: porVenta.get(o.id) ?? [] }));
}

export async function abrirOportunidad(leadId: string, articuloId: string | null, soloVisible = false): Promise<string> {
  const bd = await abrir();
  return bd.transaccion(async c => {
    const [lead] = await c.filas<{ id: string }>("SELECT id FROM leads WHERE id=$1 AND estado<>'spam' AND origen<>'prueba' FOR UPDATE", [leadId]);
    if (!lead) throw new ErrorVenta("El contacto no está disponible para ventas.");
    const [actual] = await c.filas<Fila>("SELECT id FROM oportunidades_crm WHERE lead_id=$1 AND articulo_id IS NOT DISTINCT FROM $2 AND etapa<>'cerrada'", [leadId, articuloId]);
    if (actual) return actual.id;
    if (articuloId && !(await c.filas("SELECT id FROM articulos_crm WHERE id=$1 AND (visible OR NOT $2::boolean)", [articuloId, soloVisible])).length) {
      throw new ErrorVenta("El artículo ya no está disponible.");
    }
    if (articuloId && soloVisible) {
      const [consulta] = await c.filas<{ id: string }>(`UPDATE oportunidades_crm
        SET articulo_id=$2, etapa='interes', actualizado_en=$3
        WHERE lead_id=$1 AND etapa='nueva' AND articulo_id IS NULL RETURNING id`, [leadId, articuloId, Date.now()]);
      if (consulta) return consulta.id;
    }
    const id = randomUUID();
    await c.ejecutar("INSERT INTO oportunidades_crm (id,lead_id,articulo_id,etapa,actualizado_en) VALUES ($1,$2,$3,$4,$5)", [
      id, leadId, articuloId, articuloId ? "interes" : "nueva", Date.now(),
    ]);
    return id;
  });
}

export async function registrarOfertaEnviada(id: string, importe: number) {
  await (await abrir()).ejecutar(`UPDATE oportunidades_crm SET etapa='oferta', importe=$2, actualizado_en=$3
    WHERE id=$1 AND etapa IN ('nueva','interes') AND articulo_id IS NOT NULL`, [id, importe, Date.now()]);
}

async function asociarImagen(c: Consultas, o: Fila, mensajeId: string, referencia: string, ahora: number) {
  const insertados = await c.ejecutar(`INSERT INTO comprobantes_crm (oportunidad_id, lead_id, mensaje_id, referencia, registrado_en)
    SELECT $1, m.lead_id, m.id, $4, $5 FROM mensajes m
    JOIN archivos_crm f ON f.id=m.adjunto->>'id' AND f.lead_id=m.lead_id
    WHERE m.lead_id=$2 AND m.id=$3 AND m.de='cliente' AND f.mime LIKE 'image/%'
    ON CONFLICT (lead_id,mensaje_id) DO NOTHING`, [o.id, o.lead_id, mensajeId, referencia, ahora]);
  if (insertados) return "nuevo";
  const [previo] = await c.filas<{ oportunidad_id: string }>("SELECT oportunidad_id FROM comprobantes_crm WHERE lead_id=$1 AND mensaje_id=$2", [o.lead_id, mensajeId]);
  return previo?.oportunidad_id === o.id ? "existente" : previo ? "otra" : "invalido";
}

export async function vincularComprobantesEntrantes(leadId: string, ids: string[], articuloId?: string | null) {
  if (!ids.length) return "ninguno";
  return (await abrir()).transaccion(async c => {
    await c.filas("SELECT id FROM leads WHERE id=$1 FOR UPDATE", [leadId]);
    const candidatas = await c.filas<Fila>(`SELECT id, lead_id, articulo_id, etapa, importe, resultado FROM oportunidades_crm
      WHERE lead_id=$1 AND articulo_id IS NOT NULL
        AND etapa IN ('interes','oferta','pago') AND ($2::text IS NULL OR articulo_id=$2)
      ORDER BY id FOR UPDATE`, [leadId, articuloId ?? null]);
    if (candidatas.length !== 1) return candidatas.length ? "ambiguo" : "sin-oportunidad";
    const o = candidatas[0];
    const ahora = Date.now();
    let nuevo = false;
    for (const id of new Set(ids)) {
      nuevo = (await asociarImagen(c, o, id, "", ahora)) === "nuevo" || nuevo;
    }
    if (!nuevo) return "ninguno";
    await c.ejecutar("UPDATE oportunidades_crm SET etapa='pago', actualizado_en=$2 WHERE id=$1", [o.id, ahora]);
    return "registrado";
  });
}

export type CambioVenta =
  | { accion: "avanzar"; id: string; etapa: "nueva" | "interes" | "oferta" | "pago"; importe?: number }
  | { accion: "vincular"; id: string; articuloId: string }
  | { accion: "comprobante"; id: string; mensajeId: string; referencia: string }
  | { accion: "confirmar" | "pospago"; id: string; avisar?: boolean; devolver?: boolean }
  | { accion: "modalidad-pedido"; id: string; modalidad: "envio" | "retiro" }
  | { accion: "completar-pedido"; id: string }
  | { accion: "perder"; id: string; motivo: string };

export async function cambiarOportunidad(d: CambioVenta) {
  return (await abrir()).transaccion(async c => {
    const [o] = await c.filas<Fila>("SELECT * FROM oportunidades_crm WHERE id=$1 FOR UPDATE", [d.id]);
    if (!o) throw new ErrorVenta("La oportunidad ya no existe.");
    if (d.accion === "modalidad-pedido" || d.accion === "completar-pedido") {
      const [pedido] = await c.filas<Pedido>(`SELECT tipo, modalidad, completado_en AS "completadoEn"
        FROM pedidos_crm WHERE oportunidad_id=$1 FOR UPDATE`, [o.id]);
      if (!pedido || o.resultado !== "ganada") throw new ErrorVenta("Confirma el pago antes de gestionar el pedido.");
      if (pedido.completadoEn !== null) {
        if (d.accion === "completar-pedido") return;
        throw new ErrorVenta("Este pedido ya se completó.");
      }
      const ahora = Date.now();
      if (d.accion === "modalidad-pedido") {
        if (pedido.tipo !== "fisico") throw new ErrorVenta("Solo los productos físicos se entregan por envío o retiro.");
        await c.ejecutar("UPDATE pedidos_crm SET modalidad=$2 WHERE oportunidad_id=$1", [o.id, d.modalidad]);
      } else {
        if (pedido.tipo === "fisico" && !pedido.modalidad) throw new ErrorVenta("Elige envío o retiro antes de marcar la entrega.");
        await c.ejecutar("UPDATE pedidos_crm SET completado_en=$2 WHERE oportunidad_id=$1", [o.id, ahora]);
      }
      await c.ejecutar("UPDATE oportunidades_crm SET actualizado_en=$2 WHERE id=$1", [o.id, ahora]);
      return;
    }
    if (d.accion === "confirmar" || d.accion === "pospago") {
      const ahora = Date.now();
      if (o.resultado !== "ganada") {
        if (d.accion === "pospago" || o.etapa !== "pago" || !o.articulo_id || o.importe === null ||
            !(await c.filas("SELECT 1 FROM comprobantes_crm WHERE oportunidad_id=$1 LIMIT 1", [o.id])).length) {
          throw new ErrorVenta("Vincula el artículo y registra un comprobante antes de confirmar.");
        }
        await c.ejecutar("UPDATE oportunidades_crm SET etapa='cerrada', resultado='ganada', pago_confirmado_en=$2, actualizado_en=$2 WHERE id=$1", [o.id, ahora]);
        await c.ejecutar(`INSERT INTO pedidos_crm (oportunidad_id, tipo)
          SELECT $1, CASE WHEN lower(trim(categoria)) IN ('licencias','suscripciones') THEN 'digital'
            WHEN tipo_catalogo='servicio' THEN 'servicio' ELSE 'fisico' END
          FROM articulos_crm WHERE id=$2`, [o.id, o.articulo_id]);
      }
      if (d.avisar) {
        await c.ejecutar(`INSERT INTO avisos_pago_crm (oportunidad_id, estado, actualizado_en) VALUES ($1,'pendiente',$2)
          ON CONFLICT(oportunidad_id) DO UPDATE SET estado='pendiente', actualizado_en=excluded.actualizado_en
          WHERE avisos_pago_crm.estado='omitido'`, [o.id, ahora]);
      }
      if (d.devolver) {
        const [lead] = await c.filas("SELECT 1 FROM leads WHERE id=$1 AND silenciado_en IS NULL AND cierre IS NULL", [o.lead_id]);
        if (lead) await aplicarEtapa(c, { t: "etapa", leadId: o.lead_id, ts: ahora, a: "asistente" });
      }
      return;
    }
    if (o.etapa === "cerrada") throw new ErrorVenta("Esta oportunidad ya se cerró.");
    const ahora = Date.now();

    if (d.accion === "vincular") {
      if (o.articulo_id) throw new ErrorVenta("La oportunidad ya tiene un artículo vinculado.");
      const [a] = await c.filas("SELECT id FROM articulos_crm WHERE id=$1", [d.articuloId]);
      if (!a) throw new ErrorVenta("El artículo no existe.");
      await c.ejecutar("UPDATE oportunidades_crm SET articulo_id=$2, etapa='interes', actualizado_en=$3 WHERE id=$1", [o.id, d.articuloId, ahora]);
    } else if (d.accion === "avanzar") {
      if (d.etapa !== "nueva" && !o.articulo_id) throw new ErrorVenta("Vincula un artículo antes de avanzar.");
      const importe = d.importe ?? o.importe;
      if (["oferta","pago"].includes(d.etapa) && importe === null) throw new ErrorVenta("Indica el monto acordado.");
      if (o.etapa === "pago" && ((o.importe !== null && importe !== o.importe) || d.etapa !== "pago") &&
          (await c.filas("SELECT 1 FROM comprobantes_crm WHERE oportunidad_id=$1 LIMIT 1", [o.id])).length) {
        throw new ErrorVenta("Ya hay un comprobante registrado. Conserva la etapa y el importe mientras revisas el pago.");
      }
      await c.ejecutar("UPDATE oportunidades_crm SET etapa=$2, importe=$3, actualizado_en=$4 WHERE id=$1", [o.id, d.etapa, importe, ahora]);
    } else if (d.accion === "comprobante") {
      if (o.etapa !== "pago") throw new ErrorVenta("Pasa la oportunidad a Pendiente de pago.");
      const estado = await asociarImagen(c, o, d.mensajeId, d.referencia, ahora);
      if (estado === "invalido") throw new ErrorVenta("Selecciona una imagen recibida en el chat de este cliente.");
      if (estado === "otra") throw new ErrorVenta("La imagen ya está registrada en otra oportunidad.");
      if (estado === "existente") return;
      await c.ejecutar("UPDATE oportunidades_crm SET actualizado_en=$2 WHERE id=$1", [o.id, ahora]);
    } else if (d.accion === "perder") {
      await c.ejecutar("UPDATE oportunidades_crm SET etapa='cerrada', resultado='perdida', motivo=$2, actualizado_en=$3 WHERE id=$1", [o.id, d.motivo, ahora]);
    }
  });
}
