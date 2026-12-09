import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { performance } from "node:perf_hooks";
import { RepositorioMonitoreoMemoria } from "../src/modulos/monitoreo/index.js";

const COLABORADOR = "00000252115";
const CARRERAS = [
  "Ingeniería en Software",
  "Ingeniería Industrial",
  "Ingeniería en Mecatrónica",
  "Licenciatura en Administración",
];
const PREPARATORIAS = [
  "CBTIS 37",
  "COBACH 1",
  "CBTIS 188",
  "CECyTE Esperanza",
  "CONALEP",
  "La Salle",
];
const PERIODOS = ["2027-1", "2026-2", "2026-1"];
const ESTADOS = ["EN_REVISION", "RECIBIDA", "ACEPTADA", "RECHAZADA"];
const SEMAFOROS = ["ROJO", "NARANJA", "AMARILLO", "VERDE"];

function crearAspirantes(total) {
  const base = Date.parse("2026-08-01T08:00:00.000Z");
  return Array.from({ length: total }, (_, indice) => {
    const id = `asp-${String(indice + 1).padStart(6, "0")}`;
    const fecha = new Date(base + indice * 60_000).toISOString();
    return {
      id,
      folioSolicitud: `FOL-QA-${String(indice + 1).padStart(6, "0")}`,
      nombreCompleto: `Aspirante de prueba ${String(indice + 1).padStart(6, "0")}`,
      carreraSolicitada: CARRERAS[indice % CARRERAS.length],
      preparatoriaProcedencia: PREPARATORIAS[(indice * 5) % PREPARATORIAS.length],
      periodo: PERIODOS[indice % PERIODOS.length],
      fechaSolicitud: fecha,
      fechaUltimaActividad: fecha,
      estadoSolicitud: ESTADOS[indice % ESTADOS.length],
      semaforo: SEMAFOROS[indice % SEMAFOROS.length],
      colaboradorId: "colab-001",
    };
  });
}

function percentil(valores, porcentaje) {
  const ordenados = [...valores].sort((a, b) => a - b);
  const indice = Math.max(0, Math.ceil((porcentaje / 100) * ordenados.length) - 1);
  return ordenados[indice];
}

async function medirOperacion(operacion, muestras, calentamiento = 5) {
  for (let i = 0; i < calentamiento; i += 1) await operacion();

  const tiempos = [];
  let resultadoUltimo;
  for (let i = 0; i < muestras; i += 1) {
    const inicio = performance.now();
    resultadoUltimo = await operacion();
    tiempos.push(performance.now() - inicio);
  }

  return {
    muestras,
    p50Ms: Number(percentil(tiempos, 50).toFixed(3)),
    p95Ms: Number(percentil(tiempos, 95).toFixed(3)),
    maxMs: Number(Math.max(...tiempos).toFixed(3)),
    elementosDevueltos: Array.isArray(resultadoUltimo?.aspirantes)
      ? resultadoUltimo.aspirantes.length
      : resultadoUltimo ? 1 : 0,
  };
}

async function ejecutar(total, muestras) {
  const aspirantes = crearAspirantes(total);
  const repositorio = new RepositorioMonitoreoMemoria({ aspirantes });
  const ultimoId = aspirantes.at(-1).id;

  const operaciones = {
    listadoPaginado: () => repositorio.listarAspirantes({
      colaboradorId: COLABORADOR,
      limit: 20,
      offset: 0,
      ordenarPor: "fechaSolicitud",
      ordenDireccion: "DESC",
    }),
    filtrosCombinados: () => repositorio.listarAspirantes({
      colaboradorId: COLABORADOR,
      carrera: "Ingeniería en Software",
      preparatoria: "CBTIS 37",
      periodo: "2027-1",
      estadoSolicitud: "EN_REVISION",
      limit: 20,
      offset: 0,
    }),
    busquedaPorNombre: () => repositorio.listarAspirantes({
      colaboradorId: COLABORADOR,
      nombre: "Aspirante de prueba 000001",
      limit: 20,
      offset: 0,
    }),
    detallePorId: () => repositorio.obtenerAspirantePorId(ultimoId),
  };

  const resultados = {};
  for (const [nombre, operacion] of Object.entries(operaciones)) {
    resultados[nombre] = await medirOperacion(operacion, muestras);
  }

  return {
    aspirantes: total,
    cartera: "un colaborador con todos los registros sintéticos",
    operaciones: resultados,
  };
}

const argumentos = process.argv.slice(2).map(Number);
const tamanos = argumentos.length ? argumentos : [2_000, 10_000];
const invalidos = tamanos.some((n) => !Number.isSafeInteger(n) || n < 1 || n > 100_000);
if (invalidos) {
  console.error("Uso: node scripts/eq175-rendimiento.js [cantidad ...] (1 a 100000)");
  process.exit(2);
}

const muestras = Number(process.env.EQ175_MUESTRAS || 30);
if (!Number.isSafeInteger(muestras) || muestras < 10 || muestras > 500) {
  console.error("EQ175_MUESTRAS debe ser un entero entre 10 y 500.");
  process.exit(2);
}

const reporte = {
  ticket: "EQ-175",
  generadoEn: new Date().toISOString(),
  runtime: {
    node: process.version,
    plataforma: `${os.platform()} ${os.release()}`,
    arquitectura: os.arch(),
  },
  metodologia: {
    repositorio: "RepositorioMonitoreoMemoria",
    persistencia: "memoria; no PostgreSQL",
    protocolo: "invocaciones secuenciales directas; no HTTP ni concurrencia",
    calentamiento: 5,
    muestrasPorOperacion: muestras,
    percentiles: "p50 y p95 calculados sobre las muestras medidas",
    advertencia: "Resultados comparativos locales; no son SLA ni certificación de producción.",
  },
  resultados: [],
};

for (const total of tamanos) {
  reporte.resultados.push(await ejecutar(total, muestras));
}

const destino = path.resolve("docs/qa/evidencias/EQ-175_rendimiento.json");
mkdirSync(path.dirname(destino), { recursive: true });
writeFileSync(destino, `${JSON.stringify(reporte, null, 2)}\n`, "utf8");
console.log(JSON.stringify(reporte, null, 2));
console.log(`\nEvidencia guardada en: ${path.relative(process.cwd(), destino)}`);
