/**
 * Caso de Uso: Actualizar ficha completa de una preparatoria (EQ-149 / HU10-4).
 *
 * Permite conservar la propia CCT o limpiarla a `null`, valida unicidad contra otros planteles,
 * ignora `numeroAspirantes` enviado por el cliente y actualiza `documentos` atómicamente si se envían.
 */
import { ErrorConocimiento } from "../dominio/errores.js";
import { validarPreparatoria } from "../dominio/validaciones-conocimiento.js";
import { verificarAdministrador } from "./autorizacion.js";
import { validarDocumentosParaPreparatoria } from "./crear-preparatoria.caso-uso.js";
import {
  construirMapaConteosNormalizados,
  formatearDetallePreparatoria,
  obtenerNumeroAspirantes,
} from "./formatear-preparatoria.js";

export class ActualizarPreparatoriaCasoUso {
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
   * @param {Record<string, unknown>} datos
   * @param {Object} [contexto]
   */
  async ejecutar(id, datos = {}, contexto = {}) {
    verificarAdministrador(contexto);

    const idLimpio = typeof id === "string" ? id.trim() : "";
    if (!idLimpio) {
      throw new ErrorConocimiento(
        400,
        "ID_INVALIDO",
        "El identificador de la preparatoria es obligatorio."
      );
    }

    if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        "Los datos de la preparatoria deben enviarse como un objeto."
      );
    }

    const actual = await this.repositorio.obtenerPreparatoriaPorId(idLimpio);
    if (!actual) {
      throw new ErrorConocimiento(
        404,
        "PREPARATORIA_NO_ENCONTRADA",
        "No se encontró la preparatoria solicitada."
      );
    }

    // RN-146-04: ignorar explícitamente cualquier `numeroAspirantes` enviado por el cliente.
    const combinado = {
      alias: datos.alias,
      nombreCompleto: datos.nombreCompleto,
      cct: datos.cct !== undefined ? datos.cct : actual.cct,
      direccion: datos.direccion !== undefined ? datos.direccion : actual.direccion,
      logoRuta: actual.logoRuta,
      logoMime: actual.logoMime,
      informacionAdicional:
        datos.informacionAdicional !== undefined
          ? datos.informacionAdicional
          : actual.informacionAdicional,
      activo: datos.activo !== undefined ? datos.activo : actual.activo,
    };

    let preparatoriaValidada;
    try {
      preparatoriaValidada = validarPreparatoria(combinado);
    } catch (err) {
      if (err instanceof ErrorConocimiento && err.status === 400) {
        throw new ErrorConocimiento(400, "DATOS_INVALIDOS", err.message, err.errores || null);
      }
      throw err;
    }

    const tiposDocumento = await this.repositorio.listarTiposDocumento({ soloActivos: true });
    const documentosValidados = validarDocumentosParaPreparatoria(
      datos.documentos,
      tiposDocumento
    );
    const documentosAnteriores = await this.repositorio.listarDocumentosDePreparatoria(idLimpio);

    const actualizada = await this.repositorio.transaccion(async (tx) => {
      const prep = await tx.actualizarPreparatoria(idLimpio, preparatoriaValidada);
      if (!prep) {
        throw new ErrorConocimiento(
          404,
          "PREPARATORIA_NO_ENCONTRADA",
          "No se encontró la preparatoria solicitada."
        );
      }

      if (documentosValidados !== null) {
        const existentes = await tx.listarDocumentosDePreparatoria(idLimpio);
        const nuevosTipos = new Set(documentosValidados.map((d) => d.tipoDocumentoId));
        for (const docExistente of existentes) {
          if (!nuevosTipos.has(docExistente.tipoDocumentoId)) {
            await tx.eliminarDocumentoDePreparatoria(idLimpio, docExistente.tipoDocumentoId);
          }
        }
        for (const doc of documentosValidados) {
          await tx.guardarDocumentoDePreparatoria(idLimpio, doc);
        }
      }

      return prep;
    });

    const [documentos, tramites, conteos] = await Promise.all([
      this.repositorio.listarDocumentosDePreparatoria(actualizada.id),
      this.repositorio.listarTramitesDePreparatoria(actualizada.id),
      this.contarAspirantesPorPreparatoria(),
    ]);

    const mapaTipos = new Map(tiposDocumento.map((t) => [t.id, t]));
    const mapaConteos = construirMapaConteosNormalizados(conteos);
    const mensajesHu8 = await this.sincronizadorHu8?.sincronizarPreparatoria?.(actualizada, {
      tiposDocumento,
      documentos,
      documentosAnteriores,
    });

    return {
      preparatoria: formatearDetallePreparatoria(actualizada, {
        numeroAspirantes: obtenerNumeroAspirantes(actualizada, mapaConteos),
        documentos,
        tramites,
        mapaTipos,
      }),
      ...(mensajesHu8 ? { mensajesHu8 } : {}),
    };
  }
}
