/**
 * Caso de Uso: Obtener el detalle completo de una preparatoria por ID (EQ-149 / HU10-4).
 */
import { ErrorConocimiento } from "../dominio/errores.js";
import { verificarAdministrador } from "./autorizacion.js";
import {
  construirMapaConteosNormalizados,
  formatearDetallePreparatoria,
  obtenerNumeroAspirantes,
} from "./formatear-preparatoria.js";

export class ObtenerPreparatoriaCasoUso {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.repositorio
   * @param {() => Promise<Record<string, number>>} dependencias.contarAspirantesPorPreparatoria
   */
  constructor({ repositorio, contarAspirantesPorPreparatoria }) {
    this.repositorio = repositorio;
    this.contarAspirantesPorPreparatoria = contarAspirantesPorPreparatoria;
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

    const [documentos, tramites, tiposDocumento, conteos] = await Promise.all([
      this.repositorio.listarDocumentosDePreparatoria(preparatoria.id),
      this.repositorio.listarTramitesDePreparatoria(preparatoria.id),
      this.repositorio.listarTiposDocumento({ soloActivos: true }),
      this.contarAspirantesPorPreparatoria(),
    ]);

    const mapaTipos = new Map(tiposDocumento.map((t) => [t.id, t]));
    const mapaConteos = construirMapaConteosNormalizados(conteos);

    return {
      preparatoria: formatearDetallePreparatoria(preparatoria, {
        numeroAspirantes: obtenerNumeroAspirantes(preparatoria, mapaConteos),
        documentos,
        tramites,
        mapaTipos,
      }),
      tiposDocumento,
    };
  }
}
