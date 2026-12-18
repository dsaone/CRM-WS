import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { GET as fotoPublica } from "@/app/api/foto-articulo/route";
import { crearLead } from "./negocio";
import { abrir, guardarMutaciones } from "./bd";
import { analizarImagen, modelosMultimedia, vistaMultimedia } from "./multimedia-ia";
import { prepararArchivo, urlFotoArticulo } from "./archivos-crm";
import { buscarArticulos } from "./tienda";
import { guardarArchivoChat, guardarArticulo, leerArchivo, leerInventario, registrarMovimiento } from "./tienda-db";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("controla stock y registra ingresos, costo e inversión sin duplicar movimientos", async () => {
  const a = await guardarArticulo({ sku: randomUUID(), nombre: "Laptop escolar", categoria: "Portátiles", descripcion: "8 GB", precio: 2000000, visible: true });
  expect(buscarArticulos([a], "computadora para escuela")).toEqual([]);
  await registrarMovimiento({ id: randomUUID(), articuloId: a.id, tipo: "entrada", cantidad: 2, unitario: 1500000 });
  const venta = { id: randomUUID(), articuloId: a.id, tipo: "venta" as const, cantidad: 1, unitario: a.precio };
  await Promise.all([registrarMovimiento(venta), registrarMovimiento(venta)]);
  const p = (await leerInventario()).articulos.find(p => p.id === a.id)!;
  expect(p).toMatchObject({ stock: 1, vendidos: 1, valorStock: 1500000, costoVendido: 1500000, ingresos: 2000000, invertido: 3000000 });
  expect(buscarArticulos([p], "computadora para la escuela")).toEqual([p]);
  await expect(registrarMovimiento({ ...venta, id: randomUUID(), cantidad: 2 })).rejects.toThrow("No hay suficiente stock");
}, 15000);

it("sirve la foto de catálogo con un enlace firmado y conserva los adjuntos de chat como privados", async () => {
  vi.stubEnv("WAHA_API_KEY", "clave-solo-para-pruebas");
  vi.stubEnv("CRM_DOMINIO", "crm.example");
  const foto = prepararArchivo(Buffer.from("89504e470d0a1a0a00", "hex"), "image/png")!;
  expect(prepararArchivo(Buffer.from("<svg/>"), "image/png")).toBeNull();
  const a = await guardarArticulo({ sku: randomUUID(), nombre: "Equipo", categoria: "Computadoras", descripcion: "", precio: 1, visible: true, foto });
  const url = urlFotoArticulo(a.fotoId!)!;
  expect((await fotoPublica(new Request(url))).status).toBe(200);
  expect((await fotoPublica(new Request(url.replace("firma=", "firma=0")))).status).toBe(404);
  const lead = crearLead({ telefono: "18095550101", perfilId: "adjuntos", perfilNombre: "Prueba", nombre: "Contacto", origen: "whatsapp" });
  await guardarMutaciones([{ t: "lead", lead }, { t: "mensaje", leadId: lead.id, mensaje: { id: "foto-prueba", de: "cliente", ts: 1, texto: "Foto" } }]);
  await guardarArchivoChat(lead.id, "foto-prueba", foto);
  const [fila] = await (await abrir()).filas<{ adjunto: { id: string } }>("SELECT adjunto FROM mensajes WHERE id='foto-prueba'");
  expect(await leerArchivo(fila.adjunto.id)).toMatchObject({ mime: "image/png" });
  expect((await fotoPublica(new Request(urlFotoArticulo(fila.adjunto.id)!))).status).toBe(404);
});

it("usa una clave exclusiva de visión sin devolverla al panel y filtra el catálogo", async () => {
  vi.stubEnv("CRM_MULTIMEDIA", Buffer.from(JSON.stringify({
    imagen: { activo: true, origen: "propia", clave: "clave-falsa-de-vision", modelo: "modelo-vision-test" },
  })).toString("base64url"));
  const consulta = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("/models?")
    ? { data: [{ id: "modelo-vision-test", name: "Visión de prueba" }] }
    : { choices: [{ message: { content: "Una laptop" } }] })));
  vi.stubGlobal("fetch", consulta);
  const foto = { datos: "AA==", mime: "image/png" };
  expect(await analizarImagen(foto)).toBe("Una laptop");
  const [url, solicitud] = consulta.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toContain("/chat/completions");
  expect(solicitud.headers).toMatchObject({ Authorization: "Bearer clave-falsa-de-vision" });
  expect(JSON.parse(String(solicitud.body)).messages[1].content[0].image_url.url).toBe("data:image/png;base64,AA==");
  expect(await modelosMultimedia("audio")).toEqual([{ id: "modelo-vision-test", nombre: "Visión de prueba" }]);
  expect(consulta.mock.calls.at(-1)?.[0]).toContain("output_modalities=transcription");
  expect(JSON.stringify(vistaMultimedia())).not.toContain("clave-falsa-de-vision");
});
