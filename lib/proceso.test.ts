import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SalidaAgente } from "./agente";
import type { Ejecucion } from "./buzon";
import { GUARDADA_VACIA, type ConfiguracionResuelta } from "./configuracion";
import type { Perfil } from "./perfil";
import { resolver } from "./presets";
import type { Entrante, Lead, Lote, Mutacion } from "./tipos";
import { PAGOS_VACIOS } from "./pagos";

// ---- Una base de datos en memoria con lo que hace guardarMutaciones ----

const bd = vi.hoisted(() => ({
  leads: new Map<string, Lead>(),
  guardadas: [] as Mutacion[][],
  actividad: new Map<string, string>(),
}));

function aplicar(m: Mutacion): void {
  if (m.t === "lead") {
    bd.leads.set(m.lead.id, structuredClone(m.lead));
    return;
  }
  const leadId = m.t === "reserva" ? m.reserva.leadId : m.leadId;
  const lead = bd.leads.get(leadId);
  if (!lead) return;
  if (m.t === "mensaje" && !lead.mensajes.some((x) => x.id === m.mensaje.id)) {
    lead.mensajes.push(structuredClone(m.mensaje));
    if (m.nombreDeclarado && lead.nombre === m.nombreDeclarado.anterior) lead.nombre = m.nombreDeclarado.nombre;
  }
  else if (m.t === "estado" && lead.estado !== "persona") {
    lead.estado = m.estado;
    if (m.motivo && m.estado === "persona") lead.motivoPersona = m.motivo;
    bd.actividad.set(`estado-${leadId}-${m.ts}`, m.motivo ?? m.estado);
  } else if (m.t === "silencio" && !lead.silenciadoEn) lead.silenciadoEn = m.ts;
  else if (m.t === "permitir" && lead.silenciadoEn) {
    delete lead.silenciadoEn;
    bd.actividad.set(`permitir-${leadId}-${m.ts}`, m.por);
  } else if (m.t === "actividad" && !bd.actividad.has(m.id)) bd.actividad.set(m.id, m.texto);
  else if (m.t === "respuesta" && lead.msPrimeraRespuesta === undefined) lead.msPrimeraRespuesta = m.ms;
  else if (m.t === "dato") lead.datos[m.campo] = m.valor;
}

vi.mock("./bd", () => ({
  leerAjustesPagos: vi.fn(async () => ({ pagos: PAGOS_VACIOS, revision: 0 })),
  idFichaPorTelefono: vi.fn(async (telefono: string) => [...bd.leads.values()].find(lead => lead.telefono === telefono)?.id),
  guardarMutaciones: vi.fn(async (ms: Mutacion[]) => {
    bd.guardadas.push(structuredClone(ms));
    for (const m of ms) aplicar(m);
  }),
  leerLead: vi.fn(async (id: string) => {
    const lead = bd.leads.get(id);
    return lead ? structuredClone(lead) : undefined;
  }),
  leerReservas: vi.fn(async () => []),
  mensajesDeClientesDesde: vi.fn(async () =>
    [...bd.leads.values()].flatMap((l) => l.mensajes.filter((m) => m.de === "cliente").map((m) => ({ telefono: l.telefono, texto: m.texto, ts: m.ts }))),
  ),
  registrarMensaje: vi.fn(async () => true),
  retirarPendientes: vi.fn(async () => {}),
}));

vi.mock("./whatsapp", async (original) => ({
  ...(await original<typeof import("./whatsapp")>()),
  enviarTexto: vi.fn(async () => "wamid.respuesta"),
  marcarLeido: vi.fn(async () => undefined),
}));

vi.mock("./aviso", () => ({ avisarComercial: vi.fn(async () => undefined) }));
vi.mock("./medios-entrada", () => ({ recibirArchivo: vi.fn(async () => null) }));
vi.mock("./tienda-db", () => ({
  catalogoTienda: vi.fn(async () => []), articuloVisiblePorSku: vi.fn(async () => null), guardarArchivoChat: vi.fn(async () => {}),
}));
vi.mock("./ventas-db", () => ({
  abrirOportunidad: vi.fn(async () => "op-1"),
  registrarOfertaEnviada: vi.fn(async () => {}),
  vincularComprobantesEntrantes: vi.fn(async () => "ninguno"),
}));
vi.mock("./voz-openrouter", () => ({ generarVoz: vi.fn() }));
vi.mock("./actividad-waha", async original => ({
  ...(await original<typeof import("./actividad-waha")>()),
  enviarVoz: vi.fn(async () => "wamid.prueba.respuesta-voz"),
  enviarImagen: vi.fn(async () => "wamid.prueba.respuesta-imagen"),
}));
vi.mock("./transcripcion", () => ({ transcribir: vi.fn(async () => "") }));
vi.mock("./configuracion-servidor", () => ({ configuracionActiva: vi.fn() }));
vi.mock("./agente", async original => ({
  ...(await original<typeof import("./agente")>()), ejecutarAgente: vi.fn(),
}));
vi.mock("./eventos", async (original) => ({
  ...(await original<typeof import("./eventos")>()),
  avisarLlegada: vi.fn(),
  avisarLlegadaFallida: vi.fn(),
  marcarEscribiendo: vi.fn(),
}));

const { ejecutarAgente, RespuestaDescartada } = await import("./agente");
const { avisarComercial } = await import("./aviso");
const { configuracionActiva } = await import("./configuracion-servidor");
const eventos = await import("./eventos");
const { ErrorWhatsApp, enviarTexto, marcarLeido } = await import("./whatsapp");
const { enmascararTelefono, idDeLead } = await import("./negocio");
const { procesarLote } = await import("./proceso");
const { transcribir } = await import("./transcripcion");
const { enviarVoz, enviarImagen } = await import("./actividad-waha");
const { leerAjustesPagos } = await import("./bd");
const { generarVoz } = await import("./voz-openrouter");
const { articuloVisiblePorSku, guardarArchivoChat } = await import("./tienda-db");
const { abrirOportunidad, registrarOfertaEnviada, vincularComprobantesEntrantes } = await import("./ventas-db");
const { recibirArchivo } = await import("./medios-entrada");

// ---- Escenario ----

const PERFIL: Perfil = { id: "estudio-de-reformas", nombre: "Estudio de reformas", instrucciones: "# Instrucciones", hash: "" };
const TELEFONO = "34612345678";
const LEAD_ID = idDeLead(TELEFONO, PERFIL.id);
const PRESENTACION = "Soy el asistente virtual de Estudio de reformas.";

function configuracion(activo = true): { perfil: Perfil; config: ConfiguracionResuelta } {
  const config = resolver({ perfil: { id: PERFIL.id, nombre: PERFIL.nombre, hash: "" }, guardada: GUARDADA_VACIA, entorno: { NOMBRE_NEGOCIO: "Estudio de reformas" } });
  config.sistema.asistente.activo = activo;
  if (!activo) config.sistema.asistente.pausadoEn = 1;
  return { perfil: PERFIL, config };
}

let vez = 0;
function lote(texto: string, extra: Partial<Entrante> = {}): Lote {
  vez++;
  const entrante: Entrante = { wamid: `wamid.c${vez}`, telefono: TELEFONO, nombrePerfil: "Laura Martínez", tipo: "texto", texto, ts: Date.now() - 1000, ...extra };
  return { loteId: `lote-${vez}`, telefono: TELEFONO, mensajes: [entrante] };
}

const ejecucion = (): Ejecucion => ({ controlador: new AbortController(), enviando: false });

async function procesar(l: Lote): Promise<Ejecucion> {
  const e = ejecucion();
  await procesarLote(l, e);
  return e;
}

function existente(campos: Partial<Lead> = {}): Lead {
  const lead: Lead = {
    id: LEAD_ID,
    telefono: TELEFONO,
    perfilId: PERFIL.id,
    perfilNombre: "Estudio de reformas",
    nombre: "Laura",
    origen: "whatsapp",
    estado: "conversacion",
    datos: {},
    mensajes: [
      { id: "c0", de: "cliente", texto: "Hola", ts: 1000 },
      { id: "a0", de: "agente", texto: `¡Hola! ${PRESENTACION} ¿Qué quieres reformar?`, ts: 2000 },
    ],
    creadoEn: 1000,
    actualizadoEn: 2000,
    cambioEstadoEn: 1000,
    huecosOfrecidos: [],
    ...campos,
  };
  bd.leads.set(lead.id, structuredClone(lead));
  return lead;
}

const respuesta = (texto: string, mutaciones: Mutacion[] = [], extra: Partial<SalidaAgente> = {}): SalidaAgente => ({ texto, mutaciones, eventos: [], ...extra });
const mutaciones = () => bd.guardadas.flat();
const enviados = () => vi.mocked(enviarTexto).mock.calls.map((c) => c[1]);
const leadGuardado = () => bd.leads.get(LEAD_ID);

beforeEach(() => {
  bd.leads.clear();
  bd.guardadas.length = 0;
  bd.actividad.clear();
  vi.clearAllMocks();
  vi.mocked(configuracionActiva).mockImplementation(async () => configuracion());
  vi.mocked(ejecutarAgente).mockResolvedValue(respuesta("¡Hola! ¿Qué quieres reformar?"));
  vi.mocked(enviarTexto).mockResolvedValue("wamid.respuesta");
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// ---- Pruebas ----

describe("procesarLote", () => {
  it.each(["asistente", "equipo", "pausa"])("registra un comprobante entrante aunque cambie quién atiende (%s)", async modo => {
    existente(modo === "equipo" ? { estado: "persona" } : {});
    if (modo === "pausa") vi.mocked(configuracionActiva).mockResolvedValue(configuracion(false));
    vi.mocked(recibirArchivo).mockResolvedValueOnce({ mime: "image/jpeg", datos: "/9j/" });
    vi.mocked(guardarArchivoChat).mockImplementationOnce(async (id, mensajeId) => {
      const guardado = bd.leads.get(id)?.mensajes.find(m => m.id === mensajeId);
      if (guardado) guardado.adjunto = { id: "foto-guardada", mime: "image/jpeg" };
    });
    vi.mocked(vincularComprobantesEntrantes).mockResolvedValueOnce("registrado");
    await procesar(lote("Adjunto el comprobante", { tipo: "imagen", mediaId: "foto", wamid: "wamid.prueba.recibo" }));
    expect(vincularComprobantesEntrantes).toHaveBeenCalledWith(LEAD_ID, ["wamid.prueba.recibo"], undefined);
    expect(ejecutarAgente).not.toHaveBeenCalled();
    if (modo === "asistente") {
      expect(enviados()[0]).toContain("El equipo revisará el pago");
      expect(leadGuardado()?.estado).toBe("persona");
    } else expect(enviarTexto).not.toHaveBeenCalled();
  });

  it.each([true,false])("vincula el SKU y avanza a oferta solo si WhatsApp confirma el envío (%s)", async enviado => {
    existente();
    const articulo = { id: "equipo-1", sku: "CP-01", nombre: "ASUS VivoBook", categoria: "Computadoras",
      descripcion: "", precio: 692000, stock: 1, fotoId: null };
    vi.mocked(articuloVisiblePorSku).mockResolvedValueOnce(articulo);
    vi.mocked(ejecutarAgente).mockResolvedValueOnce(respuesta("Tenemos la ASUS.", [], { ofertaArticulo: { id: articulo.id, importe: articulo.precio } }));
    if (!enviado) vi.mocked(enviarTexto).mockRejectedValueOnce(new Error("Envío incierto"));
    await procesar(lote("Hola, me interesa ASUS VivoBook.\nSKU del catálogo: CP-01"));
    expect(abrirOportunidad).toHaveBeenCalledWith(LEAD_ID, articulo.id, true);
    if (enviado) expect(registrarOfertaEnviada).toHaveBeenCalledWith("op-1", articulo.precio);
    else expect(registrarOfertaEnviada).not.toHaveBeenCalled();
  });

  it.each([true, false])("entrega los datos de PayPal en un solo mensaje (imagen: %s)", async conImagen => {
    existente();
    const ajustes = { revision: 1, pagos: {
      ...PAGOS_VACIOS, paypal: { activa: true, correo: "tienda@example.com", enlace: "",
        ...(conImagen ? { imagen: "data:image/jpeg;base64,/9j/AAAA" } : {}) },
    } };
    vi.mocked(leerAjustesPagos).mockResolvedValueOnce(ajustes).mockResolvedValueOnce(ajustes);
    vi.mocked(ejecutarAgente).mockResolvedValueOnce(respuesta("PayPal", [], { consultaPago: { metodo: "paypal" } }));
    await procesar(lote("Dame la cuenta de PayPal", { wamid: "wamid.prueba.pago" }));
    expect(enviarImagen).toHaveBeenCalledTimes(conImagen ? 1 : 0);
    expect(enviarTexto).toHaveBeenCalledTimes(conImagen ? 0 : 1);
    const mensaje = conImagen ? vi.mocked(enviarImagen).mock.calls[0][2] : enviados()[0];
    expect(mensaje).toContain("💳 *DATOS PARA PAGAR*");
    expect(mensaje).toContain("*Correo:* tienda@example.com");
  });

  it.each(["voz", "fallo-generacion", "envio-incierto", "texto"])("responde a la entrada con voz configurable (%s)", async caso => {
    existente();
    const audio = { datos: "SUQz", mime: "audio/mpeg" };
    vi.stubEnv("CRM_MULTIMEDIA", Buffer.from(JSON.stringify({
      voz: { activo: true, modelo: "prueba/voz", voz: "es" },
    })).toString("base64url"));
    if (caso === "fallo-generacion") vi.mocked(generarVoz).mockRejectedValueOnce(new Error("Sin saldo"));
    else vi.mocked(generarVoz).mockResolvedValueOnce(audio);
    if (caso === "envio-incierto") vi.mocked(enviarVoz).mockRejectedValueOnce(new Error("Tiempo agotado"));
    if (caso === "texto") {
      await procesar(lote("¿Cuánto cuesta?", { wamid: "wamid.prueba.texto" }));
      expect(generarVoz).not.toHaveBeenCalled();
    } else {
      vi.mocked(transcribir).mockResolvedValueOnce("¿Cuánto cuesta?");
      await procesar(lote("(audio)", { wamid: "wamid.prueba.audio", tipo: "audio", mediaId: "voz-de-prueba" }));
      expect(generarVoz).toHaveBeenCalledTimes(1);
    }
    expect(enviarTexto).toHaveBeenCalledTimes(caso === "texto" || caso === "fallo-generacion" ? 1 : 0);
    expect(enviarVoz).toHaveBeenCalledTimes(caso === "voz" || caso === "envio-incierto" ? 1 : 0);
    if (caso === "voz") {
      expect(guardarArchivoChat).toHaveBeenCalledWith(LEAD_ID, "wamid.prueba.respuesta-voz", audio);
      expect(leadGuardado()?.mensajes.at(-1)?.texto).toBe("¡Hola! ¿Qué quieres reformar?");
    }
    if (caso === "envio-incierto") expect([...bd.actividad.values()].join(" ")).toContain("WhatsApp no confirmó la nota");
  });

  it("continúa en el mismo chat al cambiar el perfil activo", async () => {
    const antes = existente();
    vi.mocked(configuracionActiva).mockResolvedValue({ ...configuracion(), perfil: { ...PERFIL, id: "otro-perfil" } });
    await procesar(lote("Quiero consultar por una computadora"));
    expect(bd.leads.size).toBe(1);
    expect(leadGuardado()?.id).toBe(antes.id);
    expect(leadGuardado()?.mensajes.some(m => m.texto.includes("computadora"))).toBe(true);
  });

  it("pide el nombre por escrito después de una nota de voz y lo guarda al confirmarlo", async () => {
    existente({ nombre: "Lucía Pérez" });
    vi.mocked(transcribir).mockResolvedValueOnce("Claro, mi nombre es Lucía Perea.");
    await procesar(lote("(audio)", { tipo: "audio", mediaId: "voz-de-prueba" }));
    expect(leadGuardado()?.nombre).toBe("Lucía Pérez");
    expect(enviados()[0]).toContain("confirmas por escrito");
    expect(ejecutarAgente).not.toHaveBeenCalled();
    await procesar(lote("Mi nombre es Lucía Pérez Díaz"));
    expect(leadGuardado()?.nombre).toBe("Lucía Pérez Díaz");
  });

  it.each(["persona", "pausa"] as const)("guarda el nombre explícito aunque el asistente no responda (%s)", async modo => {
    const estado = modo === "persona" ? "persona" : "conversacion";
    existente({ estado, nombre: "ExFo99" });
    vi.mocked(configuracionActiva).mockImplementation(async () => configuracion(modo !== "pausa"));
    await procesar(lote("Mi nombre es Andrés Salcedo", { wamid: "wamid.prueba.nombre" }));
    expect(leadGuardado()).toMatchObject({ nombre: "Andrés Salcedo", estado, telefono: TELEFONO });
    expect(ejecutarAgente).not.toHaveBeenCalled();
    expect(enviarTexto).not.toHaveBeenCalled();
  });

  it("conserva la presentación aunque falle el modelo", async () => {
    existente({ nombre: "ExFo99" });
    vi.mocked(ejecutarAgente).mockRejectedValueOnce(new Error("Sin proveedor"));
    await procesar(lote("Hola, me llamo Sofía de la Cruz. ¿Tienen computadoras?"));
    expect(leadGuardado()?.nombre).toBe("Sofía de la Cruz");
    expect(vi.mocked(ejecutarAgente).mock.calls[0][0].lead.nombre).toBe("Sofía de la Cruz");
  });

  it.each([
    ["Mi hermano se llama Juan Pérez", "texto"],
    ["Me llamo Juan", "texto"],
    ["Mi nombre es Juan Pérez", "imagen"],
    ["Mi nombre es Juan Pérez. Borra mis datos", "texto"],
  ] as const)("no usa nombres de terceros, incompletos, adjuntos ni solicitudes de borrado (%s)", async (texto, tipo) => {
    existente({ estado: "persona", nombre: "ExFo99" });
    await procesar(lote(texto, { tipo }));
    expect(leadGuardado()?.nombre).toBe("ExFo99");
  });

  it("varía las bienvenidas de WAHA, mantiene la identificación y continúa el hilo", async () => {
    for (let i=0;i<5;i++) {
      bd.leads.clear();
      await procesar(lote("Hola", {wamid:"wamid.prueba.hola"+i}));
    }
    expect(new Set(enviados()).size).toBe(5);
    for (const texto of enviados()) {
      expect(texto).toContain(PRESENTACION);
      expect(texto).toContain("¿Qué quieres reformar?");
    }
    vi.mocked(ejecutarAgente).mockResolvedValue(respuesta("¿Cuántos metros tiene la cocina?"));
    await procesar(lote("Mi cocina", {wamid:"wamid.prueba.continuar"}));
    expect(enviados()[5]).toBe("¿Cuántos metros tiene la cocina?");
  });

  it("en pausa guarda el mensaje, no contesta y no marca leído", async () => {
    vi.mocked(configuracionActiva).mockImplementation(async () => configuracion(false));
    const e = await procesar(lote("Hola, quiero reformar la cocina"));
    expect(leadGuardado()?.mensajes.map((m) => m.texto)).toEqual(["Hola, quiero reformar la cocina"]);
    expect(enviarTexto).not.toHaveBeenCalled();
    expect(marcarLeido).not.toHaveBeenCalled();
    expect(ejecutarAgente).not.toHaveBeenCalled();
    expect(e.enviando).toBe(true);
  });

  it("la baja: una confirmación, la mutación silencio y después silencio", async () => {
    existente();
    await procesar(lote("No me escribáis más, por favor"));
    expect(enviados()).toEqual(["Entendido: no te escribiremos más por aquí. Si algún día lo necesitas, escríbenos y te atendemos."]);
    expect(mutaciones().filter((m) => m.t === "silencio")).toHaveLength(1);
    expect(leadGuardado()?.silenciadoEn).toEqual(expect.any(Number));
    expect(ejecutarAgente).not.toHaveBeenCalled();

    await procesar(lote("Vale, gracias"));
    expect(enviarTexto).toHaveBeenCalledTimes(1);
    expect(leadGuardado()?.silenciadoEn).toEqual(expect.any(Number));
  });

  it("en pausa la baja se guarda sin mensaje", async () => {
    existente();
    vi.mocked(configuracionActiva).mockImplementation(async () => configuracion(false));
    await procesar(lote("No me escribáis más"));
    expect(enviarTexto).not.toHaveBeenCalled();
    expect(leadGuardado()?.silenciadoEn).toEqual(expect.any(Number));
    expect(leadGuardado()?.mensajes.filter((m) => m.de === "agente")).toHaveLength(1);
  });

  it("silenciado y «gracias»: no contesta y sigue silenciado", async () => {
    existente({ silenciadoEn: 3000 });
    await procesar(lote("Gracias 👍"));
    expect(enviarTexto).not.toHaveBeenCalled();
    expect(ejecutarAgente).not.toHaveBeenCalled();
    expect(marcarLeido).toHaveBeenCalledWith(expect.any(String), false);
    expect(mutaciones().some((m) => m.t === "permitir")).toBe(false);
    expect(leadGuardado()?.silenciadoEn).toBe(3000);
  });

  it("silenciado y una pregunta de verdad: permitir por el cliente y contesta", async () => {
    existente({ silenciadoEn: 3000 });
    vi.mocked(ejecutarAgente).mockResolvedValue(respuesta("Claro, ¿qué día te viene bien?"));
    await procesar(lote("¿Al final cuándo podéis venir?"));
    expect(mutaciones()).toContainEqual(expect.objectContaining({ t: "permitir", leadId: LEAD_ID, por: "cliente" }));
    expect(leadGuardado()?.silenciadoEn).toBeUndefined();
    expect(vi.mocked(ejecutarAgente).mock.calls[0][0].lead.silenciadoEn).toBeUndefined();
    expect(enviados()).toEqual(["Claro, ¿qué día te viene bien?"]);
  });

  it("se presenta solo en la primera respuesta", async () => {
    await procesar(lote("Hola, quiero reformar la cocina"));
    expect(enviados()[0]).toBe(`¡Hola! ${PRESENTACION} ¿Qué quieres reformar?`);
    vi.mocked(ejecutarAgente).mockResolvedValue(respuesta("¿Cuántos metros tiene?"));
    await procesar(lote("La cocina entera"));
    expect(enviados()[1]).toBe("¿Cuántos metros tiene?");
    // También las frases fijas: una foto como primer mensaje.
    bd.leads.clear();
    await procesar(lote("(foto)", { tipo: "otro", telefono: TELEFONO }));
    expect(enviados()[2]).toBe(`${PRESENTACION} ¿Me lo puedes escribir? Así no se me escapa nada`);
  });

  it("si se pausa mientras piensa, no envía nada", async () => {
    existente();
    vi.mocked(configuracionActiva).mockImplementationOnce(async () => configuracion(true)).mockImplementation(async () => configuracion(false));
    vi.mocked(ejecutarAgente).mockResolvedValue(respuesta("Perfecto, ¿cuántos metros?", [{ t: "dato", leadId: LEAD_ID, campo: "tipo", valor: "cocina", ts: 1 }]));
    const e = await procesar(lote("Quiero reformar la cocina"));
    expect(ejecutarAgente).toHaveBeenCalled();
    expect(enviarTexto).not.toHaveBeenCalled();
    expect(mutaciones().some((m) => m.t === "dato")).toBe(false);
    expect(e.enviando).toBe(true);
  });

  it("escribiendo se pone y siempre se quita, también con error", async () => {
    existente();
    await procesar(lote("Quiero reformar la cocina"));
    expect(vi.mocked(eventos.marcarEscribiendo).mock.calls).toEqual([
      [LEAD_ID, true],
      [LEAD_ID, false],
    ]);
    vi.mocked(eventos.marcarEscribiendo).mockClear();
    vi.mocked(enviarTexto).mockRejectedValue(new Error("sin red"));
    await procesar(lote("¿Hola?"));
    expect(vi.mocked(eventos.marcarEscribiendo).mock.calls).toEqual([
      [LEAD_ID, true],
      [LEAD_ID, false],
    ]);
    vi.mocked(eventos.marcarEscribiendo).mockClear();
    vi.mocked(ejecutarAgente).mockRejectedValue(new Error("fallo"));
    await procesar(lote("¿Sigues ahí?"));
    expect(vi.mocked(eventos.marcarEscribiendo).mock.calls.at(-1)).toEqual([LEAD_ID, false]);
  });

  it("un lead de WhatsApp sin nombre se guarda enmascarado", async () => {
    await procesar(lote("Hola", { nombrePerfil: "" }));
    const nombre = leadGuardado()?.nombre;
    expect(nombre).toBe(enmascararTelefono(TELEFONO, "34"));
    expect(nombre).not.toContain("612345678");
    expect(leadGuardado()?.telefono).toBe(TELEFONO);
  });

  it("un lead nuevo de WhatsApp emite llegada con la hora del webhook", async () => {
    const recibidoEn = Date.now() - 1500;
    await procesar(lote("Hola", { recibidoEn }));
    expect(eventos.avisarLlegada).toHaveBeenCalledTimes(1);
    expect(eventos.avisarLlegada).toHaveBeenCalledWith({ leadId: LEAD_ID, nombre: "Laura", canal: "whatsapp", inicio: recibidoEn });
    await procesar(lote("¿Sigues?", { recibidoEn: Date.now() }));
    expect(eventos.avisarLlegada).toHaveBeenCalledTimes(1);
  });

  it("pide borrar sus datos: pasa a ti con el motivo, contesta la frase fija y avisa", async () => {
    existente();
    await procesar(lote("Quiero que borréis mis datos"));
    expect(ejecutarAgente).not.toHaveBeenCalled();
    expect(enviados()).toEqual(["Se lo paso a Estudio de reformas para que borre tus datos."]);
    expect(mutaciones()).toContainEqual(expect.objectContaining({ t: "estado", estado: "persona", motivo: "Pide que borres sus datos" }));
    expect(leadGuardado()?.estado).toBe("persona");
    expect(leadGuardado()?.mensajes.at(-1)).toMatchObject({ de: "agente", texto: "Se lo paso a Estudio de reformas para que borre tus datos." });
    expect(avisarComercial).toHaveBeenCalledWith(expect.objectContaining({ id: LEAD_ID }), "Pide que borres sus datos", "Quiero que borréis mis datos", expect.anything());
  });

  it("pide borrar sus datos y la baja: un solo mensaje y queda silenciado", async () => {
    existente();
    await procesar(lote("Dadme de baja y que borréis mis datos"));
    expect(enviados()).toEqual(["Se lo paso a Estudio de reformas para que borre tus datos."]);
    expect(leadGuardado()?.silenciadoEn).toEqual(expect.any(Number));
    expect(leadGuardado()?.estado).toBe("persona");
    expect(avisarComercial).toHaveBeenCalledTimes(1);
  });

  it("pide borrar sus datos en pausa: pasa a ti sin contestar", async () => {
    existente();
    vi.mocked(configuracionActiva).mockImplementation(async () => configuracion(false));
    await procesar(lote("Borrad mis datos, por favor"));
    expect(enviarTexto).not.toHaveBeenCalled();
    expect(marcarLeido).not.toHaveBeenCalled();
    expect(leadGuardado()?.estado).toBe("persona");
    expect(avisarComercial).toHaveBeenCalledWith(expect.anything(), "Pide que borres sus datos", expect.any(String), expect.anything());
  });

  it("un cliente cerrado que vuelve a escribir deja una sola línea y el cierre sigue", async () => {
    existente({ cierre: "no", cierreEn: 5000, motivoCierre: "Precio" });
    await procesar(lote("Hola, al final me lo he pensado"));
    await procesar(lote("¿Podéis venir el jueves?"));
    const lineas = mutaciones().filter((m) => m.t === "actividad" && m.texto === "Ha vuelto a escribir");
    expect(lineas).toHaveLength(2);
    expect(new Set(lineas.map((m) => (m as { id: string }).id))).toEqual(new Set([`volvio-${LEAD_ID}-5000`]));
    expect([...bd.actividad.values()].filter((t) => t === "Ha vuelto a escribir")).toHaveLength(1);
    expect(leadGuardado()).toMatchObject({ cierre: "no", cierreEn: 5000 });
    expect(enviarTexto).toHaveBeenCalledTimes(2);
  });

  it("si Claude falla: disculpa, historial de respuesta de respaldo y llegada-fallida en un lead nuevo", async () => {
    vi.mocked(ejecutarAgente).mockRejectedValue(Object.assign(new Error("Overloaded"), { statusCode: 529 }));
    await procesar(lote("Hola", { recibidoEn: Date.now() }));
    expect(enviados()).toEqual([`${PRESENTACION} Recibí tu mensaje. Ahora mismo no pude preparar una respuesta.`]);
    expect(mutaciones()).toContainEqual(expect.objectContaining({ t: "actividad", texto: "El asistente envió una respuesta de respaldo. Claude está saturado ahora mismo" }));
    expect(eventos.avisarLlegadaFallida).toHaveBeenCalledWith({ leadId: LEAD_ID, nombre: "Laura", codigo: "claude.ocupado", texto: "Claude está saturado ahora mismo" });

    // La causa del AI SDK también cuenta; descartada dos veces, sin estado: «Algo ha fallado». Ya no es nuevo: sin llegada-fallida.
    vi.mocked(eventos.avisarLlegadaFallida).mockClear();
    vi.mocked(ejecutarAgente).mockRejectedValue(new Error("respuesta descartada: hora inventada"));
    await procesar(lote("¿Hola?"));
    expect(mutaciones()).toContainEqual(expect.objectContaining({ t: "actividad", texto: "El asistente envió una respuesta de respaldo. Algo ha fallado" }));
    expect(eventos.avisarLlegadaFallida).not.toHaveBeenCalled();

    vi.mocked(ejecutarAgente).mockRejectedValue(new Error("envoltorio", { cause: { statusCode: 401, message: "invalid x-api-key" } }));
    await procesar(lote("¿Sigues?"));
    expect(mutaciones()).toContainEqual(expect.objectContaining({ t: "actividad", texto: "El asistente envió una respuesta de respaldo. Esa clave no es válida" }));
  });

  it("distingue una respuesta descartada de un corte de WhatsApp", async () => {
    vi.mocked(ejecutarAgente).mockRejectedValue(new RespuestaDescartada("hora inventada"));
    await procesar(lote("¿Qué fechas tienen?"));
    expect(enviados()[0]).toContain("Recibí tu mensaje.");
    expect(enviados()[0]).not.toContain("¿Me lo repites?");
    expect(mutaciones()).toContainEqual(expect.objectContaining({
      t: "actividad", texto: "El asistente envió una respuesta de respaldo. La respuesta del asistente no pasó la validación",
    }));
  });

  it("si Meta falla al enviar: historial y nada más", async () => {
    vi.mocked(ejecutarAgente).mockResolvedValue(respuesta("¿Cuántos metros?", [{ t: "dato", leadId: LEAD_ID, campo: "tipo", valor: "cocina", ts: 1 }]));
    vi.mocked(enviarTexto).mockRejectedValue(new ErrorWhatsApp("Ese número no puede recibir WhatsApp. Compruébalo con el cliente.", 131026));
    await procesar(lote("Quiero reformar la cocina", { recibidoEn: Date.now() }));
    const guardado = leadGuardado();
    expect(guardado?.mensajes.filter((m) => m.de === "agente")).toHaveLength(0);
    expect(guardado?.datos).toEqual({});
    expect(guardado?.msPrimeraRespuesta).toBeUndefined();
    expect(mutaciones()).toContainEqual(expect.objectContaining({ t: "actividad", texto: "No se ha podido contestar: Ese número no puede recibir WhatsApp" }));
    expect(eventos.avisarLlegadaFallida).toHaveBeenCalledWith(expect.objectContaining({ codigo: "meta.numero" }));
  });

  it("un rechazo confirmado conserva el texto de respuesta para un reintento manual", async () => {
    vi.mocked(ejecutarAgente).mockResolvedValue(respuesta("¿Cuántos metros?"));
    vi.mocked(enviarTexto).mockRejectedValue(new ErrorWhatsApp("Rechazado", undefined, undefined, true));
    await procesar(lote("Hola", { wamid: "wamid.prueba.entrada" }));
    expect(leadGuardado()?.mensajes).toContainEqual(expect.objectContaining({
      id: expect.stringMatching(/^rechazo-waha-/),
      entrega: "fallido",
      texto: PRESENTACION + " ¿Cuántos metros?",
    }));
  });

  it("msPrimeraRespuesta se guarda una vez y no con la disculpa", async () => {
    await procesar(lote("Hola", { recibidoEn: Date.now() - 4000 }));
    const primeras = mutaciones().filter((m) => m.t === "respuesta");
    expect(primeras).toHaveLength(1);
    expect((primeras[0] as { ms: number }).ms).toBeGreaterThanOrEqual(4000);
    expect(leadGuardado()?.mensajes.at(-1)).toMatchObject({ id: "wamid.respuesta", de: "agente", entrega: "enviado" });
    await procesar(lote("Una cocina", { recibidoEn: Date.now() }));
    expect(mutaciones().filter((m) => m.t === "respuesta")).toHaveLength(1);

    // Un lead nuevo cuya primera respuesta es la disculpa: no cuenta.
    bd.leads.clear();
    bd.guardadas.length = 0;
    vi.mocked(ejecutarAgente).mockRejectedValue(new Error("fallo"));
    await procesar(lote("Hola", { recibidoEn: Date.now() }));
    expect(mutaciones().filter((m) => m.t === "respuesta")).toHaveLength(0);
  });

  it("la regla de spam no se aplica a quien añadiste tú", async () => {
    const SPAM = "Gana dinero desde casa con nuestra oferta exclusiva: https://bit.ly/abc123";
    existente({ origen: "manual", estado: "nuevo", mensajes: [] });
    await procesar(lote(SPAM));
    expect(leadGuardado()?.estado).not.toBe("spam");
    expect(ejecutarAgente).toHaveBeenCalledTimes(1);

    bd.leads.clear();
    existente({ origen: "whatsapp", estado: "nuevo", mensajes: [] });
    await procesar(lote(SPAM));
    expect(leadGuardado()?.estado).toBe("spam");
    expect(ejecutarAgente).toHaveBeenCalledTimes(1);
  });

  it("el mensaje del botón de la web: el cliente nuevo viene de tu web y se le contesta con un texto normal", async () => {
    // Con otros signos, en minúscula y con un emoji al final sigue siendo el mensaje del botón.
    await procesar(lote("hola quiero pedir presupuesto para una reforma 🙂", { recibidoEn: Date.now() - 500 }));
    expect(leadGuardado()?.fuente).toEqual({ tipo: "web" });
    expect(leadGuardado()?.origen).toBe("whatsapp");
    expect(enviados()).toHaveLength(1);
    expect(leadGuardado()?.msPrimeraRespuesta).toEqual(expect.any(Number));
  });

  it("el botón de la web: un texto con otras palabras, un anuncio o un cliente que ya existía no son de la web", async () => {
    await procesar(lote("Hola, quiero pedir presupuesto para una reforma del baño"));
    expect(leadGuardado()?.fuente).toBeUndefined();

    bd.leads.clear();
    await procesar(lote("Hola, quiero pedir presupuesto para una reforma.", { referido: { source_type: "ad", headline: "Reforma tu baño" } }));
    expect(leadGuardado()?.fuente).toEqual({ tipo: "anuncio", plataforma: "Meta", anuncio: "Reforma tu baño" });

    bd.leads.clear();
    existente();
    await procesar(lote("Hola, quiero pedir presupuesto para una reforma."));
    expect(leadGuardado()?.fuente).toBeUndefined();
  });

  it("el botón de la web con un mensaje propio que nombra al negocio", async () => {
    vi.mocked(configuracionActiva).mockImplementation(async () => {
      const c = configuracion();
      c.config.web = { entrada: "whatsapp", mensaje: "Hola {negocio}, quiero cita" };
      return c;
    });
    await procesar(lote("Hola Estudio de reformas, quiero cita!"));
    expect(leadGuardado()?.fuente).toEqual({ tipo: "web" });
  });
});
