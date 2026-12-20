import { randomInt } from "node:crypto";
import { abrir, guardarMutaciones, leerLead } from "./bd";
import type { Consultas } from "./conexion";
import { pideBaja, pideBorrarDatos } from "./guion";
import { modoWhatsApp } from "./modo-prueba";
import { descartaArticulo, terminaConsulta } from "./tienda";
import { nombreDePila, normalizar } from "./vocabulario";
import { enviarTexto } from "./whatsapp";
import { HORAS_SEGUIMIENTO_PREDETERMINADAS, HORA_SEGUIMIENTO, VENTANA_SEGUIMIENTO, type ContactoSeguimiento, type Seguimiento, type EstadoSeguimiento } from "./seguimiento";

const LLAVE = 7301227;
type Fila = Omit<Seguimiento, "borrador" | "enviable"> & {
  telefono: string; clienteMsg: string; respuestaMsg: string; etapaGuardada: string | null;
};

const SQL = `SELECT o.id, l.id AS "leadId", l.telefono, l.nombre AS cliente, a.nombre AS articulo, o.etapa,
  cli.id AS "clienteMsg", cli.texto AS "ultimoCliente", m.id AS "respuestaMsg", m.texto AS "ultimaRespuesta",
  m.ts+$1::bigint AS desde, cli.ts+$2::bigint AS hasta,
  s.estado, s.programado_en AS "programadoEn", s.etapa AS "etapaGuardada"
  FROM oportunidades_crm o JOIN leads l ON l.id=o.lead_id JOIN articulos_crm a ON a.id=o.articulo_id
  JOIN LATERAL (SELECT * FROM mensajes WHERE lead_id=l.id ORDER BY orden DESC LIMIT 1) m ON m.de='agente'
  JOIN LATERAL (SELECT * FROM mensajes WHERE lead_id=l.id AND de='cliente' ORDER BY orden DESC LIMIT 1) cli ON true
  LEFT JOIN seguimientos_crm s ON s.lead_id=l.id AND s.cliente_msg=cli.id
  WHERE l.origen='whatsapp' AND NOT l.ejemplo AND l.estado<>'spam' AND l.silenciado_en IS NULL
    AND o.etapa IN ('interes','oferta','pago') AND a.visible AND a.sku NOT LIKE 'DEMO-%'
    AND (a.tipo_catalogo='servicio' OR a.stock>0)
    AND m.entrega IN ('enviado','entregado','leido') AND NOT m.plantilla
    AND NOT EXISTS (SELECT 1 FROM comprobantes_crm r WHERE r.oportunidad_id=o.id)
    AND (s.oportunidad_id=o.id OR s.oportunidad_id IS NULL)
    AND ($5::boolean OR s.oportunidad_id=o.id OR m.ts+$1::bigint <= $3)
    AND NOT EXISTS (SELECT 1 FROM buzon_pendiente q WHERE q.telefono=l.telefono)
    AND ($4::jsonb IS NULL OR $4::jsonb ? o.id)
  ORDER BY desde, o.id`;

function permitida(f: Fila) {
  const texto = f.ultimoCliente;
  return !pideBaja(texto) && !pideBorrarDatos(texto) && !descartaArticulo(texto) && !terminaConsulta(texto);
}
export async function horasSeguimiento(c?: Consultas) {
  const [r] = await (c ?? await abrir()).filas<{ horas: number }>("SELECT seguimiento_horas AS horas FROM ajustes WHERE id=1");
  return r?.horas ?? HORAS_SEGUIMIENTO_PREDETERMINADAS;
}
export async function guardarHorasSeguimiento(horas: number) {
  await (await abrir()).ejecutar("UPDATE ajustes SET seguimiento_horas=$1 WHERE id=1", [horas]);
}
async function filas(c: Consultas, ahora: number, ids?: string[], sinEspera = false) {
  return (await c.filas<Fila>(SQL, [(await horasSeguimiento(c)) * HORA_SEGUIMIENTO, VENTANA_SEGUIMIENTO, ahora, ids ? JSON.stringify(ids) : null, sinEspera])).filter(permitida);
}

export async function listarContactosSeguimiento(): Promise<ContactoSeguimiento[]> {
  return (await abrir()).filas<ContactoSeguimiento>(`SELECT l.id AS "leadId", l.nombre AS cliente,
    EXISTS (SELECT 1 FROM oportunidades_crm o WHERE o.lead_id=l.id AND o.resultado='ganada') AS compro,
    (m.de='agente' AND COALESCE(m.entrega,'')<>'fallido') AS esperando,
    (m.de='agente' AND COALESCE(m.entrega,'')='leido') AS visto
    FROM leads l
    JOIN LATERAL (SELECT de, entrega, orden FROM mensajes WHERE lead_id=l.id ORDER BY orden DESC LIMIT 1) m ON true
    WHERE NOT l.ejemplo AND l.origen<>'prueba' AND l.estado<>'spam'
      AND EXISTS (SELECT 1 FROM mensajes a WHERE a.lead_id=l.id AND a.de='agente' AND COALESCE(a.entrega,'')<>'fallido')
    ORDER BY m.orden DESC`);
}

export function borradorSeguimiento(f: Pick<Fila, "cliente" | "articulo" | "etapa" | "ultimoCliente">) {
  const saludo = `Hola${f.cliente && !f.cliente.startsWith("+") ? " " + nombreDePila(f.cliente) : ""}.`;
  if (f.etapa === "pago") return `${saludo} Te escribo por el pedido de ${f.articulo}. ¿Prefieres que te reenvíe los datos de pago o que aclaremos algún detalle?`;
  const t = normalizar(f.ultimoCliente);
  const uso = /\bpara (?:el )?trabaj/.test(t) ? " para el trabajo" : /\bpara (?:el )?estudi/.test(t) ? " para estudiar" : "";
  return `${saludo} Retomo tu consulta sobre ${f.articulo}${uso}. ¿Prefieres que repasemos esa opción o que te muestre una alternativa?`;
}

export async function listarSeguimientos(ahora = Date.now(), sinEspera = false): Promise<Seguimiento[]> {
  return (await filas(await abrir(), ahora, undefined, sinEspera)).map(f => ({
    id: f.id, leadId: f.leadId, cliente: f.cliente, articulo: f.articulo, etapa: f.etapa,
    ultimoCliente: f.ultimoCliente.slice(0, 500), ultimaRespuesta: f.ultimaRespuesta.slice(0, 500),
    desde: f.desde, hasta: f.hasta, estado: f.estado, programadoEn: f.programadoEn,
    borrador: borradorSeguimiento(f), enviable: !f.estado && ahora < f.hasta,
  }));
}

type Seleccion = { id: string; texto?: string };
export async function programarSeguimientos(seleccion: Seleccion[], comun?: string, ahora = Date.now()) {
  return (await abrir()).transaccion(async c => {
    await c.filas("SELECT pg_advisory_xact_lock($1)", [LLAVE]);
    const candidatas = new Map((await filas(c, ahora, seleccion.map(s => s.id), true)).map(f => [f.id,f]));
    const [cola] = await c.filas<{ fin: number }>(`SELECT GREATEST(COALESCE(MAX(programado_en) FILTER (WHERE estado='programado'),0),
      COALESCE(MAX(inicio_en),0)) AS fin FROM seguimientos_crm`);
    let siguiente = Math.max(ahora, Number(cola.fin));
    let programados = 0;
    const omitidos: string[] = [];
    for (const item of seleccion) {
      const f = candidatas.get(item.id);
      const separacion = randomInt(120_000,180_001);
      const hora = programados || Number(cola.fin) >= ahora - 180000 ? siguiente + separacion : ahora;
      if (!f || f.estado || hora >= f.hasta) { omitidos.push(item.id); continue; }
      const texto = (item.texto || comun || borradorSeguimiento(f)).replace(/\{(nombre|articulo)\}/g, (_m, k) =>
        k === "nombre" ? nombreDePila(f.cliente) : f.articulo).trim().slice(0, 1000);
      const n = await c.ejecutar(`INSERT INTO seguimientos_crm
        (oportunidad_id,lead_id,cliente_msg,respuesta_msg,etapa,texto,programado_en,separacion_ms,estado)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'programado') ON CONFLICT (lead_id,cliente_msg) DO NOTHING`,
        [f.id,f.leadId,f.clienteMsg,f.respuestaMsg,f.etapa,texto,hora,separacion]);
      if (n) { siguiente = hora; programados++; } else omitidos.push(item.id);
    }
    return { programados, omitidos };
  });
}

export async function cancelarSeguimiento(id: string) {
  return (await abrir()).ejecutar("UPDATE seguimientos_crm SET estado='cancelado' WHERE oportunidad_id=$1 AND estado='programado'", [id]);
}

type Trabajo = { oportunidad_id: string; lead_id: string; cliente_msg: string; respuesta_msg: string; etapa: string; texto: string; separacion_ms: number };

export async function ejecutarSeguimiento(ahora = Date.now()) {
  const bd = await abrir();
  const trabajo = await bd.transaccion(async c => {
    await c.filas("SELECT pg_advisory_xact_lock($1)", [LLAVE]);
    await c.ejecutar("UPDATE seguimientos_crm SET estado='incierto' WHERE estado='enviando' AND inicio_en<$1", [ahora - 300000]);
    if ((await c.filas("SELECT 1 FROM seguimientos_crm WHERE estado='enviando' LIMIT 1")).length) return null;
    const [t] = await c.filas<Trabajo>("SELECT * FROM seguimientos_crm WHERE estado='programado' AND programado_en<=$1 ORDER BY programado_en LIMIT 1 FOR UPDATE", [ahora]);
    if (!t) return null;
    const [ultimo] = await c.filas<{ inicio: number }>("SELECT COALESCE(MAX(inicio_en),0) AS inicio FROM seguimientos_crm");
    if (ahora < ultimo.inicio + t.separacion_ms) return null;
    const [f] = await filas(c, ahora, [t.oportunidad_id]);
    const valido = f && f.clienteMsg === t.cliente_msg && f.respuestaMsg === t.respuesta_msg &&
      f.etapa === t.etapa && ahora < f.hasta && f.clienteMsg.startsWith("wamid.prueba.") === (modoWhatsApp() === "prueba");
    await c.ejecutar("UPDATE seguimientos_crm SET estado=$3, inicio_en=$4 WHERE lead_id=$1 AND cliente_msg=$2",
      [t.lead_id,t.cliente_msg,valido ? "enviando" : "cancelado",valido ? ahora : null]);
    return valido ? { ...t, telefono: f.telefono } : null;
  });
  if (!trabajo) return;
  let estado: EstadoSeguimiento = "incierto";
  try {
    const lead = await leerLead(trabajo.lead_id);
    if (!lead || lead.silenciadoEn || lead.estado === "spam" || lead.telefono !== trabajo.telefono) {
      estado = "cancelado";
      return;
    }
    const horaReal = Math.max(ahora, Date.now());
    const [actual] = await filas(bd, horaReal, [trabajo.oportunidad_id]);
    if (!actual || actual.clienteMsg !== trabajo.cliente_msg || actual.respuestaMsg !== trabajo.respuesta_msg ||
        actual.etapa !== trabajo.etapa || horaReal >= actual.hasta ||
        actual.clienteMsg.startsWith("wamid.prueba.") !== (modoWhatsApp() === "prueba")) {
      estado = "cancelado";
      return;
    }
    const wamid = await enviarTexto(trabajo.telefono, trabajo.texto);
    if (wamid) {
      await guardarMutaciones([{ t: "mensaje", leadId: trabajo.lead_id,
        mensaje: { id: wamid, de: "agente", texto: trabajo.texto, ts: Date.now(), manual: true, entrega: "enviado" } }]);
      estado = "enviado";
    }
  } finally {
    await bd.ejecutar("UPDATE seguimientos_crm SET estado=$3 WHERE lead_id=$1 AND cliente_msg=$2 AND estado='enviando'",
      [trabajo.lead_id,trabajo.cliente_msg,estado]);
  }
}
