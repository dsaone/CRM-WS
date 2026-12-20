import { abrir, guardarMutaciones, leerLead } from "./bd";
import { ventana24h } from "./hilo";
import { modoWhatsApp } from "./modo-prueba";
import { esEjemplo } from "./negocio";
import { estadoPedido, type EstadoAvisoPago, type Pedido } from "./ventas";
import { importeTienda } from "./tienda";
import { enviarTexto } from "./whatsapp";

type Trabajo = { id: string; leadId: string; articulo: string; importe: number | null; pedido: Pedido | null };

/** Envía un aviso solicitado desde Ventas, como máximo una vez aunque se reinicie el CRM. */
export async function ejecutarAvisoPago(): Promise<boolean> {
  const bd = await abrir();
  const ahora = Date.now();
  const trabajo = await bd.transaccion(async c => {
    await c.ejecutar("UPDATE avisos_pago_crm SET estado='incierto', actualizado_en=$1 WHERE estado='enviando' AND actualizado_en<$2", [ahora, ahora - 300000]);
    const [t] = await c.filas<Trabajo>(`SELECT x.oportunidad_id AS id, o.lead_id AS "leadId", a.nombre AS articulo, o.importe,
      CASE WHEN p.oportunidad_id IS NOT NULL THEN jsonb_build_object('tipo',p.tipo,'modalidad',p.modalidad,'completadoEn',p.completado_en) END AS pedido
      FROM avisos_pago_crm x JOIN oportunidades_crm o ON o.id=x.oportunidad_id
      JOIN articulos_crm a ON a.id=o.articulo_id LEFT JOIN pedidos_crm p ON p.oportunidad_id=o.id
      WHERE x.estado='pendiente' AND o.resultado='ganada'
      ORDER BY x.actualizado_en, x.oportunidad_id LIMIT 1 FOR UPDATE OF x SKIP LOCKED`);
    if (t) await c.ejecutar("UPDATE avisos_pago_crm SET estado='enviando', actualizado_en=$2 WHERE oportunidad_id=$1", [t.id, ahora]);
    return t;
  });
  if (!trabajo) return false;
  let estado: EstadoAvisoPago = "incierto";
  try {
    const lead = await leerLead(trabajo.leadId);
    const ultimo = lead?.mensajes.findLast(m => m.de === "cliente");
    if (!lead || !ultimo || lead.silenciadoEn || lead.estado === "spam" || esEjemplo(lead) || lead.origen !== "whatsapp" ||
        !ventana24h(lead, Date.now()).abierta || ultimo.id.startsWith("wamid.prueba.") !== (modoWhatsApp() === "prueba")) {
      estado = "omitido";
      return true;
    }
    const texto = `Confirmamos el pago${trabajo.importe === null ? "" : " de " + importeTienda(trabajo.importe)} por ${trabajo.articulo}. ` +
      (trabajo.pedido ? `Estado del pedido: ${estadoPedido(trabajo.pedido).toLowerCase()}.` : "Gracias por tu compra.");
    const id = await enviarTexto(lead.telefono, texto);
    if (id) {
      await guardarMutaciones([{ t: "mensaje", leadId: lead.id,
        mensaje: { id, de: "agente", texto, ts: Date.now(), entrega: "enviado", manual: true } }]);
      estado = "enviado";
    }
    return true;
  } finally {
    await bd.ejecutar("UPDATE avisos_pago_crm SET estado=$2, actualizado_en=$3 WHERE oportunidad_id=$1 AND estado='enviando'", [trabajo.id, estado, Date.now()]);
  }
}
