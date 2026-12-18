import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ColaAsistente } from "@/cliente/cola-asistente";
import { fallosDeRespuesta } from "./cola-panel";
import { crearLead } from "./negocio";
import type { Bd } from "./tipos";

it("muestra el chat activo, la espera y los fallos reales en orden reciente", () => {
  const lead = crearLead({
    telefono: "18095550101", perfilId: "tienda", perfilNombre: "Tienda", nombre: "Laura", origen: "whatsapp",
    mensajes: [
      { id: "manual", de: "agente", texto: "Manual", ts: 8000, manual: true, entrega: "fallido", fallo: "Fallo manual" },
      { id: "entrega", de: "agente", texto: "Respuesta", ts: 6000, entrega: "fallido", fallo: "Número no disponible" },
      { id: "bien", de: "agente", texto: "Bien", ts: 7000, entrega: "entregado" },
    ],
    actividad: [
      { id: "fallo-envio", ts: 4000, texto: "No se ha podido contestar: Sin conexión" },
      { id: "fallo-modelo-respaldo", ts: 5000, texto: "El asistente envió una respuesta de respaldo." },
      { id: "nota", ts: 9000, texto: "Cambio normal" },
    ],
  });
  const ejemplo = { ...lead, id: "ejemplo", ejemplo: true };
  const bd: Bd = {
    leads: { [lead.id]: lead, ejemplo }, reservas: [], proyectos: [], ajustes: { leadsPrueba: false },
    cola: {
      activo: { telefono: lead.telefono, nombre: "Laura", desde: 3000, mensajes: 1 },
      pendientes: [{ telefono: "18095550102", nombre: "Alex", desde: 2000, mensajes: 2, fase: "reintento" }],
    },
  };
  expect(fallosDeRespuesta(bd.leads).map(f => f.id)).toEqual(["entrega", "fallo-modelo-respaldo", "fallo-envio"]);
  const html = renderToStaticMarkup(createElement(ColaAsistente, { bd, ahora: new Date(10_000), conectado: true, refrescar: async () => {} }));
  expect(html).toContain("Chat activo");
  expect(html).toContain("Laura");
  expect(html).toContain("Alex");
  expect(html).toContain("2 mensajes");
  expect(html).toContain("Volverá a intentarlo");
  expect(html).toContain("Número no disponible");
  expect(html).toContain("respuesta de respaldo");
  expect(html).not.toContain("Fallo manual");
});
