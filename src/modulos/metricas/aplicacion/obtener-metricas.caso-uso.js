/**
 * Caso de Uso: Obtener los seis indicadores de desempeño y admisión M01–M06 (EQ-188 / HU11-5).
 */
import { calcularSeisMetricas } from "../dominio/calculadora-metricas.js";

export class ObtenerMetricasCasoUso {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.obtenerConteosCasoUso
   * @param {Object} dependencias.repositorioCupos
   * @param {() => Date} [dependencias.reloj]
   */
  constructor({ obtenerConteosCasoUso, repositorioCupos, reloj = () => new Date() }) {
    this.obtenerConteosCasoUso = obtenerConteosCasoUso;
    this.repositorioCupos = repositorioCupos;
    this.reloj = typeof reloj === "function" ? reloj : () => new Date();
  }

  /**
   * @param {Record<string, unknown>} [filtrosCrudos]
   * @param {Object} [contexto]
   */
  async ejecutar(filtrosCrudos = {}, contexto = {}) {
    const base = await this.obtenerConteosCasoUso.ejecutar(filtrosCrudos, contexto);
    const { filtros, conteos, advertencias: advBase } = base;

    const filtradoPorColaborador = Boolean(filtros.colaboradorId);
    let cupoTotal = null;
    if (!filtradoPorColaborador) {
      const resumenCupo = await this.repositorioCupos.obtenerCupoAgregado({
        periodo: filtros.periodo,
        campus: filtros.campus || "",
        carrera: filtros.carrera || "",
      });
      cupoTotal = resumenCupo?.cupoTotal ?? null;
    }

    const metricas = calcularSeisMetricas({
      conteos,
      cupoTotal,
      filtradoPorColaborador,
    });

    const advertencias = [...advBase];
    if (metricas[0]?.porcentaje !== null && metricas[0]?.porcentaje > 100) {
      advertencias.push("CUPO_SUPERADO");
    }

    return {
      filtros,
      conteos,
      cupoTotal,
      metricas,
      advertencias,
      generadoEn: new Date(this.reloj()).toISOString(),
    };
  }
}
