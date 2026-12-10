/**
 * Caso de Uso: Eliminar una preparatoria (EQ-149 / HU10-4).
 *
 * Política acordada:
 *   - Si tiene aspirantes asociados en SIRA (`numeroAspirantes > 0`), bloquea con
 *     `409 PREPARATORIA_CON_ASPIRANTES` para preservar la trazabilidad histórica.
 *   - Si `numeroAspirantes === 0`, realiza eliminación real (en cascada sobre sus documentos y trámites).
 */
import { ErrorConocimiento } from "../dominio/errores.js";
import { verificarAdministrador } from "./autorizacion.js";
import {
  construirMapaConteosNormalizados,
  obtenerNumeroAspirantes,
} from "./formatear-preparatoria.js";

export class EliminarPreparatoriaCasoUso {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.repositorio
   * @param {() => Promise<Record<string, number>>} dependencias.contarAspirantesPorPreparatoria
   * @param {Object|null} [dependencias.sincronizadorHu8]
   */
  constructor({ repositorio, contarAspirantesPorPreparatoria, sincronizadorHu8 = null }) {
    this.repositorio = repositorio;
    this.contarAspirantesPorPreparatoria = contarAspirantesPorPreparatoria;
    this.sincronizadorHu8 = sincronizadorHu8;
  }

  /**
   * @param {string} id
   * @param {Object} [contexto]
   */
  async ejecutar(id, contexto = {}) {
    verificarAdministrador(contexto);

    const idLimpio = typeof id === "string" ? id.trim() : "";
    if (!idLimpio) {
      throw new ErrorConocimiento(
        400,
        "ID_INVALIDO",
        "El identificador de la preparatoria es obligatorio."
      );
    }

    const preparatoria = await this.repositorio.obtenerPreparatoriaPorId(idLimpio);
    if (!preparatoria) {
      throw new ErrorConocimiento(
        404,
        "PREPARATORIA_NO_ENCONTRADA",
        "No se encontró la preparatoria solicitada."
      );
    }

    const conteos = await this.contarAspirantesPorPreparatoria();
    const mapaConteos = construirMapaConteosNormalizados(conteos);
    const numeroAspirantes = obtenerNumeroAspirantes(preparatoria, mapaConteos);

    if (numeroAspirantes > 0) {
      throw new ErrorConocimiento(
        409,
        "PREPARATORIA_CON_ASPIRANTES",
        `No se puede eliminar "${preparatoria.alias}" porque tiene ${numeroAspirantes} aspirante(s) asociado(s) en SIRA.`
      );
    }

    const documentos = await this.repositorio.listarDocumentosDePreparatoria(preparatoria.id);
    await this.repositorio.eliminarPreparatoria(preparatoria.id);
    await this.sincronizadorHu8?.desactivarPreparatoria?.(preparatoria, { documentos });

    return {
      eliminada: true,
      id: preparatoria.id,
    };
  }
}
