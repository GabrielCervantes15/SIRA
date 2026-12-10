/**
 * Módulo de Negocio: Conocimiento (Centro de Conocimiento · HU 10 · EQ-148 y EQ-149).
 *
 * Dueño exclusivo del esquema `conocimiento` (ADR-001). Expone:
 *   - `repositorio`: puerto `IRepositorioConocimiento` (memoria o PostgreSQL).
 *   - `catalogoPreparatorias`: interfaz pública de lectura consumida por Monitoreo (HU 2 / HU 3)
 *     para unificar el catálogo de preparatorias sin cruzar esquemas.
 *   - `contarAspirantesPorPreparatoria`: puerto inyectado desde Monitoreo para evaluar RN-146-04.
 *   - `controlador`, `enrutador` y casos de uso de preparatorias (EQ-149).
 */
import { ErrorConocimiento } from "./dominio/errores.js";
import {
  METODOS_REPOSITORIO_CONOCIMIENTO,
  implementaRepositorioConocimiento,
} from "./dominio/repositorio-conocimiento.js";
import {
  PATRON_CCT,
  ALCANCES_FAQ_PERMITIDOS,
  normalizarTextoBusqueda,
  normalizarCct,
  validarCct,
  validarPreparatoria,
  validarDocumentoPreparatoria,
  validarTramitePreparatoria,
  validarPreguntaFaq,
  validarCategoriaFaq,
} from "./dominio/validaciones-conocimiento.js";
import { verificarAdministrador } from "./aplicacion/autorizacion.js";
import { ListarPreparatoriasCasoUso } from "./aplicacion/listar-preparatorias.caso-uso.js";
import { ObtenerPreparatoriaCasoUso } from "./aplicacion/obtener-preparatoria.caso-uso.js";
import { CrearPreparatoriaCasoUso } from "./aplicacion/crear-preparatoria.caso-uso.js";
import { ActualizarPreparatoriaCasoUso } from "./aplicacion/actualizar-preparatoria.caso-uso.js";
import { EliminarPreparatoriaCasoUso } from "./aplicacion/eliminar-preparatoria.caso-uso.js";
import {
  DIRECTORIO_LOGOS_POR_DEFECTO,
  TAMANO_MAXIMO_LOGO_BYTES,
  TIPOS_MIME_LOGO_PERMITIDOS,
  GestionarLogoPreparatoriaCasoUso,
  detectarTipoImagenPorMagicBytes,
  validarImagenLogo,
} from "./aplicacion/gestionar-logo-preparatoria.caso-uso.js";
import { GestionarTramitesPreparatoriaCasoUso } from "./aplicacion/gestionar-tramites-preparatoria.caso-uso.js";
import { ListarFaqCasoUso } from "./aplicacion/listar-faq.caso-uso.js";
import {
  ConsultarFaqBotCasoUso,
  UMBRAL_COINCIDENCIA_FAQ_PREDETERMINADO,
} from "./aplicacion/consultar-faq-bot.caso-uso.js";
import {
  ALGORITMO_PUNTUACION_FAQ,
  puntuarCoincidenciaFaq,
  tokenizarPreguntaFaq,
} from "./dominio/puntuacion-faq.js";
import { GestionarCategoriasFaqCasoUso } from "./aplicacion/gestionar-categorias-faq.caso-uso.js";
import { GestionarPreguntasFaqCasoUso } from "./aplicacion/gestionar-preguntas-faq.caso-uso.js";
import { crearSincronizadorHu8 } from "./aplicacion/sincronizador-hu8.js";
import {
  ENLACE_CATALOGO_HU8,
  PATRON_ID_HU8,
  construirIdEstableHu8,
  construirMensajeHu8DesdeDocumento,
  construirMensajeHu8DesdeFaq,
  generarIdMensajeHu8Documento,
  generarIdMensajeHu8Faq,
  generarLlaveHu8Faq,
  slugEstableHu8,
} from "./dominio/generador-mensajes-hu8.js";
import { RepositorioConocimientoMemoria } from "./infraestructura/repositorio-conocimiento-memoria.js";
import { RepositorioConocimientoPostgres } from "./infraestructura/repositorio-conocimiento-postgres.js";
import { ConocimientoControlador } from "./infraestructura/controlador-conocimiento.js";
import { crearEnrutadorConocimiento } from "./rutas.js";

/**
 * Crea una instancia del módulo Conocimiento con sus puertos públicos, casos de uso y enrutador HTTP.
 * @param {Object} [opciones]
 * @param {Object} [opciones.repositorio]
 * @param {Object} [opciones.datosSemilla]
 * @param {() => Promise<Record<string, number>>} [opciones.contarAspirantesPorPreparatoria]
 * @param {() => Date|number} [opciones.reloj]
 * @param {number|string} [opciones.umbralCoincidenciaFaq]
 */
export function crearModuloConocimiento(opciones = {}) {
  const repositorio =
    opciones.repositorio ||
    new RepositorioConocimientoMemoria({
      datosSemilla: opciones.datosSemilla,
      reloj: opciones.reloj,
    });

  if (!implementaRepositorioConocimiento(repositorio)) {
    throw new Error("El repositorio proporcionado no implementa IRepositorioConocimiento.");
  }

  const contarAspirantesPorPreparatoria =
    typeof opciones.contarAspirantesPorPreparatoria === "function"
      ? () => opciones.contarAspirantesPorPreparatoria()
      : async () => ({});

  /**
   * Interfaz pública de lectura de preparatorias para otros módulos (p. ej. Monitoreo HU 2/3).
   */
  const catalogoPreparatorias = Object.freeze({
    /**
     * Devuelve los alias únicos y ordenados de las preparatorias activas.
     * @returns {Promise<string[]>}
     */
    listarNombresPreparatorias: async () => {
      const preparatorias = await repositorio.listarPreparatorias({ soloActivas: true });
      return Array.from(new Set(preparatorias.map((p) => p.alias).filter(Boolean))).sort();
    },

    /**
     * Busca una preparatoria por alias o nombre completo (insensible a acentos y mayúsculas).
     * @param {string} nombre
     */
    obtenerPreparatoriaPorNombre: (nombre) => repositorio.obtenerPreparatoriaPorNombre(nombre),
  });

  const sincronizadorHu8 =
    opciones.sincronizadorHu8 !== undefined
      ? opciones.sincronizadorHu8
      : crearSincronizadorHu8({
        repositorio,
        sincronizacionCatalogo: opciones.sincronizacionCatalogoHu8 ?? null,
      });

  const listarPreparatoriasCasoUso = new ListarPreparatoriasCasoUso({
    repositorio,
    contarAspirantesPorPreparatoria,
  });

  const obtenerPreparatoriaCasoUso = new ObtenerPreparatoriaCasoUso({
    repositorio,
    contarAspirantesPorPreparatoria,
  });

  const crearPreparatoriaCasoUso = new CrearPreparatoriaCasoUso({
    repositorio,
    contarAspirantesPorPreparatoria,
    sincronizadorHu8,
  });

  const actualizarPreparatoriaCasoUso = new ActualizarPreparatoriaCasoUso({
    repositorio,
    contarAspirantesPorPreparatoria,
    sincronizadorHu8,
  });

  const eliminarPreparatoriaCasoUso = new EliminarPreparatoriaCasoUso({
    repositorio,
    contarAspirantesPorPreparatoria,
    sincronizadorHu8,
  });

  const listarFaqCasoUso = new ListarFaqCasoUso({ repositorio });
  const umbralConfigurado =
    opciones.umbralCoincidenciaFaq ??
    process.env.SIRA_FAQ_UMBRAL ??
    UMBRAL_COINCIDENCIA_FAQ_PREDETERMINADO;
  const umbralCoincidenciaFaq =
    typeof umbralConfigurado === "string" && umbralConfigurado.trim() === ""
      ? UMBRAL_COINCIDENCIA_FAQ_PREDETERMINADO
      : Number(umbralConfigurado);
  const consultarFaqBotCasoUso = new ConsultarFaqBotCasoUso({
    repositorio,
    umbral: umbralCoincidenciaFaq,
  });
  // API interna en proceso: solo la consumen otros módulos del monolito (p. ej. HU4/EQ-137).
  // No se publica como endpoint HTTP anónimo ni se mezcla con la administración FAQ.
  const consultaBot = Object.freeze({
    umbral: consultarFaqBotCasoUso.umbral,
    consultar: (entrada) => consultarFaqBotCasoUso.ejecutar(entrada),
  });
  const gestionarCategoriasFaqCasoUso = new GestionarCategoriasFaqCasoUso({
    repositorio,
    sincronizadorHu8,
  });
  const gestionarPreguntasFaqCasoUso = new GestionarPreguntasFaqCasoUso({
    repositorio,
    sincronizadorHu8,
  });
  const gestionarLogoPreparatoriaCasoUso = new GestionarLogoPreparatoriaCasoUso({
    repositorio,
    directorioLogos:
      opciones.directorioLogos ||
      process.env.SIRA_DIRECTORIO_LOGOS ||
      DIRECTORIO_LOGOS_POR_DEFECTO,
  });
  const gestionarTramitesPreparatoriaCasoUso = new GestionarTramitesPreparatoriaCasoUso({
    repositorio,
  });

  const controlador = new ConocimientoControlador({
    repositorio,
    listarPreparatoriasCasoUso,
    obtenerPreparatoriaCasoUso,
    crearPreparatoriaCasoUso,
    actualizarPreparatoriaCasoUso,
    eliminarPreparatoriaCasoUso,
    listarFaqCasoUso,
    consultarFaqBotCasoUso,
    consultaBot,
    gestionarCategoriasFaqCasoUso,
    gestionarPreguntasFaqCasoUso,
    gestionarLogoPreparatoriaCasoUso,
    gestionarTramitesPreparatoriaCasoUso,
    sincronizadorHu8,
  });

  const enrutador = crearEnrutadorConocimiento({ controlador });

  return {
    repositorio,
    catalogoPreparatorias,
    contarAspirantesPorPreparatoria,
    sincronizadorHu8,
    listarPreparatoriasCasoUso,
    obtenerPreparatoriaCasoUso,
    crearPreparatoriaCasoUso,
    actualizarPreparatoriaCasoUso,
    eliminarPreparatoriaCasoUso,
    listarFaqCasoUso,
    consultarFaqBotCasoUso,
    consultaBot,
    gestionarCategoriasFaqCasoUso,
    gestionarPreguntasFaqCasoUso,
    gestionarLogoPreparatoriaCasoUso,
    gestionarTramitesPreparatoriaCasoUso,
    controlador,
    enrutador,
  };
}

export {
  ErrorConocimiento,
  METODOS_REPOSITORIO_CONOCIMIENTO,
  implementaRepositorioConocimiento,
  PATRON_CCT,
  ALCANCES_FAQ_PERMITIDOS,
  normalizarTextoBusqueda,
  normalizarCct,
  validarCct,
  validarPreparatoria,
  validarDocumentoPreparatoria,
  validarTramitePreparatoria,
  validarPreguntaFaq,
  validarCategoriaFaq,
  verificarAdministrador,
  ListarPreparatoriasCasoUso,
  ObtenerPreparatoriaCasoUso,
  CrearPreparatoriaCasoUso,
  ActualizarPreparatoriaCasoUso,
  EliminarPreparatoriaCasoUso,
  DIRECTORIO_LOGOS_POR_DEFECTO,
  TAMANO_MAXIMO_LOGO_BYTES,
  TIPOS_MIME_LOGO_PERMITIDOS,
  GestionarLogoPreparatoriaCasoUso,
  detectarTipoImagenPorMagicBytes,
  validarImagenLogo,
  GestionarTramitesPreparatoriaCasoUso,
  ListarFaqCasoUso,
  ConsultarFaqBotCasoUso,
  UMBRAL_COINCIDENCIA_FAQ_PREDETERMINADO,
  ALGORITMO_PUNTUACION_FAQ,
  puntuarCoincidenciaFaq,
  tokenizarPreguntaFaq,
  GestionarCategoriasFaqCasoUso,
  GestionarPreguntasFaqCasoUso,
  crearSincronizadorHu8,
  ENLACE_CATALOGO_HU8,
  PATRON_ID_HU8,
  construirIdEstableHu8,
  construirMensajeHu8DesdeDocumento,
  construirMensajeHu8DesdeFaq,
  generarIdMensajeHu8Documento,
  generarIdMensajeHu8Faq,
  generarLlaveHu8Faq,
  slugEstableHu8,
  RepositorioConocimientoMemoria,
  RepositorioConocimientoPostgres,
  ConocimientoControlador,
  crearEnrutadorConocimiento,
};
