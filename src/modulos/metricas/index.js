/**
 * Módulo de Negocio: Métricas (HU 11 · EQ-186 y EQ-187).
 *
 * Dueño exclusivo del esquema `metricas` (ADR-001). Para los conteos agregados de aspirantes
 * consume exclusivamente la interfaz pública `moduloMonitoreo.metricas`.
 */
import { ErrorMetricas } from "./dominio/errores.js";
import {
  CATALOGO_METRICAS,
  calcularSeisMetricas,
  redondearPorcentaje,
} from "./dominio/calculadora-metricas.js";
import {
  FUENTES_CUPO_PERMITIDAS,
  VALOR_SIN_ASIGNAR,
  validarFiltrosMetricas,
  validarOfertaCupo,
} from "./dominio/validaciones-metricas.js";
import { ObtenerConteosMetricasCasoUso } from "./aplicacion/obtener-conteos.caso-uso.js";
import { ObtenerMetricasCasoUso } from "./aplicacion/obtener-metricas.caso-uso.js";
import { RepositorioCuposMemoria } from "./infraestructura/repositorio-cupos-memoria.js";
import { RepositorioCuposPostgres } from "./infraestructura/repositorio-cupos-postgres.js";
import { ControladorMetricas } from "./infraestructura/controlador-metricas.js";
import { crearEnrutadorMetricas } from "./rutas.js";

const RESUMEN_VACIO = Object.freeze({
  total: 0,
  aceptadas: 0,
  rechazadas: 0,
  pendientes: 0,
  concluidas: 0,
  notificados: 0,
  desconocidos: 0,
  catalogos: Object.freeze({
    periodos: [],
    campus: [],
    carreras: [],
    colaboradores: [],
  }),
});

/**
 * @param {Object} [opciones]
 * @param {Object} [opciones.repositorioCupos]
 * @param {Object} [opciones.datosSemillaCupos]
 * @param {Array<Object>} [opciones.ofertas]
 * @param {string|null} [opciones.periodoVigente]
 * @param {(filtros: Object) => Promise<Object>} [opciones.obtenerResumenAgregado]
 * @param {() => Date|number} [opciones.reloj]
 */
export function crearModuloMetricas(opciones = {}) {
  const repositorioCupos =
    opciones.repositorioCupos ||
    new RepositorioCuposMemoria({
      datosSemilla: opciones.datosSemillaCupos,
      ofertas: opciones.ofertas,
      periodoVigente: opciones.periodoVigente,
      reloj: opciones.reloj,
    });

  const obtenerResumenAgregado =
    typeof opciones.obtenerResumenAgregado === "function"
      ? (filtros) => opciones.obtenerResumenAgregado(filtros)
      : async () => ({
        ...RESUMEN_VACIO,
        catalogos: { periodos: [], campus: [], carreras: [], colaboradores: [] },
      });

  const obtenerConteosCasoUso = new ObtenerConteosMetricasCasoUso({
    obtenerResumenAgregado,
    repositorioCupos,
    reloj: opciones.reloj,
  });

  const obtenerMetricasCasoUso = new ObtenerMetricasCasoUso({
    obtenerConteosCasoUso,
    repositorioCupos,
    reloj: opciones.reloj,
  });

  const controlador = new ControladorMetricas({
    obtenerConteosCasoUso,
    obtenerMetricasCasoUso,
  });

  const enrutador = crearEnrutadorMetricas({ controlador });

  return {
    repositorioCupos,
    obtenerResumenAgregado,
    obtenerCupoAgregado: (filtros) => repositorioCupos.obtenerCupoAgregado(filtros),
    listarOfertas: (filtros) => repositorioCupos.listarOfertas(filtros),
    obtenerPeriodoVigente: () => repositorioCupos.obtenerPeriodoVigente(),
    obtenerConteosCasoUso,
    obtenerMetricasCasoUso,
    controlador,
    enrutador,
  };
}

export {
  ErrorMetricas,
  CATALOGO_METRICAS,
  calcularSeisMetricas,
  redondearPorcentaje,
  FUENTES_CUPO_PERMITIDAS,
  VALOR_SIN_ASIGNAR,
  validarFiltrosMetricas,
  validarOfertaCupo,
  ObtenerConteosMetricasCasoUso,
  ObtenerMetricasCasoUso,
  RepositorioCuposMemoria,
  RepositorioCuposPostgres,
  ControladorMetricas,
  crearEnrutadorMetricas,
};
