/**
 * Caso de Uso: Crear una preparatoria con validaciones y documentos iniciales opcionales (EQ-149 / HU10-4).
 *
 * Reglas aplicadas:
 *   - RN-146-03: CCT opcional, normalizada y única cuando se captura (409 CCT_DUPLICADA).
 *   - RN-146-04: `numeroAspirantes` del cliente se ignora y se calcula desde SIRA.
 *   - RN-146-05: documentos iniciales deben pertenecer al catálogo común fijo (400 TIPO_DOCUMENTO_INVALIDO).
 *   - CA-146-13: solo ejecutable por rol `administrador`.
 */
import { ErrorConocimiento } from "../dominio/errores.js";
import {
  validarDocumentoPreparatoria,
  validarPreparatoria,
} from "../dominio/validaciones-conocimiento.js";
import { verificarAdministrador } from "./autorizacion.js";
import {
  construirMapaConteosNormalizados,
  formatearDetallePreparatoria,
  obtenerNumeroAspirantes,
} from "./formatear-preparatoria.js";

/**
 * Valida la lista opcional de documentos de una preparatoria contra el catálogo común fijo.
 * @param {unknown} documentosCrudos
 * @param {Array<{ id: string, nombre: string }>} tiposDocumento
 */
export function validarDocumentosParaPreparatoria(documentosCrudos, tiposDocumento) {
  if (documentosCrudos === undefined) return null;

  if (!Array.isArray(documentosCrudos)) {
    throw new ErrorConocimiento(
      400,
      "DATOS_INVALIDOS",
      "El campo documentos debe enviarse como un arreglo.",
      { documentos: "El campo documentos debe ser un arreglo." }
    );
  }

  const tiposPermitidos = new Set(tiposDocumento.map((t) => t.id));
  const vistos = new Set();
  const validados = [];

  for (let i = 0; i < documentosCrudos.length; i += 1) {
    const item = documentosCrudos[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        "Cada documento debe enviarse como un objeto válido.",
        { [`documentos.${i}`]: "Documento con formato inválido." }
      );
    }

    let docValidado;
    try {
      docValidado = validarDocumentoPreparatoria(item);
    } catch (err) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        err.message,
        err.errores || { [`documentos.${i}`]: err.message }
      );
    }

    if (!tiposPermitidos.has(docValidado.tipoDocumentoId)) {
      throw new ErrorConocimiento(
        400,
        "TIPO_DOCUMENTO_INVALIDO",
        `El tipo de documento "${docValidado.tipoDocumentoId}" no pertenece al catálogo común permitido.`,
        { tipoDocumentoId: "Tipo de documento no reconocido en el catálogo común fijo." }
      );
    }

    if (vistos.has(docValidado.tipoDocumentoId)) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        `El tipo de documento "${docValidado.tipoDocumentoId}" está repetido en la solicitud.`,
        { documentos: "No puedes enviar el mismo tipo de documento más de una vez." }
      );
    }
    vistos.add(docValidado.tipoDocumentoId);
    validados.push(docValidado);
  }

  return validados;
}

export class CrearPreparatoriaCasoUso {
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
   * @param {Record<string, unknown>} datos
   * @param {Object} [contexto]
   */
  async ejecutar(datos = {}, contexto = {}) {
    verificarAdministrador(contexto);

    if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        "Los datos de la preparatoria deben enviarse como un objeto."
      );
    }

    // RN-146-04: ignorar explícitamente cualquier `numeroAspirantes` enviado por el cliente.
    const {
      alias,
      nombreCompleto,
      cct,
      direccion,
      informacionAdicional,
      activo,
      documentos: documentosCrudos,
    } = datos;

    let preparatoriaValidada;
    try {
      preparatoriaValidada = validarPreparatoria({
        alias,
        nombreCompleto,
        cct,
        direccion,
        informacionAdicional,
        activo,
      });
    } catch (err) {
      if (err instanceof ErrorConocimiento && err.status === 400) {
        throw new ErrorConocimiento(400, "DATOS_INVALIDOS", err.message, err.errores || null);
      }
      throw err;
    }

    const tiposDocumento = await this.repositorio.listarTiposDocumento({ soloActivos: true });
    const documentosValidados = validarDocumentosParaPreparatoria(
      documentosCrudos,
      tiposDocumento
    );

    const creada = await this.repositorio.transaccion(async (tx) => {
      const prep = await tx.crearPreparatoria(preparatoriaValidada);
      if (documentosValidados && documentosValidados.length > 0) {
        for (const doc of documentosValidados) {
          await tx.guardarDocumentoDePreparatoria(prep.id, doc);
        }
      }
      return prep;
    });

    const [documentos, tramites, conteos] = await Promise.all([
      this.repositorio.listarDocumentosDePreparatoria(creada.id),
      this.repositorio.listarTramitesDePreparatoria(creada.id),
      this.contarAspirantesPorPreparatoria(),
    ]);

    const mapaTipos = new Map(tiposDocumento.map((t) => [t.id, t]));
    const mapaConteos = construirMapaConteosNormalizados(conteos);
    const mensajesHu8 = await this.sincronizadorHu8?.sincronizarPreparatoria?.(creada, {
      tiposDocumento,
      documentos,
    });

    return {
      preparatoria: formatearDetallePreparatoria(creada, {
        numeroAspirantes: obtenerNumeroAspirantes(creada, mapaConteos),
        documentos,
        tramites,
        mapaTipos,
      }),
      ...(mensajesHu8 ? { mensajesHu8 } : {}),
    };
  }
}
