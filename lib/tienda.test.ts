import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { GET as fotoPublica } from "@/app/api/foto-articulo/route";
import { GET as fotoTienda } from "@/app/api/catalogo/foto/route";
import { POST as completarFicha } from "@/app/api/articulos/autocompletar/route";
import { crearLead } from "./negocio";
import { abrir, guardarMutaciones } from "./bd";
import { analizarImagen, modelosMultimedia, vistaMultimedia } from "./multimedia-ia";
import { prepararArchivo, urlFotoArticulo } from "./archivos-crm";
import { buscarArticulos, consultaDeArticulo, detalleArticulo, respuestaConsultaDeArticulo, skuDeConsultaCatalogo, urlFotoCatalogo } from "./tienda";
import { articuloVisible, catalogoTienda, guardarArchivoChat, guardarArticulo, leerArchivo, leerInventario, registrarMovimiento } from "./tienda-db";
import { abrirOportunidad, cambiarOportunidad, oportunidades, registrarOfertaEnviada, vincularComprobantesEntrantes } from "./ventas-db";
import { detectarComprobantes } from "./comprobantes";
import { avisosRenovaciones, guardarVigencia, listarRenovaciones } from "./renovaciones-db";
import { estadoRenovacion, fechaValida } from "./renovaciones";
import { ejecutarSeguimiento, guardarHorasSeguimiento, horasSeguimiento, listarContactosSeguimiento, listarSeguimientos, programarSeguimientos } from "./seguimiento-db";
import { ejecutarAvisoPago } from "./avisos-pago";
import { ESPERA_SEGUIMIENTO, VENTANA_SEGUIMIENTO } from "./seguimiento";
import * as whatsapp from "./whatsapp";
import { GET as apiVentas } from "@/app/api/ventas/route";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("espera 12 horas, programa un envío por contacto y cancela si responde antes de enviar", async () => {
  const ahora = Date.now();
  const ts = ahora - ESPERA_SEGUIMIENTO - 2000;
  const a = await guardarArticulo({ sku: randomUUID(), nombre: "ASUS para trabajo", categoria: "Computadoras",
    descripcion: "", precio: 10000, visible: true });
  await registrarMovimiento({ id: randomUUID(), articuloId: a.id, tipo: "entrada", cantidad: 1, unitario: 300 });
  async function prospecto(telefono: string, mensajeEn: number) {
    const lead = crearLead({ telefono, perfilId: "seguimiento", perfilNombre: "Tienda", nombre: "Ana Prueba", origen: "whatsapp" });
    await guardarMutaciones([{ t: "lead", lead },
      { t: "mensaje", leadId: lead.id, mensaje: { id: "c-" + telefono, de: "cliente", texto: "Es para trabajo", ts: mensajeEn } },
      { t: "mensaje", leadId: lead.id, mensaje: { id: "r-" + telefono, de: "agente", texto: "La computadora está disponible.", ts: mensajeEn + 1000, entrega: "enviado" } },
    ]);
    const id = await abrirOportunidad(lead.id, a.id);
    await registrarOfertaEnviada(id, a.precio);
    return { lead, id };
  }
  const primero = await prospecto("18095550125", ts);
  const segundo = await prospecto("18095550126", ts);
  const viejo = await prospecto("18095550127", ahora - VENTANA_SEGUIMIENTO - 1000);
  const baseHoras = await horasSeguimiento();
  await guardarHorasSeguimiento(1);
  expect((await listarSeguimientos(ahora - 10000)).some(f => f.id === primero.id)).toBe(true);
  await guardarHorasSeguimiento(baseHoras);
  expect((await listarSeguimientos(ahora - 10000)).some(f => f.id === primero.id)).toBe(false);
  expect((await listarSeguimientos(ahora - 10000, true)).some(f => f.id === primero.id)).toBe(true);
  await (await abrir()).ejecutar("UPDATE mensajes SET entrega='leido' WHERE id=$1 AND lead_id=$2", ["r-" + primero.lead.telefono, primero.lead.id]);
  expect((await listarContactosSeguimiento()).find(f => f.leadId === primero.lead.id)).toMatchObject({ compro: false, esperando: true, visto: true });
  expect((await listarContactosSeguimiento()).find(f => f.leadId === segundo.lead.id)).toMatchObject({ compro: false, esperando: true, visto: false });
  expect((await listarSeguimientos(ahora)).find(f => f.id === primero.id)?.borrador).toContain("para el trabajo");
  const r = await programarSeguimientos([{ id: primero.id },{ id: segundo.id },{ id: viejo.id }], "Hola {nombre}. ¿Seguimos con {articulo}?", ahora);
  expect(r).toEqual({ programados: 2, omitidos: [viejo.id] });
  const programados = (await listarSeguimientos(ahora)).filter(f => f.estado === "programado");
  const demora = (programados.find(f => f.id === segundo.id)?.programadoEn ?? 0) - ahora;
  expect(demora).toBeGreaterThanOrEqual(120000);
  expect(demora).toBeLessThanOrEqual(180000);
  await guardarMutaciones([{ t: "mensaje", leadId: primero.lead.id, mensaje: { id: "nueva-respuesta", de: "cliente", texto: "Ya puedo comprar", ts: ahora } }]);
  const envio = vi.spyOn(whatsapp, "enviarTexto").mockResolvedValue("wamid.seguimiento");
  try {
    await ejecutarSeguimiento(ahora);
    expect(envio).not.toHaveBeenCalled();
    expect((await listarSeguimientos(ahora)).some(f => f.id === primero.id)).toBe(false);
    expect((await oportunidades()).find(o => o.id === primero.id)?.etapa).toBe("oferta");
    await ejecutarSeguimiento(ahora + demora);
    expect(envio).toHaveBeenCalledExactlyOnceWith(segundo.lead.telefono, "Hola Ana. ¿Seguimos con ASUS para trabajo?");
  } finally { envio.mockRestore(); }
}, 30000);

it("reconoce fotos de comprobantes por caption, descripción visual o mensaje contiguo, sin asumir que cualquier foto sea un pago", () => {
  const base = { id: "img", de: "cliente" as const, ts: 2000, adjunto: { id: "foto", mime: "image/jpeg" } };
  const declara = { id: "texto", de: "cliente" as const, ts: 1000, texto: "Ya transferí" };
  const imagen = { ...base, texto: "(foto)" };
  expect(detectarComprobantes([imagen], [imagen])).toEqual([]);
  expect(detectarComprobantes([{ ...base, texto: "Adjunto el comprobante de pago" }], [])).toEqual(["img"]);
  expect(detectarComprobantes([{ ...base, texto: "(foto) [Descripción automática de la imagen: Comprobante de pago con importe y referencia.]" }], [])).toEqual(["img"]);
  expect(detectarComprobantes([imagen], [declara, imagen])).toEqual(["img"]);
  expect(detectarComprobantes([{ ...declara, ts: 3000 }], [imagen, { ...declara, ts: 3000 }])).toEqual(["img"]);
  expect(detectarComprobantes([declara, imagen, { ...imagen, id: "otra" }], [])).toEqual([]);
  expect(detectarComprobantes([{ ...base, texto: "¿Dónde envío el comprobante?" }], [])).toEqual([]);
});

it("vincula oportunidades por artículo y exige revisión humana antes de cerrar ganada", async () => {
  const lead = crearLead({ telefono: "18095550116", perfilId: "ventas", perfilNombre: "Tienda", nombre: "Cliente de prueba", origen: "whatsapp" });
  const texto = { id: "pago-1", de: "cliente" as const, texto: "Adjunto el comprobante", ts: Date.now() };
  await guardarMutaciones([{ t: "lead", lead }, { t: "mensaje", leadId: lead.id, mensaje: texto }]);
  const foto = prepararArchivo(Buffer.from("89504e470d0a1a0a00", "hex"), "image/png")!;
  await guardarArchivoChat(lead.id, texto.id, foto);
  const base = { nombre: "ASUS VivoBook E203M", categoria: "Computadoras", descripcion: "", precio: 692000, visible: true };
  const a = await guardarArticulo({ ...base, sku: randomUUID() });
  const b = await guardarArticulo({ ...base, sku: randomUUID(), nombre: "Otro equipo" });
  const nueva = await abrirOportunidad(lead.id, null);
  const [id, mismo] = await Promise.all([abrirOportunidad(lead.id, a.id, true), abrirOportunidad(lead.id, a.id, true)]);
  expect(id).toBe(nueva);
  expect(mismo).toBe(id);
  const otro = await abrirOportunidad(lead.id, b.id);
  expect(otro).not.toBe(id);
  expect((await oportunidades()).find(o => o.id === id)).toMatchObject({ articulo: a.nombre, etapa: "interes" });
  await registrarOfertaEnviada(id, a.precio);
  await registrarOfertaEnviada(otro, b.precio);
  await expect(cambiarOportunidad({ accion: "confirmar", id })).rejects.toThrow("comprobante");
  const fotos = await (await apiVentas(new Request("https://tienda.test/api/ventas?comprobantes=" + id))).json();
  expect(fotos[0]).toMatchObject({ mensajeId: texto.id });
  expect(await vincularComprobantesEntrantes(lead.id, [texto.id])).toBe("ambiguo");
  expect(await vincularComprobantesEntrantes(lead.id, [texto.id], a.id)).toBe("registrado");
  expect(await vincularComprobantesEntrantes(lead.id, [texto.id], a.id)).toBe("ninguno");
  const comprobante = { accion: "comprobante" as const, id, mensajeId: texto.id, referencia: "Referencia de prueba" };
  await Promise.all([cambiarOportunidad(comprobante), cambiarOportunidad(comprobante)]);
  const pendiente = (await oportunidades()).find(o => o.id === id)!;
  expect(pendiente).toMatchObject({ etapa: "pago", resultado: null, pagoConfirmadoEn: null, pedido: null });
  await expect(cambiarOportunidad({ accion: "completar-pedido", id })).rejects.toThrow("Confirma el pago");
  expect(pendiente.comprobantes).toHaveLength(1);
  await cambiarOportunidad({ accion: "avanzar", id: otro, etapa: "pago", importe: b.precio });
  await expect(cambiarOportunidad({ ...comprobante, id: otro })).rejects.toThrow("otra oportunidad");
  await guardarMutaciones([{ t: "etapa", leadId: lead.id, a: "persona", ts: Date.now() }]);
  await Promise.all([cambiarOportunidad({ accion: "confirmar", id, avisar: true, devolver: true }), cambiarOportunidad({ accion: "confirmar", id })]);
  expect((await oportunidades()).find(o => o.id === id)).toMatchObject({
    etapa: "cerrada", resultado: "ganada", pagoConfirmadoEn: expect.any(Number), responsable: "asistente", avisoPago: "pendiente",
    pedido: { tipo: "fisico", modalidad: null, completadoEn: null },
  });
  const aviso = vi.spyOn(whatsapp, "enviarTexto").mockResolvedValue("wamid.aviso-pago");
  try {
    expect(await ejecutarAvisoPago()).toBe(true);
    await cambiarOportunidad({ accion: "pospago", id, avisar: true });
    expect(await ejecutarAvisoPago()).toBe(false);
    expect(aviso).toHaveBeenCalledExactlyOnceWith(lead.telefono, expect.stringContaining("Confirmamos el pago"));
    expect((await oportunidades()).find(o => o.id === id)?.avisoPago).toBe("enviado");
    expect((await listarContactosSeguimiento()).find(c => c.leadId === lead.id)).toMatchObject({ compro: true, esperando: true, visto: false });
  } finally { aviso.mockRestore(); }
  await expect(cambiarOportunidad({ accion: "completar-pedido", id })).rejects.toThrow("Elige envío o retiro");
  await cambiarOportunidad({ accion: "modalidad-pedido", id, modalidad: "envio" });
  await cambiarOportunidad({ accion: "modalidad-pedido", id, modalidad: "retiro" });
  await Promise.all([cambiarOportunidad({ accion: "completar-pedido", id }), cambiarOportunidad({ accion: "completar-pedido", id })]);
  expect((await oportunidades()).find(o => o.id === id)?.pedido).toMatchObject({ tipo: "fisico", modalidad: "retiro", completadoEn: expect.any(Number) });
  await expect(cambiarOportunidad({ accion: "modalidad-pedido", id, modalidad: "envio" })).rejects.toThrow("ya se completó");
  expect((await articuloVisible(a.id))?.stock).toBe(0);
}, 20000);

it.each(["Licencias", "Suscripciones"])("deja %s pendiente de activación tras confirmar el pago", async categoria => {
  const lead = crearLead({ telefono: categoria === "Licencias" ? "18095550117" : "18095550118", perfilId: "ventas",
    perfilNombre: "Tienda", nombre: "Cliente de prueba", origen: "whatsapp" });
  const mensaje = { id: "comprobante-digital", de: "cliente" as const, texto: "(foto)", ts: 1000 };
  await guardarMutaciones([{ t: "lead", lead }, { t: "mensaje", leadId: lead.id, mensaje }]);
  await guardarArchivoChat(lead.id, mensaje.id, prepararArchivo(Buffer.from("89504e470d0a1a0a00", "hex"), "image/png")!);
  const a = await guardarArticulo({ sku: randomUUID(), nombre: "Acceso digital", categoria, descripcion: "", precio: 20000, visible: true, tipoCatalogo: "servicio" });
  const id = await abrirOportunidad(lead.id, a.id);
  await cambiarOportunidad({ accion: "avanzar", id, etapa: "pago", importe: a.precio });
  await cambiarOportunidad({ accion: "comprobante", id, mensajeId: mensaje.id, referencia: "" });
  await expect(guardarVigencia(id, "2026-12-01", "2027-01-10", "2027-01-03")).rejects.toThrow("pago confirmado");
  await cambiarOportunidad({ accion: "confirmar", id });
  expect((await oportunidades()).find(o => o.id === id)?.pedido).toEqual({ tipo: "digital", modalidad: null, completadoEn: null });
  await expect(cambiarOportunidad({ accion: "modalidad-pedido", id, modalidad: "retiro" })).rejects.toThrow("productos físicos");
  if (categoria === "Suscripciones") {
    expect((await listarRenovaciones("2027-01-03")).find(r => r.id === id)).toMatchObject({ activacion: null, vencimiento: null, diasRestantes: null });
    await expect(guardarVigencia(id, "2027-02-30", "2027-03-10", "2027-01-03")).rejects.toThrow("fechas válidas");
    await expect(guardarVigencia(id, "2026-12-01", "2026-11-30", "2027-01-03")).rejects.toThrow("posterior");
    await guardarVigencia(id, "2026-12-01", "2027-01-10", "2027-01-03");
    expect((await listarRenovaciones("2027-01-03")).find(r => r.id === id)).toMatchObject({ activacion: "2026-12-01", vencimiento: "2027-01-10", diasRestantes: 7 });
    expect(await avisosRenovaciones("2027-01-03")).toEqual({ porVencer: 1, vencidas: 0 });
    expect(await avisosRenovaciones("2027-01-11")).toEqual({ porVencer: 0, vencidas: 1 });
    expect((await oportunidades()).find(o => o.id === id)?.pedido).toMatchObject({ tipo: "digital", completadoEn: expect.any(Number) });
    await guardarVigencia(id, "2027-01-03", "2027-02-10", "2027-01-03");
    expect(await avisosRenovaciones("2027-01-03")).toEqual({ porVencer: 0, vencidas: 0 });
  } else {
    await expect(guardarVigencia(id, "2026-12-01", "2027-01-10", "2027-01-03")).rejects.toThrow("suscripción");
  }
  await cambiarOportunidad({ accion: "completar-pedido", id });
  expect((await oportunidades()).find(o => o.id === id)?.pedido).toMatchObject({ tipo: "digital", completadoEn: expect.any(Number) });
}, 20000);

it("cuenta el día de vencimiento en los avisos y valida los días del calendario", () => {
  expect([null, -1, 0, 7, 8].map(estadoRenovacion)).toEqual(["sin-fechas", "vencida", "por-vencer", "por-vencer", "vigente"]);
  expect(fechaValida("2028-02-29")).toBe(true);
  expect(fechaValida("2027-02-29")).toBe(false);
});

it("contesta en tono comercial con el equipo correcto, precio y una pregunta orientada al uso", () => {
  const a = { id: "p", sku: "CP-01", nombre: "ASUS VivoBook E203M", categoria: "Computadoras", descripcion: "",
    precio: 692000, visible: true, fotoId: null, stock: 1, especificaciones: { ram: "4 GB", almacenamiento: "64 GB eMMC" } };
  const boton = consultaDeArticulo(a);
  expect(respuestaConsultaDeArticulo(a, boton)).not.toMatch(/RAM|eMMC|almacenamiento/);
  expect(respuestaConsultaDeArticulo(a, boton)).toContain("¿La buscas para estudiar, trabajar o para otro uso?");
  expect(respuestaConsultaDeArticulo(a, boton)).not.toContain(a.sku);
  expect(respuestaConsultaDeArticulo({ ...a, stock: 0 }, boton)).toContain("se nos agotó");
});

it("guarda color y estado de computadoras y permite consultar servicios sin stock", async () => {
  const base = { nombre: "Equipo de prueba", descripcion: "", precio: 10000, visible: true };
  const equipo = await guardarArticulo({ ...base, sku: randomUUID(), categoria: "Computadoras",
    tipoCatalogo: "producto", especificaciones: { color: "Gris", estado: "Reacondicionado" } });
  const guardado = (await articuloVisible(equipo.id))!;
  expect(detalleArticulo(guardado)).toContain("Estado: Reacondicionado\nColor: Gris");
  const servicio = await guardarArticulo({ ...base, sku: randomUUID(), nombre: "Instalación de Linux",
    categoria: "Instalación", tipoCatalogo: "servicio", especificaciones: { incluye: "Instalación básica" } });
  expect(servicio.stock).toBe(0);
  expect(buscarArticulos([guardado, servicio], "instalación Linux")).toEqual([servicio]);
});

it("pide fuentes y devuelve una ficha revisable sin rellenar color, estado ni variantes desconocidas", async () => {
  vi.stubEnv("CRM_IA", "");
  vi.stubEnv("OPENROUTER_API_KEY", "clave-simulada");
  vi.stubEnv("CRM_MULTIMEDIA", Buffer.from(JSON.stringify({ catalogo: { modelo: "prueba/modelo", web: true } })).toString("base64url"));
  const fetchFalso = vi.fn()
    .mockResolvedValueOnce(Response.json({ output: [{ type: "message", content: [{
    type: "output_text", text: "El fabricante indica una pantalla de 14 pulgadas.",
    annotations: [{ type: "url_citation", url: "https://fabricante.example/ficha", title: "Ficha técnica" }],
  }] }] }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify({
      descripcion: "Equipo de 14 pulgadas.", especificaciones: { pantalla: "14 pulgadas", ram: "8 GB", color: "Negro", estado: "Nuevo" },
      variantes: { ram: ["8 GB", "16 GB", " 8 GB "], color: ["Negro", "Gris"] },
    }) } }] }));
  vi.stubGlobal("fetch", fetchFalso);
  const resultado = await completarFicha(new Request("https://tienda.test/api/articulos/autocompletar", {
    method: "POST", body: JSON.stringify({ accion: "sugerir", tipo: "producto", nombre: "Equipo de prueba",
      categoria: "Computadoras", especificaciones: { modelo: "Modelo exacto" } }),
  }));
  expect(resultado.status).toBe(200);
  expect(await resultado.json()).toEqual({
    descripcion: "Equipo de 14 pulgadas.", especificaciones: { pantalla: "14 pulgadas" }, variantes: { ram: ["8 GB", "16 GB"] },
    fuentes: [{ url: "https://fabricante.example/ficha", titulo: "Ficha técnica" }],
  });
  expect(fetchFalso.mock.calls.map(([url]) => url)).toEqual([
    "https://openrouter.ai/api/v1/responses", "https://openrouter.ai/api/v1/chat/completions",
  ]);
});

it("conserva la foto anterior, ordena la galería y solo sirve archivos del artículo visible", async () => {
  const foto = prepararArchivo(Buffer.from("89504e470d0a1a0a00", "hex"), "image/png")!;
  const datos = { sku: randomUUID(), nombre: "Laptop", categoria: "Computadoras", descripcion: "SSD", precio: 2500000, visible: true };
  const original = await guardarArticulo({ ...datos, foto });
  // Artículos de antes de la galería solo tenían foto_id.
  await (await abrir()).ejecutar("UPDATE articulos_crm SET fotos_ids='[]' WHERE id=$1", [original.id]);
  expect((await articuloVisible(original.id))?.fotosIds).toEqual([original.fotoId]);
  const a = await guardarArticulo({ ...datos, id: original.id, galeria: [foto, { id: original.fotoId! }], fotosAnteriores: [original.fotoId!] });
  const [principal, segunda] = a.fotosIds!;
  expect(a.fotoId).toBe(principal);
  expect(segunda).toBe(original.fotoId);
  const obtener = (id: string, articulo = a.id) => fotoTienda(new Request("https://tienda.test" + urlFotoCatalogo(articulo, id)));
  expect((await obtener(principal)).status).toBe(200);
  expect((await obtener(segunda)).status).toBe(200);
  expect((await obtener(principal, randomUUID())).status).toBe(404);
  await expect(guardarArticulo({ ...datos, id: a.id, galeria: [], fotosAnteriores: [segunda] })).rejects.toThrow("La galería cambió");
  await guardarArticulo({ ...datos, id: a.id, galeria: [{ id: segunda }], fotosAnteriores: [principal, segunda] });
  expect((await obtener(principal)).status).toBe(404);
  await guardarArticulo({ ...datos, id: a.id, visible: false });
  expect(await articuloVisible(a.id)).toBeNull();
  expect((await obtener(segunda)).status).toBe(404);
}, 20000);

it("mantiene el SKU exacto al abrir WhatsApp, incluso si el nombre coincide con otro artículo", () => {
  const a = { id: "a", sku: "NX+2", nombre: "Laptop Nova", precio: 300, categoria: "Laptops", descripcion: "", fotoId: null, stock: 1 };
  const b = { ...a, id: "b", sku: "NX+3", precio: 100 };
  const consulta = consultaDeArticulo(a);
  expect(skuDeConsultaCatalogo(consulta)).toBe(a.sku);
  expect(buscarArticulos([b, a], consulta)).toEqual([a]);
  expect(buscarArticulos([b, { ...a, stock: 0 }], consulta)).toEqual([]);
  expect(buscarArticulos([b], consulta)).toEqual([]);
});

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

it("guarda la ficha del servicio y solo la incluye en inventario privado y contexto del asistente", async () => {
  const fichaAtencion = { requisitos: "Indicar el plan deseado", cierre: "¿Te comparto los pasos de activación?" };
  const datos = { sku: randomUUID(), nombre: "Plan de prueba", categoria: "Suscripciones",
    descripcion: "", precio: 10000, visible: true, tipoCatalogo: "servicio" as const };
  const servicio = await guardarArticulo({ ...datos, fichaAtencion });
  expect((await catalogoTienda()).find(a => a.id === servicio.id)?.fichaAtencion).toBeUndefined();
  expect((await catalogoTienda(true)).find(a => a.id === servicio.id)?.fichaAtencion).toEqual(fichaAtencion);
  expect((await leerInventario()).articulos.find(a => a.id === servicio.id)?.fichaAtencion).toEqual(fichaAtencion);
  await guardarArticulo({ ...datos, id: servicio.id, fichaAtencion: {} });
  expect((await catalogoTienda(true)).find(a => a.id === servicio.id)?.fichaAtencion).toEqual({});
});
