const { readFileSync } = require("node:fs");
const path = require("node:path");
const http = require("node:http");

async function comprobar() {
  const crm = Number(process.env.PUERTO) || 3000;
  const estado = await new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port: crm, path: "/api/estado?solo=firma", headers: { Host: process.env.CRM_DOMINIO }, timeout: 2200 }, res => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on("timeout", () => req.destroy(new Error("CRM sin respuesta")));
    req.on("error", reject);
  });
  if (estado !== 200) throw new Error("CRM HTTP " + estado);
  let config;
  try {
    config = JSON.parse(readFileSync(path.join(process.env.DIR_MODO_PRUEBA, "estado.json"), "utf8"));
  } catch {
    console.log("CRM disponible. WAHA sin configurar");
    return;
  }
  if (config.modo !== "prueba" || !config.secreto) return;
  try {
    const puerto = Number(process.env.PUERTO_MODO_PRUEBA) || crm + 2000;
    const r = await fetch("http://127.0.0.1:" + puerto + "/diagnostico", {
      headers: { Authorization: "Bearer " + config.secreto },
      signal: AbortSignal.timeout(1800),
    });
    if (!r.ok) throw new Error("Diagnóstico no disponible");
    const d = await r.json();
    const registros = Object.fromEntries(
      ["eventos", "sinNumero", "fueraDeLista", "sinContenido", "aceptados", "rechazados", "sinAlta"]
        .map(k => [k, Number(d.recepcion?.[k]) || 0]),
    );
    console.log(JSON.stringify({ fase: d.fase, flujoAbierto: d.flujoAbierto === true, permitidos: Number(d.permitidos) || 0, ...registros }));
  } catch {
    // El CRM sigue sano si WhatsApp está apagado o espera vinculación.
    console.log("CRM disponible. Puente WAHA sin respuesta");
  }
}

async function comprobarWhisper() {
  if (!process.env.WHISPER_LOCAL_URL) return;
  const r = await fetch(process.env.WHISPER_LOCAL_URL + "/health", {
    redirect: "error",
    signal: AbortSignal.timeout(1800),
  }).catch(() => null);
  console.log(JSON.stringify({ whisperLocal: r?.ok === true }));
}

function comprobarDemo() {
  if (process.env.CRM_CARGAR_DEMO_CATALOGO !== "1") return;
  try {
    const d = JSON.parse(readFileSync(path.join(path.dirname(process.env.ARCHIVO_CLAVES), "catalogo-demo-v1.json"), "utf8"));
    const pruebas = new Set(["pendiente", "articulo-confirmado", "respuesta-no-concluyente", "modelo-no-disponible", "articulo-ausente", "enlace-invalido", "sku-distinto"]);
    console.log(JSON.stringify({ demoCatalogo: { articulos: Number(d.articulos) || 0, prompt: d.prompt === true, prueba: pruebas.has(d.prueba) ? d.prueba : "desconocida" } }));
  } catch {
    console.log("Catalogo demo: estado pendiente");
  }
}

Promise.all([comprobar(), comprobarWhisper()]).then(() => {
  comprobarDemo();
  if (process.env.CRM_CONTACTO_CONFIRMADO) {
    try {
      const r = JSON.parse(readFileSync(path.join(path.dirname(process.env.ARCHIVO_CLAVES), "unificacion-chats.json"), "utf8"));
      console.log(JSON.stringify({ unificacionChats: { reunidas: Number(r.reunidas) || 0, nombreConfirmado: r.nombreConfirmado === true } }));
    } catch {
      console.log("Unificación de chats pendiente");
    }
  }
}).catch(() => {
  console.log("El CRM aún no responde");
  process.exitCode = 1;
});
