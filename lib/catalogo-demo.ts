import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { ejecutarAgente } from "./agente";
import { prepararArchivo } from "./archivos-crm";
import { enlaceWhatsApp } from "./configuracion";
import { configuracionActiva, guardarPrompt } from "./configuracion-servidor";
import { entradaParaAgente } from "./entrada-agente";
import { crearLead } from "./negocio";
import { esPromptTienda, PROMPT_TIENDA } from "./prompt-tienda";
import { consultaDeArticulo, skuDeConsultaCatalogo, type Articulo } from "./tienda";
import { catalogoTienda, guardarArticulo, leerInventario, registrarMovimiento } from "./tienda-db";

const DATOS_DEMO = [
  {
    sku: "DEMO-NOVA14-8", nombre: "Demo · Laptop Nova 14", categoria: "Computadoras", precio: 2_450_000, stock: 6,
    descripcion: "Portátil de 14 pulgadas con 8 GB de RAM y SSD de 256 GB, pensada para clases, tareas y videollamadas.",
    fotos: ["nova-14-frente", "nova-14-lateral"], movimiento: "cd000001-dca7-4873-a102-513e03ade101",
  },
  {
    sku: "DEMO-ORION128", nombre: "Demo · Celular Orion 128", categoria: "Celulares", precio: 1_195_000, stock: 9,
    descripcion: "Teléfono de uso diario con pantalla de 6,5 pulgadas, 128 GB de almacenamiento y batería de 5.000 mAh.",
    fotos: ["orion-frente", "orion-trasera"], movimiento: "cd000002-dca7-4873-a102-513e03ade102",
  },
  {
    sku: "DEMO-NEXO7", nombre: "Demo · Hub USB-C Nexo 7", categoria: "Accesorios", precio: 189_000, stock: 14,
    descripcion: "Adaptador compacto con HDMI, USB-A, lectores SD y microSD y USB-C para carga. Verifica compatibilidad con tu equipo.",
    fotos: ["nexo-frente", "nexo-lateral"], movimiento: "cd000003-dca7-4873-a102-513e03ade103",
  },
] as const;

/** Operación activada para un despliegue concreto. El registro evita repetirla al reiniciar. */
export async function prepararCatalogoDemo(): Promise<void> {
  if (!process.env.ARCHIVO_CLAVES) throw new Error("Falta el volumen de configuración");
  const archivo = path.join(path.dirname(process.env.ARCHIVO_CLAVES), "catalogo-demo-v1.json");
  const existente = await readFile(archivo, "utf8").catch(e => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  type EstadoDemo = { articulos: number; prompt: boolean; sku: string; prueba: string };
  const estado: EstadoDemo = existente ? JSON.parse(existente) : { articulos: 0, prompt: false, sku: DATOS_DEMO[0].sku, prueba: "pendiente" };
  const guardarEstado = async () => {
    const temporal = archivo + "." + process.pid + ".tmp";
    await writeFile(temporal, JSON.stringify(estado), { mode: 0o600 });
    await rename(temporal, archivo);
  };
  if (existente) {
    if (estado.prueba !== "articulo-confirmado") {
      estado.prueba = await comprobarConsulta(estado.sku);
      await guardarEstado();
    }
    return;
  }

  const anteriores = (await leerInventario()).articulos;
  for (const { movimiento, fotos, stock, ...ficha } of DATOS_DEMO) {
    const anterior = anteriores.find(a => a.sku === ficha.sku);
    if (anterior && anterior.nombre !== ficha.nombre) throw new Error("El SKU de demostración ya pertenece a otro artículo");
    const articulo = anterior ?? await guardarArticulo({
      ...ficha, visible: true,
      descripcion: ficha.descripcion + "\n\nProducto ficticio. El precio y el stock son de demostración.",
      galeria: await Promise.all(fotos.map(async nombre => {
        const datos = await readFile(path.join(/*turbopackIgnore: true*/ process.cwd(), "assets", "catalogo-demo", nombre + ".webp"));
        const foto = prepararArchivo(datos, "image/webp");
        if (!foto) throw new Error("Una foto de la demostración no es válida");
        return foto;
      })),
    });
    await registrarMovimiento({ id: movimiento, articuloId: articulo.id, tipo: "entrada", cantidad: stock, unitario: 0 });
    estado.articulos++;
  }

  const { perfil } = await configuracionActiva();
  if (!esPromptTienda(perfil.instrucciones)) {
    const encabezado = perfil.instrucciones.match(/^#\s+[^\r\n]+/m)?.[0];
    if (!encabezado) throw new Error("No se identificó la cabecera del perfil");
    await guardarPrompt(encabezado + "\n\n" + PROMPT_TIENDA + "\n", perfil.hash);
  }
  estado.prompt = true;
  await guardarEstado();
  void comprobarConsulta(estado.sku).then(async resultado => {
    estado.prueba = resultado;
    await guardarEstado();
  }).catch(() => console.log("No se pudo registrar el resultado de la prueba del catálogo"));
}

async function comprobarConsulta(sku: string): Promise<string> {
  try {
    const [{ perfil, config }, tienda] = await Promise.all([configuracionActiva(), catalogoTienda()]);
    const a = tienda.find(p => p.sku === sku);
    if (!a) return "articulo-ausente";
    const enlace = enlaceWhatsApp("18095550100", consultaDeArticulo(a));
    if (!enlace) return "enlace-invalido";
    const mensaje = new URL(enlace).searchParams.get("text") ?? "";
    const skuConsultado = skuDeConsultaCatalogo(mensaje);
    if (skuConsultado !== a.sku) return "sku-distinto";
    const lead = crearLead({
      telefono: "18095550100", perfilId: perfil.id, perfilNombre: config.negocio.nombre, nombre: "Consulta de prueba",
      origen: "whatsapp", mensajes: [{ id: "demo-catalogo", texto: mensaje, ts: Date.now(), de: "cliente" }],
    });
    const r = await ejecutarAgente({
      ...entradaParaAgente({ perfil, config, lead, reservas: [], senal: AbortSignal.timeout(42_000) }),
      tienda, skuConsultado,
    });
    return correspondeAlArticulo(r, a) ? "articulo-confirmado" : "respuesta-no-concluyente";
  } catch {
    return "modelo-no-disponible";
  }
}

function correspondeAlArticulo(r: { texto: string; mostrarArticulos?: string[] }, a: Articulo): boolean {
  if (r.mostrarArticulos?.length) return r.mostrarArticulos.every(id => id === a.id);
  return r.texto.includes(a.sku) && r.texto.includes(a.nombre);
}
