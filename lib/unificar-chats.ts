import { randomUUID } from "node:crypto";
import type { Consultas } from "./conexion";
import { unificarTelefono } from "./regional";

export const FICHA_REAL = "NOT ejemplo AND origen <> 'prueba'";

interface Ficha {
  id: string;
  telefono: string;
  perfil_nombre: string;
  nombre: string;
  estado: string;
  datos: Record<string, string>;
  actualizado_en: number;
  email: string | null;
  zona: string | null;
  presupuesto: number | null;
  cobrado: number | null;
  cierre: string | null;
  motivo_cierre: string | null;
}

export async function fichaPorTelefono(c: Consultas, telefono: string): Promise<string | undefined> {
  const [fila] = await c.filas<{ id: string }>(
    `SELECT id FROM leads WHERE telefono = $1 AND ${FICHA_REAL} LIMIT 1`, [unificarTelefono(telefono)],
  );
  return fila?.id;
}

export async function unificarChats(c: Consultas): Promise<number> {
  const filas = await c.filas<Ficha>(
    `SELECT * FROM leads WHERE ${FICHA_REAL} ORDER BY actualizado_en DESC, creado_en DESC, id`,
  );
  const fichas = new Map<string, Ficha>();
  let total = 0;
  for (const fila of filas) {
    const telefono = unificarTelefono(fila.telefono);
    const destino = fichas.get(telefono);
    if (!destino) {
      fichas.set(telefono, fila);
      continue;
    }
    await unirFicha(c, destino.id, fila);
    total++;
  }
  // La unificación se hace antes de normalizar para que no choque con el índice de un arranque anterior.
  for (const [telefono, fila] of fichas) {
    if (fila.telefono !== telefono) await c.ejecutar("UPDATE leads SET telefono=$1 WHERE id=$2", [telefono, fila.id]);
  }
  await c.ejecutar(`CREATE UNIQUE INDEX IF NOT EXISTS leads_un_telefono_real ON leads (telefono) WHERE ${FICHA_REAL}`);
  return total;
}

async function unirFicha(c: Consultas, destino: string, origen: Ficha): Promise<void> {
  const par = [destino, origen.id];
  // Si dos fichas conservan el mismo mensaje, se fusionan su estado de entrega y sus adjuntos.
  await c.ejecutar(`UPDATE mensajes d SET
      adjunto=COALESCE(d.adjunto,o.adjunto),
      entrega=CASE WHEN o.entrega='leido' THEN 'leido'
        WHEN o.entrega='entregado' AND d.entrega IS DISTINCT FROM 'leido' THEN 'entregado'
        ELSE COALESCE(d.entrega,o.entrega) END
    FROM mensajes o WHERE d.lead_id=$1 AND o.lead_id=$2 AND o.id=d.id
      AND o.de=d.de AND o.texto=d.texto`, par);
  await c.ejecutar(`DELETE FROM mensajes o USING mensajes d
    WHERE d.lead_id=$1 AND o.lead_id=$2 AND o.id=d.id AND o.de=d.de AND o.texto=d.texto`, par);
  // Una colisión de identificadores locales con contenido distinto conserva los dos mensajes.
  const colisiones = await c.filas<{ id: string }>(`SELECT o.id FROM mensajes o JOIN mensajes d ON d.id=o.id
    WHERE d.lead_id=$1 AND o.lead_id=$2`, par);
  for (const { id } of colisiones) {
    await c.ejecutar("UPDATE mensajes SET id=$3 WHERE lead_id=$1 AND id=$2", [origen.id, id, id + "-" + randomUUID()]);
  }
  for (const tabla of ["mensajes", "archivos_crm", "notas", "tareas", "actividad", "proyectos"]) {
    await c.ejecutar(`UPDATE ${tabla} SET lead_id=$1 WHERE lead_id=$2`, par);
  }
  // Por ficha solo hay una cita vigente. Conserva íntegra la cita anterior en el historial si ya hay una vigente.
  const [cita] = await c.filas<{ hueco_id: string; texto: string }>("SELECT hueco_id,texto FROM visitas WHERE lead_id=$1", [origen.id]);
  if (cita) {
    const [vigente] = await c.filas<{ hueco_id: string; texto: string }>("SELECT hueco_id,texto FROM visitas WHERE lead_id=$1", [destino]);
    if (vigente) {
      // Si una de las citas ya pasó, conserva en la agenda la que todavía está por celebrarse.
      const futura = (id: string) => new Date(id + ":00").getTime() >= Date.now();
      const mover = futura(cita.hueco_id) && !futura(vigente.hueco_id);
      const archivar = mover ? vigente : cita;
      await actividad(c, destino, "merge-cita-" + origen.id, "Cita del historial unificado: " + archivar.texto + " (" + archivar.hueco_id + ")", origen.actualizado_en);
      await c.ejecutar("DELETE FROM visitas WHERE lead_id=$1", [mover ? destino : origen.id]);
      if (mover) await c.ejecutar("UPDATE visitas SET lead_id=$1 WHERE lead_id=$2", par);
    } else await c.ejecutar("UPDATE visitas SET lead_id=$1 WHERE lead_id=$2", par);
  }
  const datos = Object.entries(origen.datos).map(([clave, valor]) => clave + ": " + valor);
  const detalle = [
    origen.email && "correo: " + origen.email, origen.zona && "zona: " + origen.zona,
    origen.presupuesto !== null && "presupuesto: " + origen.presupuesto, origen.cobrado !== null && "cobrado: " + origen.cobrado,
    origen.cierre && "cierre: " + origen.cierre + (origen.motivo_cierre ? " (" + origen.motivo_cierre + ")" : ""),
    ...datos,
  ].filter(Boolean).join(" · ");
  await actividad(c, destino, "merge-" + origen.id, "Ficha de " + origen.perfil_nombre + " incorporada: " + origen.nombre +
    (detalle ? " · " + detalle : ""), origen.actualizado_en);
  await c.ejecutar(`UPDATE leads d SET
    creado_en=LEAST(d.creado_en,o.creado_en), datos=o.datos || d.datos,
    email=COALESCE(d.email,o.email), zona=COALESCE(d.zona,o.zona),
    presupuesto=COALESCE(d.presupuesto,o.presupuesto), cobrado=COALESCE(d.cobrado,o.cobrado),
    etiquetas=(SELECT COALESCE(jsonb_agg(DISTINCT e),'[]') FROM jsonb_array_elements(d.etiquetas || o.etiquetas) e),
    silenciado_en=GREATEST(d.silenciado_en,o.silenciado_en), fuente=COALESCE(d.fuente,o.fuente),
    ms_primera_respuesta=COALESCE(d.ms_primera_respuesta,o.ms_primera_respuesta),
    ms_primer_whatsapp=COALESCE(d.ms_primer_whatsapp,o.ms_primer_whatsapp),
    cierre=COALESCE(d.cierre,o.cierre), cierre_en=COALESCE(d.cierre_en,o.cierre_en),
    motivo_cierre=COALESCE(d.motivo_cierre,o.motivo_cierre),
    estado=CASE WHEN d.estado='spam' OR o.estado='spam' THEN 'spam'
      WHEN d.estado='persona' OR o.estado='persona' THEN 'persona'
      WHEN EXISTS (SELECT 1 FROM visitas WHERE lead_id=d.id) THEN 'visita' ELSE d.estado END,
    motivo_spam=COALESCE(d.motivo_spam,o.motivo_spam), motivo_persona=COALESCE(d.motivo_persona,o.motivo_persona)
    FROM leads o WHERE d.id=$1 AND o.id=$2`, par);
  await c.ejecutar("DELETE FROM leads WHERE id=$1", [origen.id]);
}

function actividad(c: Consultas, leadId: string, id: string, texto: string, ts: number) {
  return c.ejecutar("INSERT INTO actividad (id, lead_id, texto, ts) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [id, leadId, texto, ts]);
}

/** Corrección explícita del dueño para un contacto, aplicada una sola vez. */
export async function confirmarNombreAdministrativo(c: Consultas, telefono: string, nombre: string): Promise<boolean> {
  const id = await fichaPorTelefono(c, telefono);
  if (!id) return false;
  if (await actividad(c, id, "confirmacion-de-nombre-" + id, "Nombre confirmado por el equipo: " + nombre, Date.now())) {
    await c.ejecutar("UPDATE leads SET nombre=$2 WHERE id=$1", [id, nombre]);
    await c.ejecutar("UPDATE visitas SET nombre=$2 WHERE lead_id=$1", [id, nombre]);
  }
  const [confirmado] = await c.filas<{ nombre: string }>("SELECT nombre FROM leads WHERE id=$1", [id]);
  return confirmado?.nombre === nombre;
}
