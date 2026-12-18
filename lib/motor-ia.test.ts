import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { opciones } from "./catalogo-ia";
import { ajustes, buscar, indice, leerIA, vistaIA, guardarIA, probarMotor } from "./motor-ia";
import { POST } from "@/app/api/asistente/proveedor/route";
vi.mock("./configuracion-servidor", () => ({configuracionActiva: async () => { throw Error(); }}));
let carpeta: string;
beforeEach(() => {
  carpeta = mkdtempSync(path.join(os.tmpdir(), "crm-proveedores-"));
  vi.stubEnv("ARCHIVO_CLAVES", path.join(carpeta,".env"));
  vi.stubEnv("CRM_IA", "");
});
afterEach(() => {
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
  rmSync(carpeta, { recursive: true, force: true });
});
const peticion = (d: object) => POST(new Request("http://localhost/api/asistente/proveedor", {method:"POST",body:JSON.stringify(d)}));
const secreto = "sk-prueba-secreta";
it("el catálogo de Claude distingue los esfuerzos de cada modelo", () => {
  const m = opciones("anthropic",[{id:"prueba",capabilities:{effort:{high:{supported:true},max:{supported:false}}}}]);
  expect(m[0].esfuerzos).toEqual(["high"]);
});
it("el catálogo de OpenAI descarta audio y consulta las capacidades de razonamiento", () => {
  const m = opciones("openai",[{id:"gpt-5.4"},{id:"gpt-4.1-mini"},{id:"whisper-1"}]);
  expect(m).toHaveLength(2);
  expect(m[0].esfuerzos).toEqual([]);
  expect(m[1].esfuerzos).toContain("xhigh");
  expect(ajustes("openai","medium").openai.reasoningEffort).toBe("medium");
  expect(ajustes("openai","auto").openai.reasoningEffort).toBeUndefined();
});
it("rechaza esfuerzos incompatibles y claves erróneas sin sustituir la configuración", async () => {
  await guardarIA({activo:"openrouter",cuentas:{openrouter:{clave:secreto,modelo:"ejemplo/x",esfuerzo:"low"}}});
  const antes = process.env.CRM_IA;
  expect(JSON.stringify(vistaIA(leerIA()))).not.toContain(secreto);
  const solicitud = {accion:"activar",proveedor:"openai",modelo:"gpt-4.1-mini",clave:secreto,esfuerzo:"high"};
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({data:[{id:"gpt-4.1-mini"}]})));
  expect((await peticion(solicitud)).status).toBe(400);
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({}, {status:401})));
  expect((await peticion(solicitud)).status).toBe(400);
  expect(process.env.CRM_IA).toBe(antes);
});
it("OpenRouter solo muestra modelos con herramientas y transmite el esfuerzo", async () => {
  const m = opciones("openrouter",[{id:"a"},{id:"b",supported_parameters:["tools","reasoning"]}]);
  expect(m).toHaveLength(1);
  expect(m[0].esfuerzos).toContain("high");
  const llamadas: unknown[]=[];
  vi.stubGlobal("fetch", async (_url:string,i:RequestInit) => {
    llamadas.push(JSON.parse(String(i.body)));
    return Response.json({id:"test",created:1,model:"b",choices:[{index:0,finish_reason:"tool_calls",message:{role:"assistant",content:null,tool_calls:[{id:"1",type:"function",function:{name:"confirmar",arguments:'{"texto":"ok"}'}}]}}]});
  });
  expect(await probarMotor("openrouter","b",secreto,"high")).toBe(true);
  expect(llamadas[0]).toMatchObject({ reasoning:{effort:"high"} });
});
it("Pinecone solo recibe consultas en un host de índice y devuelve el campo configurado",async()=>{
  const datos={host:"prueba.svc.region.pinecone.io",espacio:"",campo:"texto",clave:secreto};
  for(const host of ["localhost","otro.com","prueba.svc.region.pinecone.io.ejemplo.org","prueba.svc.region.pinecone.io/a"]) expect(indice.safeParse({...datos,host}).success).toBe(false);
  vi.stubGlobal("fetch",async()=>Response.json({result:{hits:[{fields:{texto:"Horario",interno:"privado"}}]}}));
  expect(await buscar(datos,"¿Cuándo abren?")).toEqual(["Horario"]);
});
it("autoriza OpenRouter, comprueba herramientas y persiste la selección sin devolver credenciales", async () => {
  vi.stubGlobal("fetch", async (url:string, init:RequestInit) => {
    if (url.endsWith("/auth/keys")) {
      expect(JSON.parse(String(init.body))).toMatchObject({code:"codigo",code_challenge_method:"S256"});
      return Response.json({key:secreto});
    }
    if (url.endsWith("/models")) return Response.json({data:[{id:"marca/modelo",supported_parameters:["tools","reasoning"]}]});
    return Response.json({id:"test",created:1,model:"marca/modelo",choices:[{index:0,finish_reason:"tool_calls",message:{role:"assistant",content:null,tool_calls:[{id:"1",type:"function",function:{name:"confirmar",arguments:'{"texto":"ok"}'}}]}}]});
  });
  const r = await peticion({accion:"activar",proveedor:"openrouter",modelo:"marca/modelo",esfuerzo:"medium",codigo:"codigo",verificador:"x".repeat(43)});
  expect(r.status).toBe(200);
  expect(await r.text()).not.toContain(secreto);
  expect(leerIA().cuentas.openrouter).toEqual({modelo:"marca/modelo",esfuerzo:"medium",clave:secreto});
});
