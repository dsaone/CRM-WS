const { randomBytes } = require("node:crypto");
const { existsSync, writeFileSync } = require("node:fs");
if (!/^[a-z0-9.-]+$/.test(process.env.CRM_DOMINIO || "") || !/^[a-f0-9]{64}$/.test(process.env.WAHA_API_KEY || "")) {
  throw Error("Revisa CRM_DOMINIO y WAHA_API_KEY");
}
const archivo = process.env.ARCHIVO_CLAVES;
if (!existsSync(archivo)) {
  const codigo = process.env.CRM_ALTA_INICIAL || randomBytes(4).toString("hex").toUpperCase();
  if (!/^[A-F0-9]{8}$/.test(codigo)) throw Error("Código inicial no válido");
  const secreto = randomBytes(32).toString("hex");
  writeFileSync(archivo, "SESION_SECRETO="+secreto+"\nCODIGO_ALTA="+codigo+"\n", {mode:0o600,flag:"wx"});
}
