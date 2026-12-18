import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Al arrancar (instrumentation.ts): con WhatsApp por QR (WAHA) no se abre el túnel de ngrok aunque
// haya clave; en la vía oficial, con clave, sí. Todo simulado: ni ngrok, ni Meta, ni WAHA.

vi.mock("./buzon-arranque", () => ({ recuperarBuzon: vi.fn() }));

const tunel = vi.hoisted(() => ({
  abrirTunel: vi.fn(async () => ({ abierto: true, url: "https://x.ngrok.app", error: null, desde: 1 })),
  tokenNgrok: vi.fn(() => "ngrok-de-prueba-1" as string | null),
  modoServidor: vi.fn(() => false),
  urlPublica: vi.fn(() => null),
  estadoAcceso: vi.fn(() => "desconocido"),
}));
vi.mock("./tunel", () => tunel);

const meta = vi.hoisted(() => ({ alAbrirTunel: vi.fn(async () => {}), numeroDelNegocio: vi.fn() }));
vi.mock("./meta", () => meta);

const modo = vi.hoisted(() => ({ valor: "prueba" as "prueba" | "oficial" }));
vi.mock("./modo-prueba", () => ({ wahaGestionada: () => false, modoWhatsApp: vi.fn(() => modo.valor) }));

const puente = vi.hoisted(() => ({ herramientaLista: vi.fn(() => true), arrancarPuente: vi.fn(async () => {}) }));
vi.mock("./modo-prueba-puente", () => puente);

beforeEach(() => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("BD_LOCAL", "");
  vi.stubEnv("CRM_DOMINIO", "");
  vi.stubEnv("CRM_URL_PUBLICA", "");
  vi.stubEnv("PUERTO", "8999");
  // «¿Ya estás?»: el servidor contesta a la primera.
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function arrancar(): Promise<void> {
  const { register } = await import("@/instrumentation");
  await register();
  // arrancarConexiones() no se espera: se le da hasta que mira el número del negocio.
  await vi.waitFor(() => expect(meta.numeroDelNegocio).toHaveBeenCalled());
}

describe("al arrancar", () => {
  it("con WhatsApp por QR (WAHA) no abre el túnel aunque haya clave de ngrok, y arranca el puente", async () => {
    modo.valor = "prueba";
    await arrancar();
    expect(tunel.abrirTunel).not.toHaveBeenCalled();
    expect(puente.arrancarPuente).toHaveBeenCalledTimes(1);
  });

  it("en la vía oficial, con clave de ngrok, abre el túnel y no toca WAHA", async () => {
    modo.valor = "oficial";
    await arrancar();
    expect(tunel.abrirTunel).toHaveBeenCalledTimes(1);
    expect(puente.arrancarPuente).not.toHaveBeenCalled();
  });
});
