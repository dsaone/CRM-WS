import { beforeEach, describe, expect, it, vi } from "vitest";
import { buzon, type Ejecucion } from "./buzon";
import type { Lote } from "./tipos";

// El buzón solo necesita saber si un mensaje ya había llegado: esa parte de la base de datos se
// prueba en bd.test.ts.
const { vistos, esperas } = vi.hoisted(() => ({ vistos: new Set<string>(), esperas: new Map<string, Promise<void>>() }));
const registrar = async (wamid: string) => {
  await esperas.get(wamid);
  return !vistos.has(wamid) && !!vistos.add(wamid);
};
vi.mock("./bd", () => ({
  registrarMensaje: (wamid: string) => registrar(wamid),
  guardarPendiente: ({ wamid }: { wamid: string }) => registrar(wamid),
  retirarPendientes: async () => {},
  borrarPendientesDe: async () => {},
}));

/** Hace que apuntar ese mensaje en la base de datos tarde hasta que se llame a la función. */
function retener(wamid: string): () => void {
  let soltar = () => {};
  esperas.set(wamid, new Promise<void>((r) => (soltar = r)));
  return soltar;
}

function mensaje(wamid: string, telefono = "34612345678") {
  return { wamid, telefono, nombrePerfil: "Ana", tipo: "texto" as const, texto: "hola", ts: Date.now() };
}

const procesados: { lote: Lote; ejecucion: Ejecucion }[] = [];
const procesar = async (lote: Lote, ejecucion: Ejecucion) => {
  procesados.push({ lote, ejecucion });
};

beforeEach(async () => {
  vi.useFakeTimers();
  await buzon.reiniciar();
  vistos.clear();
  esperas.clear();
  procesados.length = 0;
});

it("distingue el chat activo, los turnos agrupándose y los pendientes de reintento", async () => {
  let liberar = () => {};
  const bloqueado = new Promise<void>(r => { liberar = r; });
  const atender = async (l: Lote, e: Ejecucion) => {
    if (l.telefono === "A") {
      await bloqueado;
      await buzon.empezarEnvio(e, l);
    } else {
      throw new Error("Se reintentará");
    }
  };

  await buzon.recibir(mensaje("A1", "A"), atender);
  await vi.advanceTimersByTimeAsync(1500);
  await buzon.recibir({ ...mensaje("B1", "B"), nombrePerfil: "Bea" }, atender);
  await buzon.recibir({ ...mensaje("B2", "B"), nombrePerfil: "Bea" }, atender);
  expect(buzon.estado()).toMatchObject({
    activo: { telefono: "A", mensajes: 1 },
    pendientes: [{ telefono: "B", nombre: "Bea", mensajes: 2, fase: "agrupando" }],
  });
  await vi.advanceTimersByTimeAsync(1500);
  expect(buzon.estado().pendientes[0].fase).toBe("listo");
  liberar();
  await vi.advanceTimersByTimeAsync(0);
  expect(buzon.estado()).toMatchObject({
    activo: null, pendientes: [{ telefono: "B", mensajes: 2, fase: "reintento" }],
  });
  await buzon.olvidar("B");
  expect(buzon.estado()).toEqual({ activo: null, pendientes: [] });
});

describe("agrupar mensajes", () => {
  it("WAHA espera cuatro segundos tras el último fragmento y forma una sola respuesta", async () => {
    for (const parte of ["Hola", "¿Cómo estás?", "Quiero una cita"]) {
      await buzon.recibir({...mensaje("wamid.prueba."+parte), texto:parte}, procesar);
      await vi.advanceTimersByTimeAsync(3000);
      expect(procesados).toHaveLength(0);
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(procesados).toHaveLength(1);
    expect(procesados[0].lote.mensajes.map(m=>m.texto)).toEqual(["Hola","¿Cómo estás?","Quiero una cita"]);
  });

  it("varios seguidos forman un solo lote con todos", async () => {
    await buzon.recibir(mensaje("w1"), procesar);
    vi.advanceTimersByTime(1_000);
    await buzon.recibir(mensaje("w2"), procesar);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(procesados).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(600);
    expect(procesados).toHaveLength(1);
    expect(procesados[0].lote.mensajes.map((m) => m.wamid)).toEqual(["w1", "w2"]);
  });

  it("entran en el orden en que llegan, aunque apuntar uno tarde más", async () => {
    const soltar = retener("w1");
    const primero = buzon.recibir(mensaje("w1"), procesar);
    const segundo = buzon.recibir(mensaje("w2"), procesar);
    soltar();
    expect(await primero).toBe(true);
    expect(await segundo).toBe(true);
    await vi.advanceTimersByTimeAsync(1_600);
    expect(procesados[0].lote.mensajes.map((m) => m.wamid)).toEqual(["w1", "w2"]);
  });

  it("descarta los duplicados y los reintentos antiguos de Meta", async () => {
    expect(await buzon.recibir(mensaje("w1"), procesar)).toBe(true);
    expect(await buzon.recibir(mensaje("w1"), procesar)).toBe(false);
    expect(await buzon.recibir({ ...mensaje("w2"), ts: Date.now() - 600_000 }, procesar)).toBe(false);
  });
});

describe("un mensaje nuevo mientras se contesta", () => {
  it("cancela lo que aún no se ha enviado y rehace el lote con todos", async () => {
    await buzon.recibir(mensaje("w1"), procesar);
    await vi.advanceTimersByTimeAsync(1_600);
    const [primero] = procesados;

    await buzon.recibir(mensaje("w2"), procesar);
    expect(primero.ejecucion.controlador.signal.aborted).toBe(true);

    await vi.advanceTimersByTimeAsync(1_600);
    expect(procesados[1].lote.mensajes.map((m) => m.wamid)).toEqual(["w1", "w2"]);
  });

  it("si ya se está enviando no se cancela, y lo nuevo va en otro lote", async () => {
    await buzon.recibir(mensaje("w1"), procesar);
    await vi.advanceTimersByTimeAsync(1_600);
    const [primero] = procesados;
    await buzon.empezarEnvio(primero.ejecucion, primero.lote);

    await buzon.recibir(mensaje("w2"), procesar);
    expect(primero.ejecucion.controlador.signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1_600);
    expect(procesados[1].lote.mensajes.map((m) => m.wamid)).toEqual(["w2"]);
  });

  it("no afecta a otro número", async () => {
    await buzon.recibir(mensaje("w1"), procesar);
    await vi.advanceTimersByTimeAsync(1_600);
    const [primero] = procesados;
    await buzon.recibir(mensaje("w2", "34699999999"), procesar);
    expect(primero.ejecucion.controlador.signal.aborted).toBe(false);
  });
});

describe("una persona coge la conversación", () => {
  it("cancela lo que aún no se ha enviado y vuelve a pasar esos mensajes", async () => {
    await buzon.recibir(mensaje("w1"), procesar);
    await vi.advanceTimersByTimeAsync(1_600);
    const [primero] = procesados;

    buzon.tomarControl("34612345678", procesar);
    expect(primero.ejecucion.controlador.signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(procesados).toHaveLength(2);
    expect(procesados[1].lote.mensajes.map((m) => m.wamid)).toEqual(["w1"]);
  });

  it("si ya se ha enviado, o no hay nada en curso, no hace nada", async () => {
    buzon.tomarControl("34612345678", procesar);
    await buzon.recibir(mensaje("w1"), procesar);
    await vi.advanceTimersByTimeAsync(1_600);
    const [primero] = procesados;
    await buzon.empezarEnvio(primero.ejecucion, primero.lote);

    buzon.tomarControl("34612345678", procesar);
    expect(primero.ejecucion.controlador.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(procesados).toHaveLength(1);
  });
});

describe("la cola", () => {
  it("40 chats de WAHA se atienden de uno en uno y las nuevas respuestas vuelven al final", async () => {
    const orden: string[] = [];
    let activos = 0;
    let maximo = 0;
    const atender = async (l: Lote, e: Ejecucion) => {
      activos++;
      maximo = Math.max(maximo, activos);
      orden.push(l.telefono);
      expect(l.mensajes.every(m => m.telefono === l.telefono)).toBe(true);
      await buzon.empezarEnvio(e,l);
      await new Promise(r => setTimeout(r, 250));
      activos--;
    };
    const numeros = Array.from({length:40}, (_,i) => String(18090000001+i));
    for (const n of numeros) await buzon.recibir(mensaje("wamid.prueba."+n,n),atender);
    await vi.advanceTimersByTimeAsync(5000);
    expect(orden).toEqual(numeros.slice(0,5));
    for (const i of [2,0,1]) await buzon.recibir(mensaje("wamid.prueba.otra"+i,numeros[i]),atender);
    await vi.advanceTimersByTimeAsync(12000);
    expect(orden).toEqual([...numeros,numeros[2],numeros[0],numeros[1]]);
    expect(maximo).toBe(1);
    expect(buzon.hilos.size).toBe(0);
  });

  it("agrupa los mensajes nuevos sin perder la posición de un chat que ya esperaba", async () => {
    let soltar = () => {};
    const espera = new Promise<void>(r => {soltar = r;});
    const turnos: string[][] = [];
    const atender = async (l: Lote, e: Ejecucion) => {
      turnos.push(l.mensajes.map(m=>m.wamid));
      if (l.telefono === "A") await espera;
      await buzon.empezarEnvio(e,l);
    };
    for (const n of ["A","B","C"]) await buzon.recibir(mensaje(n,n),atender);
    await vi.advanceTimersByTimeAsync(2000);
    await buzon.recibir(mensaje("B2","B"),atender);
    await vi.advanceTimersByTimeAsync(2000);
    soltar();
    await vi.advanceTimersByTimeAsync(1);
    expect(turnos).toEqual([["A"],["B","B2"],["C"]]);
  });

  it("un cliente que sigue escribiendo no bloquea los chats listos", async () => {
    await buzon.recibir(mensaje("a","A"),procesar);
    await buzon.recibir(mensaje("b","B"),procesar);
    await vi.advanceTimersByTimeAsync(1200);
    await buzon.recibir(mensaje("a2","A"),procesar);
    await vi.advanceTimersByTimeAsync(500);
    expect(procesados.map(p=>p.lote.telefono)).toEqual(["B"]);
    await vi.advanceTimersByTimeAsync(1200);
    expect(procesados.map(p=>p.lote.telefono)).toEqual(["B","A"]);
  });

  it("si se interrumpe el primer chat, otro cliente listo recibe el siguiente turno", async () => {
    const orden: string[] = [];
    const atender = async (l: Lote, e: Ejecucion) => {
      orden.push(l.mensajes.map(m=>m.wamid).join("+"));
      if (orden.length === 1) {
        await new Promise<void>(fin => e.controlador.signal.addEventListener("abort", () => fin()));
        await new Promise(r=>setTimeout(r,100));
      } else await buzon.empezarEnvio(e,l);
    };
    await buzon.recibir(mensaje("a","A"),atender);
    await buzon.recibir(mensaje("b","B"),atender);
    await vi.advanceTimersByTimeAsync(2000);
    await buzon.recibir(mensaje("a2","A"),atender);
    await vi.advanceTimersByTimeAsync(50);
    expect(orden).toEqual(["a"]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(orden).toEqual(["a","b","a+a2"]);
  });

  it("procesa de uno en uno y sigue aunque uno falle", async () => {
    const orden: string[] = [];
    let terminarPrimero = () => {};
    const lento = (lote: Lote) => {
      orden.push(`empieza ${lote.telefono}`);
      if (lote.telefono !== "1") return Promise.resolve();
      return new Promise<void>((_, rechazar) => {
        terminarPrimero = () => rechazar(new Error("fallo"));
      });
    };

    await buzon.recibir(mensaje("w1", "1"), lento);
    await buzon.recibir(mensaje("w2", "2"), lento);
    await vi.advanceTimersByTimeAsync(1_600);
    expect(orden).toEqual(["empieza 1"]);

    terminarPrimero();
    await vi.advanceTimersByTimeAsync(0);
    expect(orden).toEqual(["empieza 1", "empieza 2"]);
  });
});

describe("reiniciar", () => {
  it("lo que estaba entrando en ese momento ya no cuenta", async () => {
    const soltar = retener("w1");
    const entrada = buzon.recibir(mensaje("w1"), procesar);
    buzon.reiniciar();
    soltar();
    expect(await entrada).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(procesados).toHaveLength(0);
  });

  it("cancela lo que esté en curso y descarta lo que estuviera esperando", async () => {
    await buzon.recibir(mensaje("w1"), procesar);
    await vi.advanceTimersByTimeAsync(1_600);
    const [primero] = procesados;
    await buzon.recibir(mensaje("w2", "34699999999"), procesar);

    buzon.reiniciar();

    expect(primero.ejecucion.controlador.signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(procesados).toHaveLength(1);
  });
});

describe("olvidar un número (W13: borrar sus datos)", () => {
  it("tira el lote pendiente: no se procesa al acabar el silencio", async () => {
    await buzon.recibir(mensaje("w1"), procesar);
    buzon.olvidar("34612345678");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(procesados).toHaveLength(0);
  });

  it("cancela lo que se estaba contestando y no lo rehace", async () => {
    await buzon.recibir(mensaje("w1"), procesar);
    await vi.advanceTimersByTimeAsync(1_600);
    const [primero] = procesados;
    buzon.olvidar("34612345678");
    expect(primero.ejecucion.controlador.signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(procesados).toHaveLength(1);
  });

  it("no cancela lo que ya se está enviando", async () => {
    await buzon.recibir(mensaje("w1"), procesar);
    await vi.advanceTimersByTimeAsync(1_600);
    const [primero] = procesados;
    await buzon.empezarEnvio(primero.ejecucion, primero.lote);
    buzon.olvidar("34612345678");
    expect(primero.ejecucion.controlador.signal.aborted).toBe(false);
  });

  it("los demás números siguen con su lote", async () => {
    await buzon.recibir(mensaje("w1", "34611111111"), procesar);
    await buzon.recibir(mensaje("w2", "34622222222"), procesar);
    buzon.olvidar("34611111111");
    await vi.advanceTimersByTimeAsync(1_600);
    expect(procesados).toHaveLength(1);
    expect(procesados[0].lote.telefono).toBe("34622222222");
    expect(procesados[0].lote.mensajes.map((m) => m.wamid)).toEqual(["w2"]);
  });

  it("un mensaje posterior del mismo número empieza un lote nuevo, sin los olvidados", async () => {
    await buzon.recibir(mensaje("w1"), procesar);
    buzon.olvidar("34612345678");
    await buzon.recibir(mensaje("w2"), procesar);
    await vi.advanceTimersByTimeAsync(1_600);
    expect(procesados).toHaveLength(1);
    expect(procesados[0].lote.mensajes.map((m) => m.wamid)).toEqual(["w2"]);
  });

  it("un número sin nada pendiente no falla", () => {
    expect(() => buzon.olvidar("34699999999")).not.toThrow();
  });
});
