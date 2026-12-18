import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/reintentar-respuesta/route";
import { actualizarEntregas, guardarMutaciones, leerLead, reiniciarBd } from "./bd";
import { crearLead } from "./negocio";
import { enviarTexto, ErrorWhatsApp } from "./whatsapp";

vi.mock("./modo-prueba", async original => ({
  ...await original<typeof import("./modo-prueba")>(),
  modoWhatsApp: () => "prueba",
  leerModoPrueba: () => ({ permitidos: ["18095550101"] }),
}));
vi.mock("./whatsapp", async original => ({
  ...await original<typeof import("./whatsapp")>(),
  enviarTexto: vi.fn(),
}));

const lead = crearLead({
  telefono: "18095550101", perfilId: "tienda", perfilNombre: "Tienda", nombre: "Laura", origen: "whatsapp",
});
const mensajeId = "wamid.prueba.ORIGINAL";
const enviar = vi.mocked(enviarTexto);
const reintentar = (id = mensajeId) => POST(new Request("http://localhost/api/reintentar-respuesta", {
  method: "POST", body: JSON.stringify({ leadId: lead.id, mensajeId: id }),
}));

beforeEach(async () => {
  enviar.mockReset();
  await reiniciarBd(undefined, { ejemplos: false });
  await guardarMutaciones([
    { t: "lead", lead },
    { t: "mensaje", leadId: lead.id, mensaje: { id: "cliente", de: "cliente", texto: "Hola", ts: Date.now() - 1000 } },
    { t: "mensaje", leadId: lead.id, mensaje: { id: mensajeId, de: "agente", texto: "Hola, Laura", ts: Date.now(), entrega: "fallido" } },
  ]);
});

it("un clic doble y una petición posterior reservan un solo envío", async () => {
  enviar.mockResolvedValue("wamid.prueba.NUEVO");
  const respuestas = await Promise.all([reintentar(), reintentar()]);
  expect(respuestas.map(r => r.status).sort()).toEqual([200, 409]);
  expect((await reintentar()).status).toBe(409);
  expect(enviar).toHaveBeenCalledExactlyOnceWith(lead.telefono, "Hola, Laura");
  const mensajes = (await leerLead(lead.id))?.mensajes;
  expect(mensajes?.find(m => m.id === mensajeId)?.reintento).toBe("enviado");
  expect(mensajes?.find(m => m.id === "wamid.prueba.NUEVO")?.entrega).toBe("enviado");
});

it("un fallo de red deja el envío incierto y bloquea otro intento", async () => {
  enviar.mockRejectedValue(new Error("timeout después de llamar al proveedor"));
  expect((await reintentar()).status).toBe(502);
  expect((await reintentar()).status).toBe(409);
  expect(enviar).toHaveBeenCalledTimes(1);
  expect((await leerLead(lead.id))?.mensajes.find(m => m.id === mensajeId)?.reintento).toBe("incierto");
});

it("un nuevo rechazo confirmado permite revisar y reintentar ese nuevo fallo", async () => {
  enviar.mockRejectedValueOnce(new ErrorWhatsApp("Rechazado", undefined, undefined, true));
  expect((await reintentar()).status).toBe(502);
  const mensajes = (await leerLead(lead.id))?.mensajes ?? [];
  const nuevo = mensajes.find(m => m.id.startsWith("rechazo-waha-"));
  expect(nuevo?.entrega).toBe("fallido");
  expect(mensajes.find(m => m.id === mensajeId)?.reintento).toBe("rechazado");
  expect((await reintentar()).status).toBe(409);
  enviar.mockResolvedValueOnce("wamid.prueba.REENVIADO");
  expect((await reintentar(nuevo!.id)).status).toBe(200);
  expect(enviar).toHaveBeenCalledTimes(2);
});

it("un aviso de entrega prevalece sobre un fallo y bloquea el reintento", async () => {
  expect(await actualizarEntregas([{ wamid: mensajeId, estado: "entregado", ts: Date.now() }])).toBe(1);
  expect(await actualizarEntregas([{ wamid: mensajeId, estado: "fallido", ts: Date.now() }])).toBe(0);
  expect((await reintentar()).status).toBe(409);
  expect(enviar).not.toHaveBeenCalled();
});

it("respeta la baja del cliente aunque el mensaje original haya fallado", async () => {
  await guardarMutaciones([{ t: "silencio", leadId: lead.id, ts: Date.now() }]);
  expect((await reintentar()).status).toBe(409);
  expect(enviar).not.toHaveBeenCalled();
});

it("bloquea el reintento si ya salió otra respuesta", async () => {
  await guardarMutaciones([{ t: "mensaje", leadId: lead.id, mensaje: {
    id: "wamid.prueba.POSTERIOR", de: "agente", texto: "Hola, Laura", ts: Date.now() + 1, entrega: "enviado",
  } }]);
  expect((await reintentar()).status).toBe(409);
  expect(enviar).not.toHaveBeenCalled();
});
