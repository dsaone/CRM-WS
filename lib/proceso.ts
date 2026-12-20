import { analizarImagen, leerMultimedia } from "./multimedia-ia";
import { generarVoz } from "./voz-openrouter";
import { recibirArchivo } from "./medios-entrada";
import { urlFotoArticulo } from "./archivos-crm";
import { articuloVisiblePorSku, catalogoTienda, guardarArchivoChat, leerArchivo, type Foto } from "./tienda-db";
import { consultaDeTienda, detalleArticulo, disponibleArticulo, esArticuloDemo, importeTienda, skuDeConsultaCatalogo } from "./tienda";
import { abrirOportunidad, registrarOfertaEnviada, vincularComprobantesEntrantes } from "./ventas-db";
import { detectarComprobantes } from "./comprobantes";
import { esPromptTienda } from "./prompt-tienda";
import { enviarImagen, enviarVoz, escribiendo } from "./actividad-waha";
import { leerIA } from "./motor-ia";
import { nombres } from "./proveedores";
import { ejecutarAgente, RespuestaDescartada, type SalidaAgente } from "./agente";
import { aplicaReglaSpam, levantaSilencio, porQueNoContesta } from "./asistente";
import { avisarComercial } from "./aviso";
import { guardarMutaciones, idFichaPorTelefono, leerAjustesPagos, leerLead, leerReservas, mensajesDeClientesDesde } from "./bd";
import { formatoPagoWhatsApp, responderPagos } from "./pagos";
import { buzon, type Ejecucion } from "./buzon";
import { mensajeWeb, parametroSeguro, type ConfiguracionResuelta } from "./configuracion";
import { configuracionActiva } from "./configuracion-servidor";
import { entradaParaAgente } from "./entrada-agente";
import { explicar, explicarClaude, type ErrorExplicado } from "./errores";
import { avisarLlegada, avisarLlegadaFallida, marcarEscribiendo } from "./eventos";
import { esMensajeDeLaWeb, fuenteDeReferido, FUENTE_WEB } from "./fuente";
import { log, logAviso, logError, recortar } from "./log";
import { conPresentacion, crearLead, enmascararTelefono, idDeLead, necesitaPresentacion, nombreDePresentacion, pideBaja, pideBorrarDatos } from "./negocio";
import { detectarSpam } from "./spam";
import type { Entrante, Lead, Lote, Mensaje, Mutacion } from "./tipos";
import { transcribir } from "./transcripcion";
import { nombreDePila } from "./vocabulario";
import { ErrorWhatsApp, enviarTexto, marcarLeido } from "./whatsapp";

async function enviarProductos(telefono: string, leadId: string, ids: string[], porQr: boolean) {
  const vigentes = new Map((await catalogoTienda()).map(a => [a.id, a]));
  for (const id of ids.slice(0, 3)) {
    const a = vigentes.get(id);
    if (!a || !disponibleArticulo(a)) continue;
    const caption = `${a.nombre} · ${importeTienda(a.precio)}\n${detalleArticulo(a).slice(0, 750)}`.trim();
    const foto = porQr && a.fotoId ? await leerArchivo(a.fotoId, true) : null;
    try {
      const url = a.fotoId ? urlFotoArticulo(a.fotoId) : null;
      const id = foto
        ? await enviarImagen(telefono, { mime: foto.mime, ...(url ? { url } : { datos: foto.datos.replace(/\s/g, "") }) }, caption)
        : await enviarTexto(telefono, caption);
      if (id) await guardarMutaciones([{ t: "mensaje", leadId, mensaje: {
        id, de: "agente", texto: caption, ts: Date.now(), entrega: "enviado",
        ...(foto && a.fotoId ? { adjunto: { id: a.fotoId, mime: foto.mime } } : {}),
      } }]);
    } catch (error) {
      logError("al compartir un artículo", error);
      await guardarMutaciones([{ t: "actividad", leadId, id: "fallo-articulo-" + crypto.randomUUID(),
        texto: "No se ha podido contestar: WhatsApp no confirmó el envío del artículo.", ts: Date.now() }]);
    }
  }
}

const HORA_MS = 60 * 60_000;
const MOTIVO_BORRAR_DATOS = "Pide que borres sus datos";

/** Lo que se guarda de cada mensaje entrante. Un audio se guarda ya transcrito. */
async function leerEntrante(m: Entrante): Promise<{ mensaje: Mensaje; entendido: boolean; audio: boolean; archivo?: Foto | null }> {
  const base = { id: m.wamid, de: "cliente" as const, ts: m.ts };
  if (!m.mediaId || (m.tipo !== "audio" && m.tipo !== "imagen")) {
    return { mensaje: { ...base, texto: m.texto }, entendido: m.tipo === "texto", audio: false };
  }
  const archivo = await recibirArchivo(m.mediaId).catch(() => null);
  if (m.tipo === "imagen") {
    const descripcion = archivo ? await analizarImagen(archivo).catch(error => { logError("al analizar una imagen", error); return ""; }) : "";
    const tieneTexto = m.texto !== "(foto)" && !!m.texto.trim();
    const texto = [m.texto, descripcion ? "[Descripción automática de la imagen: " + descripcion + "]" : ""].filter(Boolean).join(" ");
    return { mensaje: { ...base, texto }, entendido: tieneTexto || !!descripcion, audio: false, archivo };
  }
  try {
    const texto = await transcribir(m.wamid, m.mediaId);
    if (texto) return { mensaje: { ...base, texto, audio: true }, entendido: true, audio: true, archivo };
    log("Nota de voz sin nada que se entienda");
  } catch (error) {
    logError("al transcribir una nota de voz", error);
  }
  return { mensaje: { ...base, texto: m.texto }, entendido: false, audio: true, archivo };
}

/** Un número que parezca un estado HTTP, en el error o en su causa (el APICallError del AI SDK lo lleva). */
function estadoHttp(error: unknown): { status?: number; mensaje?: string } {
  const candidatos: unknown[] = [error];
  for (let i = 0; i < candidatos.length && i < 6; i++) {
    const e = candidatos[i];
    if (typeof e !== "object" || e === null) continue;
    const o = e as Record<string, unknown>;
    const status = typeof o.statusCode === "number" ? o.statusCode : typeof o.status === "number" ? o.status : undefined;
    if (status !== undefined) {
      const partes = [o.message, o.responseBody].filter((p): p is string => typeof p === "string");
      return { status, mensaje: partes.join(" ") };
    }
    candidatos.push(o.cause, o.lastError);
  }
  return {};
}

/** Por qué no ha podido contestar Claude. Sin estado HTTP (descartada dos veces, tiempo agotado), «Algo ha fallado». */
function falloDelModelo(error: unknown): ErrorExplicado {
  if (error instanceof RespuestaDescartada) {
    return { ...explicar("desconocido"), titulo: "La respuesta del asistente no pasó la validación" };
  }
  const { status, mensaje } = estadoHttp(error);
  const p = leerIA().activo;
  if (p !== "anthropic") {
    const causa = status === 401 || status === 403 ? "revisa el acceso al modelo" : status === 429 || status === 402 ? "revisa el saldo y los límites" : "no se pudo generar una respuesta";
    return { ...explicar("desconocido"), titulo: nombres[p] + " · " + causa };
  }
  return status === undefined ? explicar("desconocido") : explicarClaude(status, mensaje);
}

// Solo para una bienvenida genérica. Respeta la presentación personalizada,
// los mensajes operativos y las respuestas que ya incluyen una presentación.
let siguienteSaludo = 0;
function bienvenida(texto: string, config: ConfiguracionResuelta): string {
  if (config.agente.frases.presentacion !== "Soy el asistente virtual de {negocio}." ||
      !/^¡?hola[!.]\s+/i.test(texto) || /asistente virtual|gracias|bienvenid/i.test(texto)) return texto;
  const formal = config.agente.trato === "usted";
  const opciones = [
    "¡Hola!",
    "Hola, gracias por escribirnos.",
    formal ? "¡Hola! Un gusto atenderle." : "¡Hola! Un gusto atenderte.",
    "Hola, gracias por contactar con nosotros.",
    formal ? "¡Hola! Qué gusto saludarle." : "¡Hola! Qué gusto saludarte.",
  ];
  const saludo = opciones[siguienteSaludo];
  siguienteSaludo = (siguienteSaludo + 1) % opciones.length;
  return texto.replace(/^¡?hola[!.]/i, saludo);
}

/** La presentación («Soy el asistente virtual de…») en la primera respuesta libre, frases fijas incluidas. */
function presentar(texto: string, lead: Lead, config: ConfiguracionResuelta, negocio: string): string {
  return necesitaPresentacion(lead.mensajes) ? conPresentacion(texto, config.agente.frases.presentacion.replace("{negocio}", negocio)) : texto;
}

/** El aviso al comercial nunca hace esperar a la respuesta ni la rompe. */
function avisarSinEsperar(lead: Lead, motivo: string, ultimoMensaje: string, config: ConfiguracionResuelta): void {
  avisarComercial(lead, motivo, ultimoMensaje, config).catch((error) => logError("al avisar al comercial", error));
}

/**
 * Procesa un lote y envía la respuesta. Lo que ha escrito el cliente se guarda al momento, para
 * que el panel lo enseñe sin esperar. Lo que decide el agente se guarda después de enviar: si se
 * cancela o falla el envío, no deja rastro y el cliente no ha leído nada que no sea cierto.
 */
export async function procesarLote(lote: Lote, ejecucion: Ejecucion): Promise<void> {
  const senal = ejecucion.controlador.signal;
  if (senal.aborted) return;

  try {
    // La transcripción empezó al entrar el webhook: aquí normalmente ya está.
    const [{ perfil, config }, entrantes] = await Promise.all([configuracionActiva(), Promise.all(lote.mensajes.map(leerEntrante))]);
    if (senal.aborted) return;
    const frases = config.agente.frases;
    const negocio = parametroSeguro(config.negocio.nombre) || perfil.nombre;
    const prefijo = config.regional.prefijo;

    let leadId = await idFichaPorTelefono(lote.telefono) ?? idDeLead(lote.telefono, perfil.id);
    const primero = lote.mensajes[0];
    const ultimo = lote.mensajes[lote.mensajes.length - 1];
    const skuConsultado = lote.mensajes.filter(m => m.tipo === "texto").map(m => skuDeConsultaCatalogo(m.texto)).findLast(Boolean);
    const previo = await leerLead(leadId);
    const nuevo = !previo;
    const nombreInicial = primero.nombrePerfil || enmascararTelefono(lote.telefono, prefijo);
    const textoNuevo = entrantes.filter(e => e.entendido).map(e => e.mensaje.texto).join(" ");
    const mensajesParaNombre = entrantes.filter((e, i) => e.entendido && lote.mensajes[i].tipo === "texto");
    const declaracion = previo?.estado === "spam" || pideBorrarDatos(textoNuevo) || pideBaja(textoNuevo)
      ? undefined
      : mensajesParaNombre.map(({ mensaje }) => ({ id: mensaje.id, nombre: nombreDePresentacion(mensaje.texto) })).findLast(d => d.nombre);

    const entrada: Mutacion[] = [];
    if (!previo) {
      // Sin nombre de perfil se guarda la máscara: el nombre sale en la terminal; el teléfono entero está en `telefono`.
      // El anuncio de Meta manda; si no, el mensaje que escribe solo el botón de la web dice que viene de ella.
      const desdeWeb = primero.tipo === "texto" &&
        (esMensajeDeLaWeb(primero.texto, consultaDeTienda(config.negocio.nombre)) || esMensajeDeLaWeb(primero.texto, mensajeWeb(config)));
      const fuente = fuenteDeReferido(primero.referido) ?? (skuConsultado || desdeWeb ? { ...FUENTE_WEB } : undefined);
      entrada.push({
        t: "lead",
        lead: crearLead({
          telefono: lote.telefono,
          perfilId: perfil.id,
          perfilNombre: config.negocio.nombre,
          nombre: nombreInicial,
          origen: "whatsapp",
          creadoEn: primero.ts,
          ...(fuente ? { fuente } : {}),
        }),
      });
    }
    for (const { mensaje } of entrantes) {
      const nombre = declaracion?.id === mensaje.id ? declaracion.nombre : undefined;
      entrada.push({ t: "mensaje", leadId, mensaje, ...(nombre ? { nombreDeclarado: { nombre, anterior: previo?.nombre ?? nombreInicial } } : {}) });
    }
    if (!previo || previo.estado === "nuevo" || previo.estado === "conversacion") {
      entrada.push({ t: "estado", leadId, estado: "conversacion", ts: ultimo.ts });
    }
    await guardarMutaciones(entrada);
    // Otra entrada del mismo número pudo crear la ficha en paralelo con este turno.
    if (nuevo) leadId = await idFichaPorTelefono(lote.telefono) ?? leadId;
    for (const { mensaje, archivo } of entrantes) {
      if (archivo) await guardarArchivoChat(leadId, mensaje.id, archivo);
    }

    // El cronómetro del panel cuenta desde que llegó el webhook, no desde que se cerró el lote.
    if (nuevo) {
      avisarLlegada({ leadId, nombre: nombreDePila(declaracion?.nombre ?? nombreInicial), canal: "whatsapp", inicio: primero.recibidoEn ?? Date.now() });
    }

    // Las tres lecturas a la vez: con la base de datos en Supabase, cada una es un viaje por internet.
    const [leido, recientes, reservas] = await Promise.all([leerLead(leadId), mensajesDeClientesDesde(Date.now() - HORA_MS), leerReservas()]);
    if (!leido || senal.aborted) return;
    let lead: Lead = leido;
    let oportunidad: { id: string; articuloId: string | null } | undefined;
    if (lead.estado !== "spam" && (skuConsultado || (nuevo && esMensajeDeLaWeb(primero.texto, consultaDeTienda(config.negocio.nombre))))) {
      try {
        const articulo = skuConsultado ? await articuloVisiblePorSku(skuConsultado) : null;
        if ((!skuConsultado || articulo) && (!articulo || !esArticuloDemo(articulo))) {
          const articuloId = articulo?.id ?? null;
          oportunidad = { id: await abrirOportunidad(leadId, articuloId, true), articuloId };
        }
      } catch (error) { logError("al registrar la oportunidad del catálogo", error); }
    }
    let comprobanteRegistrado = false;
    if (lead.estado !== "spam" && !pideBaja(textoNuevo) && !pideBorrarDatos(textoNuevo)) {
      const entradas = new Set(entrantes.map(e => e.mensaje.id));
      const comprobantes = detectarComprobantes(lead.mensajes.filter(m => entradas.has(m.id)), lead.mensajes);
      if (comprobantes.length) {
        try {
          const registro = skuConsultado && !oportunidad?.articuloId ? "sin-oportunidad"
            : await vincularComprobantesEntrantes(leadId, comprobantes, oportunidad?.articuloId);
          comprobanteRegistrado = registro === "registrado";
          if (registro === "ambiguo" || registro === "sin-oportunidad") {
            await guardarMutaciones([{ t: "actividad", leadId, id: "comprobante-sin-vincular-" + comprobantes[0],
              texto: registro === "ambiguo" ? "Comprobante recibido. Hay varias oportunidades posibles. Vincúlalo desde Ventas."
                : "Comprobante recibido. No hay una oportunidad con artículo y monto a la que se pueda vincular.",
              ts: Date.now() }]);
          }
        } catch (error) { logError("al vincular el comprobante entrante", error); }
      }
    }

    /** La primera respuesta a un lead de WhatsApp que ha llegado en este lote: lo que tardó en contestar. */
    const respuestaPrimera = (ts: number): Mutacion[] =>
      nuevo && primero.recibidoEn !== undefined ? [{ t: "respuesta", leadId, ms: Math.max(0, ts - primero.recibidoEn) }] : [];

    /** Envía una frase fija (con la presentación si es la primera) y devuelve lo que hay que guardar. */
    const enviarFija = async (texto: string): Promise<Mutacion[]> => {
      const final = presentar(texto, lead, config, negocio);
      const ts0 = Date.now();
      try {
        const wamid = await enviarTexto(lote.telefono, final);
        const ts = Date.now();
        log(`Respuesta a ${lead.nombre} (${((ts - ultimo.ts) / 1000).toFixed(1)} s): ${recortar(final)}`);
        return [
          { t: "mensaje", leadId, mensaje: { id: wamid || `${lote.loteId}-r`, de: "agente", texto: final, ts, ...(wamid ? { entrega: "enviado" as const } : {}) } },
          ...respuestaPrimera(ts),
        ];
      } catch (error) {
        const e = error instanceof ErrorWhatsApp ? error.explicado : explicar("desconocido");
        logError(`al contestar a ${lead.nombre}`, error);
        if (nuevo) avisarLlegadaFallida({ leadId, nombre: nombreDePila(lead.nombre), codigo: e.codigo, texto: e.titulo });
        if (error instanceof ErrorWhatsApp && error.rechazoConfirmado) {
          return [{ t: "mensaje", leadId, mensaje: { id: `rechazo-${ultimo.wamid.startsWith("wamid.prueba.") ? "waha" : "meta"}-${lote.loteId}`, de: "agente", texto: final, ts: ts0, entrega: "fallido", fallo: e.titulo } }];
        }
        return [{ t: "actividad", leadId, id: `fallo-${leadId}-${ts0}`, texto: `No se ha podido contestar: ${e.titulo}`, ts: ts0 }];
      }
    };

    // Quien pidió que no le escribieran y ahora escribe algo de verdad: se le vuelve a contestar.
    if (levantaSilencio(lead, textoNuevo)) {
      await guardarMutaciones([{ t: "permitir", leadId, ts: Date.now(), por: "cliente" }]);
      log(`Ha vuelto a escribir: se le puede contestar (${lead.nombre})`);
      lead = { ...lead, silenciadoEn: undefined };
    }

    // Un cliente cerrado que vuelve a escribir: una línea por cierre, el cierre no se toca y se le contesta como siempre.
    if (lead.cierre && lote.mensajes.some((m) => m.ts > (lead.cierreEn ?? 0))) {
      await guardarMutaciones([{ t: "actividad", leadId, id: `volvio-${leadId}-${lead.cierreEn}`, texto: "Ha vuelto a escribir", ts: Date.now() }]);
    }

    const motivo = porQueNoContesta(lead, config.sistema);

    // Ya lo lleva una persona, o es spam: el asistente no contesta más a este número.
    if (motivo === "persona" || motivo === "spam") {
      if (!ultimo.wamid.startsWith("wamid.prueba.")) void marcarLeido(ultimo.wamid, false);
      if (motivo === "persona" && pideBaja(textoNuevo)) await guardarMutaciones([{ t: "silencio", leadId, ts: Date.now() }]);
      log(motivo === "persona" ? `Sin respuesta, ya lo lleva una persona: ${lead.nombre}` : `Sin respuesta, es spam: ${lead.nombre}`);
      if (!(await buzon.empezarEnvio(ejecucion, lote))) return;
      return;
    }

    // Pide que borren sus datos: pasa al dueño con el motivo. El asistente nunca dice que los borra.
    if (pideBorrarDatos(textoNuevo)) {
      const ts = Date.now();
      const mutaciones: Mutacion[] = [{ t: "estado", leadId, estado: "persona", ts, motivo: MOTIVO_BORRAR_DATOS }];
      if (pideBaja(textoNuevo)) mutaciones.push({ t: "silencio", leadId, ts });
      if (config.sistema.asistente.activo && !lead.silenciadoEn) {
        void marcarLeido(ultimo.wamid, false);
        if (!(await buzon.empezarEnvio(ejecucion, lote))) return;
        mutaciones.push(...(await enviarFija(frases.borrarDatos.replace("{negocio}", negocio))));
      } else {
        if (lead.silenciadoEn) void marcarLeido(ultimo.wamid, false);
        if (!(await buzon.empezarEnvio(ejecucion, lote))) return;
      }
      await guardarMutaciones(mutaciones);
      log(`${MOTIVO_BORRAR_DATOS}: ${lead.nombre}`);
      const actualizado = (await leerLead(leadId)) ?? lead;
      avisarSinEsperar(actualizado, MOTIVO_BORRAR_DATOS, textoNuevo, config);
      return;
    }

    if (motivo === "silencio") {
      void marcarLeido(ultimo.wamid, false);
      log(`Sin respuesta: ha pedido que no le escribamos (${lead.nombre})`);
      if (!(await buzon.empezarEnvio(ejecucion, lote))) return;
      return;
    }

    // La baja: una sola confirmación (si el asistente está encendido) y nadie le vuelve a escribir.
    if (pideBaja(textoNuevo)) {
      const mutaciones: Mutacion[] = [{ t: "silencio", leadId, ts: Date.now() }];
      if (config.sistema.asistente.activo) {
        void marcarLeido(ultimo.wamid, false);
        if (!(await buzon.empezarEnvio(ejecucion, lote))) return;
        mutaciones.push(...(await enviarFija(frases.baja)));
      } else {
        if (!(await buzon.empezarEnvio(ejecucion, lote))) return;
      }
      await guardarMutaciones(mutaciones);
      log(`Ha pedido que no le escribamos: ${lead.nombre}`);
      return;
    }

    if (motivo === "pausa") {
      log(`Asistente en pausa: guardado sin responder (${lead.nombre})`);
      if (!(await buzon.empezarEnvio(ejecucion, lote))) return;
      return;
    }

    // La regla de spam va antes del modelo: no gasta nada y no depende de lo que opine. Quien ha
    // rellenado el formulario, quien añadiste tú o quien tiene una cita es un cliente: no se le aplica.
    if (aplicaReglaSpam(lead)) {
      const ahora = Date.now();
      const spam = detectarSpam(
        {
          textos: entrantes.filter((e) => e.entendido).map((e) => e.mensaje.texto),
          recientes,
          telefono: lote.telefono,
          ahora,
        },
        config.spam,
      );
      if (spam) {
        // En un envío masivo, los que llegaron antes también lo eran: ya no se les vuelve a contestar.
        const otros = (await Promise.all(spam.otros.map(async telefono => {
          const id = await idFichaPorTelefono(telefono);
          return id ? leerLead(id) : undefined;
        }))).filter(
          (otro): otro is Lead => !!otro && aplicaReglaSpam(otro) && (otro.estado === "nuevo" || otro.estado === "conversacion"),
        );
        await guardarMutaciones([lead, ...otros].map((l): Mutacion => ({ t: "estado", leadId: l.id, estado: "spam", ts: ahora, motivo: spam.motivo })));
        logAviso(`Spam, no se contesta: ${lead.nombre}. ${spam.motivo}${otros.length ? ` (y ${otros.length} más con el mismo texto)` : ""}`);
        if (!(await buzon.empezarEnvio(ejecucion, lote))) return;
        return;
      }
    }

    if (senal.aborted) return;
    if (nuevo && !skuConsultado && !oportunidad && esPromptTienda(perfil.instrucciones) && entrantes.some(e => e.entendido)) {
      try { await abrirOportunidad(leadId, null); }
      catch (error) { logError("al registrar la nueva consulta comercial", error); }
    }
    if (senal.aborted) return;
    const porQr = ultimo.wamid.startsWith("wamid.prueba.");
    const parar = porQr
      ? escribiendo(lote.telefono, lote.loteId, lote.mensajes.map(m => m.wamid), senal)
      : null;
    if (!parar) void marcarLeido(ultimo.wamid, true);
    marcarEscribiendo(lead.id, true);
    try {
      let texto: string;
      let salida: SalidaAgente | undefined;
      let fallo: ErrorExplicado | undefined;
      let imagenPago: Foto | undefined;

      const nombreEnAudio = !declaracion && entrantes.filter(e => e.audio && e.entendido)
        .map(e => nombreDePresentacion(e.mensaje.texto)).findLast(Boolean);
      if (comprobanteRegistrado) {
        texto = "Recibimos tu comprobante. El equipo revisará el pago y te avisará cuando lo haya confirmado.";
        const motivoPago = "Validar un pago o comprobante";
        salida = { texto, mutaciones: [{ t: "estado", leadId, estado: "persona", ts: Date.now(), motivo: motivoPago }],
          eventos: [], persona: motivoPago };
      } else if (nombreEnAudio && nombreEnAudio.toLocaleLowerCase("es") !== lead.nombre.toLocaleLowerCase("es")) {
        texto = "¿Me confirmas por escrito tu nombre y apellido? Puedes responder «Mi nombre es…» y añadir tu nombre completo.";
      } else if (!entrantes.some((e) => e.entendido)) {
        const soloAudios = entrantes.every((e) => e.audio);
        texto = soloAudios ? frases.audio : frases.noTexto;
        log(`${soloAudios ? "Audio que no se ha podido entender" : "Mensaje que no es texto"} de ${lead.nombre}: se le pide otra vez`);
      } else {
        try {
          const [tienda, { pagos }] = await Promise.all([catalogoTienda(true), leerAjustesPagos()]);
          salida = await ejecutarAgente({
            ...entradaParaAgente({ perfil, config, lead, reservas, senal }),
            tienda,
            pagos,
            textoParaPago: entrantes.filter((e, i) => e.entendido && (e.audio || lote.mensajes[i]?.tipo === "texto"))
              .map(e => e.mensaje.texto).join("\n"),
            skuConsultado,
            textoParaNombre: declaracion ? undefined : mensajesParaNombre.map(e => e.mensaje.texto).join("\n"),
          });
          texto = salida.texto;
        } catch (error) {
          if (senal.aborted) return;
          logError(`del agente con ${lead.nombre}`, error);
          texto = frases.fallo;
          fallo = falloDelModelo(error);
        }
      }

      if (senal.aborted) return;

      // Si se ha apagado el asistente mientras pensaba, no sale nada.
      const ahoraActiva = await configuracionActiva().catch(() => null);
      if (ahoraActiva && !ahoraActiva.config.sistema.asistente.activo) {
        log(`Asistente en pausa: guardado sin responder (${lead.nombre})`);
        if (!(await buzon.empezarEnvio(ejecucion, lote))) return;
        return;
      }
      if (senal.aborted) return;

      if (salida?.consultaPago) {
        const { pagos } = await leerAjustesPagos();
        texto = formatoPagoWhatsApp(responderPagos(pagos, salida.consultaPago, (_titulo, imagen) => {
          imagenPago ??= { mime: "image/jpeg", datos: imagen.slice("data:image/jpeg;base64,".length) };
        }));
      }

      if (porQr && salida && !salida.persona && !salida.mutaciones.some(m => m.t === "estado" && m.estado === "spam") &&
          !lead.mensajes.some(m => m.de === "agente") && /^(?:hola+|buen(?:as|os)(?: días| dias| tardes| noches)?|buen d[ií]a|qu[eé] tal|c[oó]mo est[aá]s|saludos|[\s¡!¿?,.👋])+$/iu.test(textoNuevo.trim())) {
        texto = bienvenida(texto, config);
      }
      texto = presentar(texto, lead, config, negocio);

      let voz: Foto | null = null;
      if (porQr && !salida?.consultaPago && lote.mensajes.some(m => m.tipo === "audio")) {
        const ajuste = leerMultimedia().voz;
        if (ajuste.activo && ajuste.modelo && ajuste.voz) {
          voz = await generarVoz(ajuste.modelo, ajuste.voz, texto, senal).catch(error => {
            if (!senal.aborted) logError("al generar la nota de voz del asistente", error);
            return null;
          });
        }
      }
      if (senal.aborted) return;

      // Punto sin retorno: a partir de aquí, lo que entre será un lote nuevo.
      if (!(await buzon.empezarEnvio(ejecucion, lote))) return;
      const variasCuentas = (texto.match(/^\*Cuenta:\*/gm)?.length ?? 0) > 1;
      const fotoPago = porQr && !variasCuentas && texto.length <= 1000 ? imagenPago : undefined;

      let wamid: string;
      try {
        if (voz) wamid = await enviarVoz(lote.telefono, voz.datos, voz.mime);
        else if (fotoPago) wamid = await enviarImagen(lote.telefono, fotoPago, texto);
        else wamid = await enviarTexto(lote.telefono, texto);
      } catch (error) {
        const e = error instanceof ErrorWhatsApp ? error.explicado : explicar("desconocido");
        const ts = Date.now();
        if (error instanceof ErrorWhatsApp && error.rechazoConfirmado && !salida?.mutaciones.length) {
          await guardarMutaciones([{ t: "mensaje", leadId, mensaje: { id: `rechazo-${ultimo.wamid.startsWith("wamid.prueba.") ? "waha" : "meta"}-${lote.loteId}`, de: "agente", texto, ts, entrega: "fallido", fallo: e.titulo } }]);
        } else {
          const detalle = voz ? "WhatsApp no confirmó la nota de voz. Comprueba el chat antes de reenviar." : e.titulo;
          await guardarMutaciones([{ t: "actividad", leadId, id: `fallo-${leadId}-${ts}`, texto: `No se ha podido contestar: ${detalle}`, ts }]);
        }
        if (nuevo) avisarLlegadaFallida({ leadId, nombre: nombreDePila(lead.nombre), codigo: e.codigo, texto: e.titulo });
        logError(`al contestar a ${lead.nombre}`, error);
        return;
      }
      const ts = Date.now();
      await guardarMutaciones([
        ...(salida?.mutaciones ?? []),
        { t: "mensaje", leadId, mensaje: { id: wamid || `${lote.loteId}-r`, de: "agente", texto, ts, ...(wamid ? { entrega: "enviado" as const } : {}) } },
        ...(fallo ? [{ t: "actividad", leadId, id: `fallo-modelo-${leadId}-${ts}`, texto: `El asistente envió una respuesta de respaldo. ${fallo.titulo}`, ts } satisfies Mutacion] : []),
        ...(fallo ? [] : respuestaPrimera(ts)),
      ]);
      if (voz && wamid) await guardarArchivoChat(leadId, wamid, voz).catch(error => logError("al guardar la nota de voz enviada", error));
      if (wamid && oportunidad && salida?.ofertaArticulo?.id === oportunidad.articuloId) {
        await registrarOfertaEnviada(oportunidad.id, salida.ofertaArticulo.importe).catch(error => logError("al registrar la oferta", error));
      }
      if (fotoPago && wamid) await guardarArchivoChat(leadId, wamid, fotoPago).catch(error => logError("al guardar el adjunto de pago", error));
      if (fallo && nuevo) avisarLlegadaFallida({ leadId, nombre: nombreDePila(lead.nombre), codigo: fallo.codigo, texto: fallo.titulo });

      if (salida?.mostrarArticulos?.length && !senal.aborted) {
        await enviarProductos(lote.telefono, leadId, salida.mostrarArticulos, porQr);
      }

      const ms = ts - ultimo.ts;
      log(`Respuesta a ${lead.nombre} (${(ms / 1000).toFixed(1)} s): ${salida?.consultaPago ? "Consulta sobre medios de pago" : recortar(texto)}`);
      for (const evento of salida?.eventos ?? []) {
        if (evento.startsWith("⚠")) logAviso(evento);
        else log(evento);
      }

      if (salida?.persona) {
        const actualizado = (await leerLead(leadId)) ?? lead;
        const ultimoDelCliente = entrantes.map((e) => e.mensaje.texto).join(" ");
        avisarSinEsperar(actualizado, salida.persona, ultimoDelCliente, config);
      }
    } finally {
      marcarEscribiendo(lead.id, false);
      await parar?.();
    }
  } catch (error) {
    if (!ejecucion.enviando && !senal.aborted) throw error;
    if (ejecucion.enviando) logError(`al procesar un mensaje de ${enmascararTelefono(lote.telefono)}`, error);
  }
}
