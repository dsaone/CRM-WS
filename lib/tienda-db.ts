import { randomUUID } from "node:crypto";
import { abrir } from "./bd";
import type { Consultas } from "./conexion";
import type { Articulo, ArticuloInventario, Inventario } from "./tienda";

interface FilaArticulo {
  id: string; sku: string; nombre: string; categoria: string; descripcion: string;
  precio: number; stock: number; foto_id: string | null; fotos_ids: string[]; valor_stock: number; visible: boolean;
  tipo_catalogo: NonNullable<Articulo["tipoCatalogo"]>; especificaciones: Record<string, string>; ficha_atencion: NonNullable<Articulo["fichaAtencion"]>;
  descuento_porcentaje?: number; entrega_estimada?: string;
}
interface TotalesArticulo { vendidos: number; ingresos: number; costo_vendido: number; invertido: number }

const articulo = (f: FilaArticulo): Articulo => ({
  id: f.id, sku: f.sku, nombre: f.nombre, categoria: f.categoria, descripcion: f.descripcion,
  precio: Number(f.precio), stock: Number(f.stock), fotoId: f.foto_id,
  fotosIds: f.fotos_ids.length ? f.fotos_ids : f.foto_id ? [f.foto_id] : [],
  tipoCatalogo: f.tipo_catalogo, especificaciones: f.especificaciones,
  descuentoPorcentaje: Number(f.descuento_porcentaje ?? 0),
  entregaEstimada: f.entrega_estimada ?? "",
});

export async function catalogoTienda(paraAsistente = false): Promise<Articulo[]> {
  return (await (await abrir()).filas<FilaArticulo>("SELECT * FROM articulos_crm WHERE visible ORDER BY nombre, sku")).map(f => ({ ...articulo(f), ...(paraAsistente && f.tipo_catalogo === "servicio" ? { fichaAtencion: f.ficha_atencion } : {}) }));
}

export async function articuloVisible(id: string): Promise<Articulo | null> {
  const [f] = await (await abrir()).filas<FilaArticulo>("SELECT * FROM articulos_crm WHERE id=$1 AND visible", [id]);
  return f ? articulo(f) : null;
}

export async function articuloVisiblePorSku(sku: string): Promise<Articulo | null> {
  const [f] = await (await abrir()).filas<FilaArticulo>("SELECT * FROM articulos_crm WHERE sku=$1 AND visible", [sku]);
  return f ? articulo(f) : null;
}

export async function leerFotoVisible(articuloId: string, fotoId: string): Promise<Foto | null> {
  const [f] = await (await abrir()).filas<Foto>(
    `SELECT f.mime, encode(f.contenido,'base64') AS datos
     FROM articulos_crm a JOIN archivos_crm f ON f.id=$2 AND f.lead_id IS NULL
     WHERE a.id=$1 AND a.visible AND (a.foto_id=f.id OR a.fotos_ids ? f.id)
       AND f.mime IN ('image/jpeg', 'image/png', 'image/webp')`,
    [articuloId, fotoId],
  );
  return f ?? null;
}

export async function leerInventario(): Promise<Inventario> {
  const filas = await (await abrir()).filas<FilaArticulo & TotalesArticulo>(
    `SELECT a.*, COALESCE(m.vendidos,0) AS vendidos, COALESCE(m.ingresos,0) AS ingresos,
       COALESCE(m.costo_vendido,0) AS costo_vendido, COALESCE(m.invertido,0) AS invertido
     FROM articulos_crm a LEFT JOIN (
       SELECT articulo_id, SUM(cantidad) FILTER (WHERE tipo='venta') vendidos, SUM(ingreso) ingresos,
         SUM(costo) FILTER (WHERE tipo='venta') costo_vendido, SUM(costo) FILTER (WHERE tipo='entrada') invertido
       FROM movimientos_crm GROUP BY articulo_id
     ) m ON m.articulo_id=a.id ORDER BY a.visible DESC, a.nombre, a.sku`,
  );
  const articulos: ArticuloInventario[] = filas.map(f => ({
    ...articulo(f), ...(f.tipo_catalogo === "servicio" ? { fichaAtencion: f.ficha_atencion } : {}), visible: f.visible, valorStock: Number(f.valor_stock), vendidos: Number(f.vendidos),
    ingresos: Number(f.ingresos), costoVendido: Number(f.costo_vendido), invertido: Number(f.invertido),
  }));
  const totales = { stock: 0, vendidos: 0, valorStock: 0, ingresos: 0, costoVendido: 0, invertido: 0 };
  for (const a of articulos) for (const k of Object.keys(totales) as (keyof typeof totales)[]) totales[k] += a[k];
  return { articulos, totales };
}

export type Foto = { mime: string; datos: string };

async function insertarArchivo(c: Consultas, archivo: Foto, leadId: string | null) {
  const id = randomUUID();
  await c.ejecutar("INSERT INTO archivos_crm (id, lead_id, mime, contenido) VALUES ($1,$2,$3,decode($4,'base64'))", [id, leadId, archivo.mime, archivo.datos]);
  return id;
}

export async function leerArchivo(id: string, fotoCatalogo = false): Promise<Foto | null> {
  const [f] = await (await abrir()).filas<Foto>(
    "SELECT mime, encode(contenido,'base64') AS datos FROM archivos_crm WHERE id=$1 AND (NOT $2::boolean OR lead_id IS NULL)", [id, fotoCatalogo],
  );
  return f ?? null;
}

export async function guardarArchivoChat(leadId: string, mensajeId: string, archivo: Foto): Promise<void> {
  await (await abrir()).transaccion(async c => {
    const [m] = await c.filas<{ adjunto: unknown }>("SELECT adjunto FROM mensajes WHERE lead_id=$1 AND id=$2 FOR UPDATE", [leadId, mensajeId]);
    if (!m || m.adjunto) return;
    const id = await insertarArchivo(c, archivo, leadId);
    await c.ejecutar("UPDATE mensajes SET adjunto=$3::jsonb WHERE lead_id=$1 AND id=$2", [leadId, mensajeId, JSON.stringify({ id, mime: archivo.mime })]);
  });
}

interface FichaArticulo {
  id?: string; sku: string; nombre: string; categoria: string; descripcion: string;
  precio: number; visible: boolean; foto?: Foto | null;
  galeria?: ({ id: string } | Foto)[];
  fotosAnteriores?: string[];
  tipoCatalogo?: Articulo["tipoCatalogo"];
  especificaciones?: Articulo["especificaciones"];
  fichaAtencion?: Articulo["fichaAtencion"];
  descuentoPorcentaje?: number;
  entregaEstimada?: string;
}

export class ErrorInventario extends Error {}

export async function guardarArticulo(a: FichaArticulo) {
  return (await abrir()).transaccion(async c => {
    const id = a.id ?? randomUUID();
    const [actual] = await c.filas<FilaArticulo>("SELECT * FROM articulos_crm WHERE id=$1 FOR UPDATE", [id]);
    if (a.id && !actual) throw new ErrorInventario("Ese artículo ya no existe.");
    const tipo = a.tipoCatalogo ?? actual?.tipo_catalogo ?? "producto";
    if (tipo === "servicio" && actual && Number(actual.stock) > 0) throw new ErrorInventario("Este artículo tiene stock. Registra el servicio por separado.");
    const anteriores = actual ? articulo(actual).fotosIds ?? [] : [];
    let fotos = anteriores;
    if (a.galeria !== undefined) {
      if (a.fotosAnteriores && a.fotosAnteriores.join(",") !== anteriores.join(",")) {
        throw new ErrorInventario("La galería cambió. Vuelve a abrir el artículo.");
      }
      fotos = [];
      for (const elemento of a.galeria) {
        if ("id" in elemento) {
          if (!anteriores.includes(elemento.id) || fotos.includes(elemento.id)) throw new ErrorInventario("La galería cambió. Vuelve a abrir el artículo.");
          fotos.push(elemento.id);
        } else fotos.push(await insertarArchivo(c, elemento, null));
      }
    } else if (a.foto !== undefined) {
      const principal = a.foto ? await insertarArchivo(c, a.foto, null) : null;
      fotos = principal ? [principal, ...anteriores.slice(1)] : anteriores.slice(1);
    }
    const descuento = a.descuentoPorcentaje !== undefined ? a.descuentoPorcentaje : Number(actual?.descuento_porcentaje ?? 0);
    const entrega = a.entregaEstimada !== undefined ? a.entregaEstimada : (actual?.entrega_estimada ?? "");
    const [f] = await c.filas<FilaArticulo>(
      `INSERT INTO articulos_crm (id,sku,nombre,categoria,descripcion,precio,foto_id,visible,fotos_ids,tipo_catalogo,especificaciones,ficha_atencion,descuento_porcentaje,entrega_estimada)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11::jsonb,$12::jsonb,$13,$14) ON CONFLICT(id) DO UPDATE SET
         sku=excluded.sku,nombre=excluded.nombre,categoria=excluded.categoria,descripcion=excluded.descripcion,
         precio=excluded.precio,foto_id=excluded.foto_id,visible=excluded.visible,fotos_ids=excluded.fotos_ids,
         tipo_catalogo=excluded.tipo_catalogo,especificaciones=excluded.especificaciones,ficha_atencion=excluded.ficha_atencion,
         descuento_porcentaje=excluded.descuento_porcentaje,entrega_estimada=excluded.entrega_estimada RETURNING *`,
      [id,a.sku,a.nombre,a.categoria,a.descripcion,a.precio,fotos[0] ?? null,a.visible,JSON.stringify(fotos),tipo,JSON.stringify(a.especificaciones ?? actual?.especificaciones ?? {}),
        JSON.stringify(tipo === "servicio" ? a.fichaAtencion ?? actual?.ficha_atencion ?? {} : {}), descuento, entrega],
    );
    return articulo(f);
  });
}

/** Compra al costo ingresado o venta al precio ingresado. Se lleva el costo proporcional al stock. */
export async function registrarMovimiento(o: { id: string; articuloId: string; tipo: "entrada" | "venta"; cantidad: number; unitario: number }) {
  return (await abrir()).transaccion(async c => {
    const [a] = await c.filas<FilaArticulo>("SELECT * FROM articulos_crm WHERE id=$1 FOR UPDATE", [o.articuloId]);
    if (!a) throw new ErrorInventario("Ese artículo ya no existe.");
    if (a.tipo_catalogo === "servicio") throw new ErrorInventario("Los servicios no usan movimientos de stock.");
    const [anterior] = await c.filas<{ id: string; articulo_id: string; tipo: string; cantidad: number; ingreso: number; costo: number }>(
      "SELECT * FROM movimientos_crm WHERE id=$1", [o.id],
    );
    const total = o.cantidad * o.unitario;
    if (anterior) {
      if (anterior.articulo_id !== a.id || anterior.tipo !== o.tipo || anterior.cantidad !== o.cantidad ||
          Number(o.tipo === "entrada" ? anterior.costo : anterior.ingreso) !== total) throw new ErrorInventario("Ese movimiento ya se registró con otros datos.");
      return;
    }
    const entrada = o.tipo === "entrada";
    if (!entrada && o.cantidad > a.stock) throw new ErrorInventario("No hay suficiente stock para registrar esta venta.");
    const valorStock = Number(a.valor_stock);
    const costo = entrada ? total : Math.round(valorStock * (o.cantidad / a.stock));
    await c.ejecutar(
      "INSERT INTO movimientos_crm (id,articulo_id,tipo,cantidad,ingreso,costo,ts) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [o.id,a.id,o.tipo,o.cantidad,entrada ? 0 : total,costo,Date.now()],
    );
    await c.ejecutar("UPDATE articulos_crm SET stock=$2,valor_stock=$3 WHERE id=$1",
      [a.id,a.stock + (entrada ? o.cantidad : -o.cantidad),valorStock + (entrada ? costo : -costo)]);
  });
}
