import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { leerPendientes, reiniciarBd } from "./bd";
import { Buzon } from "./buzon";
import type { Conexion } from "./conexion";
import type { Entrante } from "./tipos";

it("recupera desde disco los turnos pendientes, agrupados y de uno en uno", async () => {
  const carpeta = mkdtempSync(path.join(os.tmpdir(), "crm-buzon-"));
  const g = globalThis as unknown as { __bd?: Promise<Conexion> };
  const anterior = g.__bd;
  const primero = new Buzon();
  const segundo = new Buzon();
  let desbloquear = () => {};
  const bloqueado = new Promise<void>(resolver => { desbloquear = resolver; });
  const procesados: string[][] = [];
  const procesar = async () => { throw new Error("Se cerró antes de atender el turno"); };
  const entrada = (wamid: string, telefono: string): Entrante => ({
    wamid: "wamid.prueba." + wamid, telefono, nombrePerfil: "Cliente", tipo: "texto", texto: wamid, ts: Date.now(),
  });
  const a = entrada("A1", "1");
  const b = entrada("B1", "2");

  const cerrar = async () => {
    const bd = g.__bd;
    g.__bd = undefined;
    await (await bd)?.cerrar();
  };

  try {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubEnv("BD_LOCAL", carpeta);
    g.__bd = undefined;
    await primero.recibir(entrada("enviado", "3"), async (l, e) => { await primero.empezarEnvio(e, l); });
    await vi.waitFor(async () => expect(await leerPendientes()).toHaveLength(0), { timeout: 7000 });
    await primero.recibir(a, procesar);
    await primero.recibir(b, procesar);
    await primero.recibir(entrada("A2", "1"), procesar);
    await primero.recibir(entrada("borrado", "4"), procesar);
    await primero.olvidar("4");

    await primero.reiniciar();
    await cerrar();
    vi.setSystemTime(Date.now() + 10 * 60_000);

    await segundo.recuperar(async (l, e) => {
      procesados.push(l.mensajes.map(m => m.texto));
      if (l.telefono === "1") await bloqueado;
      await segundo.empezarEnvio(e, l);
    });
    await vi.waitFor(() => expect(procesados).toEqual([["A1", "A2"]]));
    expect(await segundo.recibir({ ...b, ts: Date.now() }, procesar)).toBe(false);
    expect((await leerPendientes()).map(({ mensaje }) => mensaje.texto)).toEqual(["A1", "B1", "A2"]);
    desbloquear();
    await vi.waitFor(async () => expect(await leerPendientes()).toHaveLength(0));
    expect(procesados).toEqual([["A1", "A2"], ["B1"]]);

    await segundo.recibir(entrada("pendiente", "4"), procesar);
    await segundo.reiniciar(() => reiniciarBd(undefined, { ejemplos: false }));
    expect(await leerPendientes()).toEqual([]);
  } finally {
    desbloquear();
    await primero.reiniciar();
    await segundo.reiniciar();
    try { await cerrar(); }
    finally {
      g.__bd = anterior;
      vi.useRealTimers();
      vi.unstubAllEnvs();
      rmSync(carpeta, { recursive: true, force: true });
    }
  }
}, 30_000);
