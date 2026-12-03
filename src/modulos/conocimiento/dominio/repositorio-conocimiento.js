/**
 * Puerto de Dominio: IRepositorioConocimiento (esquema `conocimiento`, HU 10 · EQ-148).
 *
 * Define el contrato completo para administrar Preparatorias, catálogo común de tipos de documento,
 * instrucciones de documentos por plantel, trámites hijos, categorías FAQ y preguntas FAQ.
 */

/**
 * @typedef {Object} Preparatoria
 * @property {string} id
 * @property {string} alias
 * @property {string} nombreCompleto
 * @property {string|null} cct
 * @property {string|null} direccion
 * @property {string|null} logoRuta
 * @property {string|null} logoMime
 * @property {string|null} informacionAdicional
 * @property {boolean} activo
 * @property {string} createdAt
 * @property {string} updatedAt
 */

/**
 * @typedef {Object} TipoDocumento
 * @property {string} id
 * @property {string} nombre
 * @property {number} orden
 * @property {boolean} activo
 */

/**
 * @typedef {Object} PreparatoriaDocumento
 * @property {string} id
 * @property {string} preparatoriaId
 * @property {string} tipoDocumentoId
 * @property {string} instrucciones
 * @property {string|null} areaResponsable
 * @property {string|null} requisitos
 * @property {string|null} enlacePortal
 * @property {string} updatedAt
 */

/**
 * @typedef {Object} PreparatoriaTramite
 * @property {string} id
 * @property {string} preparatoriaId
 * @property {string} nombre
 * @property {string} descripcion
 * @property {number} orden
 * @property {string} createdAt
 * @property {string} updatedAt
 */

/**
 * @typedef {Object} FaqCategoria
 * @property {string} id
 * @property {string} nombre
 * @property {number} orden
 * @property {string} createdAt
 * @property {string} updatedAt
 */

/**
 * @typedef {Object} FaqPregunta
 * @property {string} id
 * @property {string} categoriaId
 * @property {string} pregunta
 * @property {string} respuesta
 * @property {"GENERAL"|"ESPECIFICO"} alcance
 * @property {string|null} programaOProceso
 * @property {string|null} llaveHu8
 * @property {string|null} mensajeHu8Id
 * @property {number} orden
 * @property {string} createdAt
 * @property {string} updatedAt
 */

export const METODOS_REPOSITORIO_CONOCIMIENTO = Object.freeze([
  // Preparatorias
  "listarPreparatorias",
  "obtenerPreparatoriaPorId",
  "obtenerPreparatoriaPorNombre",
  "crearPreparatoria",
  "actualizarPreparatoria",
  "eliminarPreparatoria",
  // Tipos de documento (catálogo común fijo) y documentos por preparatoria
  "listarTiposDocumento",
  "listarDocumentosDePreparatoria",
  "guardarDocumentoDePreparatoria",
  "eliminarDocumentoDePreparatoria",
  // Trámites por preparatoria (lista hija independiente)
  "listarTramitesDePreparatoria",
  "crearTramiteDePreparatoria",
  "actualizarTramiteDePreparatoria",
  "eliminarTramiteDePreparatoria",
  // Categorías y preguntas FAQ
  "listarCategoriasFaq",
  "obtenerCategoriaFaqPorId",
  "crearCategoriaFaq",
  "actualizarCategoriaFaq",
  "eliminarCategoriaFaq",
  "listarPreguntasFaq",
  "obtenerPreguntaFaqPorId",
  "crearPreguntaFaq",
  "actualizarPreguntaFaq",
  "eliminarPreguntaFaq",
  // Transaccionalidad
  "transaccion",
]);

/**
 * Verifica que un objeto cumpla el contrato de `IRepositorioConocimiento`.
 * @param {unknown} repo
 * @returns {boolean}
 */
export function implementaRepositorioConocimiento(repo) {
  return (
    repo !== null &&
    typeof repo === "object" &&
    METODOS_REPOSITORIO_CONOCIMIENTO.every((metodo) => typeof repo[metodo] === "function")
  );
}
