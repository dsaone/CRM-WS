export const categoriasCatalogo = {
  producto: ["Computadoras", "Celulares", "Accesorios", "Otros productos"],
  servicio: ["Reparación", "Instalación", "Licencias", "Suscripciones", "Otros servicios"],
} as const;
export type TipoCatalogo = keyof typeof categoriasCatalogo;
export const camposCatalogo: Record<string, Record<string, string>> = {
  Computadoras: { marca: "Marca", modelo: "Modelo o código del fabricante", procesador: "Procesador", ram: "RAM", almacenamiento: "Almacenamiento", pantalla: "Pantalla", estado: "Estado", color: "Color" },
  Celulares: { marca: "Marca", modelo: "Modelo o código del fabricante", capacidad: "Capacidad", color: "Color", estado: "Estado" },
  Accesorios: { marca: "Marca", modelo: "Modelo o código del fabricante", compatibilidad: "Compatibilidad", conector: "Conector", potencia: "Potencia (W)" },
  "Otros productos": { marca: "Marca", modelo: "Modelo o código del fabricante", estado: "Estado", color: "Color" },
  Reparación: { equipo: "Equipo compatible", incluye: "Qué incluye", plazo: "Plazo estimado", diagnostico: "Precio fijo o diagnóstico" },
  Instalación: { equipo: "Equipo compatible", incluye: "Qué incluye", plazo: "Plazo estimado", diagnostico: "Precio fijo o diagnóstico" },
  Licencias: { software: "Software", plan: "Edición o plan", usuarios: "Dispositivos o usuarios", duracion: "Duración", modalidad: "Modalidad de pago" },
  Suscripciones: { software: "Software", plan: "Edición o plan", usuarios: "Dispositivos o usuarios", duracion: "Duración", modalidad: "Modalidad de pago" },
  "Otros servicios": { incluye: "Qué incluye", plazo: "Plazo estimado" },
};

export function camposDeCategoria(categoria: string): Record<string, string> {
  return Object.hasOwn(camposCatalogo, categoria) ? camposCatalogo[categoria] : {};
}
