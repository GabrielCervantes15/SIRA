/**
 * Módulo de Negocio: Monitoreo
 * Punto de entrada público e inyección de dependencias.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RepositorioMonitoreoMemoria } from "./infraestructura/repositorio-monitoreo-memoria.js";
import { RepositorioMonitoreoPostgres } from "./infraestructura/repositorio-monitoreo-postgres.js";
import { ObtenerFiltrosCasoUso } from "./aplicacion/obtener-filtros.caso-uso.js";
import { ListarAspirantesCasoUso } from "./aplicacion/listar-aspirantes.caso-uso.js";
import { ObtenerDetalleAspiranteCasoUso } from "./aplicacion/obtener-detalle-aspirante.caso-uso.js";
import { ObtenerConversacionCasoUso } from "./aplicacion/obtener-conversacion.caso-uso.js";
import { ObtenerHistorialAspiranteCasoUso } from "./aplicacion/obtener-historial-aspirante.caso-uso.js";
import { MonitoreoControlador } from "./infraestructura/controlador-monitoreo.js";
import { crearEnrutadorMonitoreo } from "./rutas.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../..");

function cargarDatosSemilla() {
  try {
    const ruta = path.join(ROOT, "datos-semilla/aspirantes.json");
    return JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    return { aspirantes: [], historial: [], conversaciones: [] };
  }
}


export function crearModuloMonitoreo(opciones = {}) {
  const semilla = opciones.datosSemilla || cargarDatosSemilla();

  const repositorio =
    opciones.repositorio ||
    new RepositorioMonitoreoMemoria({
      aspirantes: semilla.aspirantes,
      conversaciones: semilla.conversaciones,
      historial: semilla.historial,
      asignacionesCarreras: opciones.asignacionesCarreras,
      obtenerCatalogoPreparatorias: opciones.obtenerCatalogoPreparatorias,
    });

  const obtenerFiltrosCasoUso = new ObtenerFiltrosCasoUso({
    repositorioMonitoreo: repositorio,
  });

  const listarAspirantesCasoUso = new ListarAspirantesCasoUso({
    repositorioMonitoreo: repositorio,
  });

  const obtenerDetalleAspiranteCasoUso = new ObtenerDetalleAspiranteCasoUso({
    repositorioMonitoreo: repositorio,
  });

  const obtenerConversacionCasoUso = new ObtenerConversacionCasoUso({
    repositorioMonitoreo: repositorio,
  });

  const obtenerHistorialAspiranteCasoUso = new ObtenerHistorialAspiranteCasoUso({
    repositorioMonitoreo: repositorio,
  });

  const controlador = new MonitoreoControlador({
    obtenerFiltrosCasoUso,
    listarAspirantesCasoUso,
    obtenerDetalleAspiranteCasoUso,
    obtenerConversacionCasoUso,
    obtenerHistorialAspiranteCasoUso,
  });

  // EQ-71: enrutador del módulo Monitoreo.
  const enrutador = crearEnrutadorMonitoreo({ controlador });

  // Interfaz pública de la cartera para otros módulos (HU 6 y HU 10). Colaboradores
  // y Conocimiento no tocan el esquema aspirantes: consultan o piden cambios por aquí.
  const cartera = Object.freeze({
    idInstitucionalDe: (colaboradorId) => repositorio.idInstitucionalDe(colaboradorId),
    contarPorColaborador: () => repositorio.contarAspirantesPorColaborador(),
    contarAspirantesPorPreparatoria: () => repositorio.contarAspirantesPorPreparatoria(),
    previsualizarAsignacion: (params) => repositorio.previsualizarAsignacion(params),
    asignarCarreras: (params) => repositorio.reasignarAspirantes(params),
    carteraPorCarrera: (colaboradorId) => repositorio.carteraPorCarrera(colaboradorId),
    reasignarCartera: (params) => repositorio.reasignarCartera(params),
    obtenerAspirantePorId: (id) => repositorio.obtenerAspirantePorId(id),
    transferirAspiranteManual: (params) => repositorio.transferirAspiranteManual(params),
  });

  // Interfaz pública agregada para el módulo Métricas (HU 11 · EQ-186).
  const metricas = Object.freeze({
    obtenerResumenAgregado: (filtros) => repositorio.obtenerResumenAgregado(filtros),
  });

  return {
    repositorio,
    cartera,
    metricas,
    obtenerFiltrosCasoUso,
    listarAspirantesCasoUso,
    obtenerDetalleAspiranteCasoUso,
    obtenerConversacionCasoUso,
    obtenerHistorialAspiranteCasoUso,
    controlador,
    enrutador,
  };
}


export {
  ObtenerFiltrosCasoUso,
  ListarAspirantesCasoUso,
  ObtenerDetalleAspiranteCasoUso,
  ObtenerConversacionCasoUso,
  ObtenerHistorialAspiranteCasoUso,
  MonitoreoControlador,
  RepositorioMonitoreoMemoria,
  RepositorioMonitoreoPostgres,
  crearEnrutadorMonitoreo,
};

// Interfaces de la tabla, semáforo y expediente desarrolladas en EQ-26/EQ-40.
export * from "./semaforo.js";
export * from "./textos.js";
export * from "./servicio.js";
export { crearRepositorioAspirantes } from "./repositorio-aspirantes.js";
