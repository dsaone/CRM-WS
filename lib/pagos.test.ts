import { describe, expect, it } from "vitest";
import { detectarConsultaPagos, esquemaPagos, PAGOS_VACIOS, responderPagos, type AjustesPagos, type CuentaBancaria } from "./pagos";

const cuenta = (i: number, cambios: Partial<CuentaBancaria> = {}): CuentaBancaria => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  banco: "Banco Palma", numero: `0000-000${i}`, titular: "Tienda ficticia",
  tipo: "ahorro", moneda: "DOP", activa: true, preferida: false, ...cambios,
});
const pagos: AjustesPagos = {
  cuentas: [cuenta(1), cuenta(2, { preferida: true }), cuenta(3, { moneda: "USD", preferida: true }),
    cuenta(4, { banco: "Banco Roble", activa: false }), cuenta(5, { banco: "Banco Olivo" })],
  paypal: { activa: true, correo: "pagos@example.com", enlace: "https://paypal.me/ejemplo" },
  binance: { activa: true, tipo: "id", identificador: "12345678" },
};

describe("medios de pago", () => {
  it("adjunta únicamente imágenes de los datos de pago que comparte", () => {
    const imagen = "data:image/jpeg;base64,/9j/AAAA";
    const elegidas: string[] = [];
    const conImagen = { ...pagos, cuentas: pagos.cuentas.map(c => ({ ...c, imagen })) };
    const adjuntar = (nombre: string) => elegidas.push(nombre);
    responderPagos(conImagen, { metodo: "opciones" }, adjuntar);
    expect(elegidas).toEqual([]);
    responderPagos(conImagen, { metodo: "banco", moneda: "DOP", preferida: true }, adjuntar);
    expect(elegidas).toEqual(["Banco Palma · DOP · termina en 0002"]);
    expect(esquemaPagos.safeParse(conImagen).success).toBe(true);
  });
  it("acepta listas de cero a diez y una preferida activa por moneda", () => {
    expect(esquemaPagos.safeParse(PAGOS_VACIOS).success).toBe(true);
    expect(esquemaPagos.safeParse(pagos).success).toBe(true);
    const cuentas = Array.from({ length: 11 }, (_, i) => cuenta(i));
    expect(esquemaPagos.safeParse({ ...pagos, cuentas: cuentas.slice(0, 10) }).success).toBe(true);
    expect(esquemaPagos.safeParse({ ...pagos, cuentas }).success).toBe(false);
    expect(esquemaPagos.safeParse({ ...pagos, cuentas: [cuenta(1, { preferida: true }), cuenta(2, { preferida: true })] }).success).toBe(false);
    expect(esquemaPagos.safeParse({ ...pagos, cuentas: [cuenta(1, { preferida: true, activa: false })] }).success).toBe(false);
  });

  it("elige la cuenta preferida por moneda y omite cuentas inactivas", () => {
    const consulta = detectarConsultaPagos("¿En qué cuenta puedo transferir en pesos? Me da igual el banco", "", pagos)!;
    const respuesta = responderPagos(pagos, consulta);
    expect(respuesta).toContain("Cuenta: 0000-0002\nTitular: Tienda ficticia\nTipo: Ahorros");
    expect(respuesta).not.toContain("0000-0001");
    const todas = responderPagos(pagos, { metodo: "banco", todas: true });
    expect(todas).toContain("Moneda: USD");
    expect(todas).not.toContain("0000-0004");
  });

  it("mantiene el banco elegido cuando pregunta por la moneda", () => {
    const primera = responderPagos(pagos, detectarConsultaPagos("¿Tienen cuenta en el Banco Palma?", "", pagos)!);
    expect(primera).toContain("¿En qué moneda");
    const consulta = detectarConsultaPagos("En dólares", "Soy el asistente virtual de la tienda. " + primera, pagos)!;
    expect(consulta).toMatchObject({ banco: "palma", moneda: "USD" });
    expect(responderPagos(pagos, consulta)).toContain("Cuenta: 0000-0003");
  });

  it("solo comparte identificadores activos y no trata un comprobante como una solicitud de datos", () => {
    expect(detectarConsultaPagos("Ya pagué por PayPal, aquí está el comprobante", "", pagos)).toBeUndefined();
    expect(responderPagos(pagos, { metodo: "paypal" })).toContain("https://paypal.me/ejemplo");
    expect(responderPagos(pagos, { metodo: "binance" })).toContain("Binance ID: 12345678");
    expect(responderPagos({ ...pagos, binance: { ...pagos.binance, activa: false } }, { metodo: "binance" })).not.toContain("12345678");
    expect(esquemaPagos.safeParse({ ...pagos, paypal: { ...pagos.paypal, enlace: "https://paypal.me.example.com/tienda" } }).success).toBe(false);
  });
});
