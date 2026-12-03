/**
 * Helpers de formateo y cálculo de `numeroAspirantes` para respuestas de Preparatorias (EQ-149).
 */
import { normalizarTextoBusqueda } from "../dominio/validaciones-conocimiento.js";

/**
 * Construye un mapa normalizado (sin acentos ni mayúsculas) de conteos de aspirantes por preparatoria.
 * @param {Record<string, number>|null|undefined} conteosPorPreparatoria
 * @returns {Map<string, number>}
 */
export function construirMapaConteosNormalizados(conteosPorPreparatoria) {
  const mapa = new Map();
  if (!conteosPorPreparatoria || typeof conteosPorPreparatoria !== "object") {
    return mapa;
  }

  for (const [nombre, total] of Object.entries(conteosPorPreparatoria)) {
    const clave = normalizarTextoBusqueda(nombre);
    const cantidad = Number(total);
    if (!clave || !Number.isFinite(cantidad)) continue;
    mapa.set(clave, (mapa.get(clave) ?? 0) + cantidad);
  }
  return mapa;
}

/**
 * Calcula el número de aspirantes asociados a una preparatoria en SIRA (RN-146-04).
 * Busca primero por alias normalizado y, como respaldo, por nombre completo normalizado.
 * @param {{ alias: string, nombreCompleto?: string }} preparatoria
 * @param {Map<string, number>} mapaConteos
 * @returns {number}
 */
export function obtenerNumeroAspirantes(preparatoria, mapaConteos) {
  const porAlias = mapaConteos.get(normalizarTextoBusqueda(preparatoria.alias));
  if (porAlias !== undefined) return porAlias;

  if (preparatoria.nombreCompleto) {
    const porNombre = mapaConteos.get(normalizarTextoBusqueda(preparatoria.nombreCompleto));
    if (porNombre !== undefined) return porNombre;
  }

  return 0;
}

/**
 * Formatea la información de logotipo (o `null` si no tiene).
 * @param {{ logoRuta?: string|null, logoMime?: string|null }} preparatoria
 */
export function construirLogo(preparatoria) {
  if (!preparatoria.logoRuta) return null;
  return {
    ruta: preparatoria.logoRuta,
    mime: preparatoria.logoMime ?? null,
  };
}

/**
 * Enriquecimiento de los documentos de una preparatoria con el nombre del tipo del catálogo fijo.
 * @param {Array<Object>} documentos
 * @param {Map<string, { id: string, nombre: string, orden: number }>} mapaTipos
 */
export function enriquecerDocumentos(documentos, mapaTipos) {
  return (documentos || []).map((doc) => ({
    id: doc.id,
    tipoDocumentoId: doc.tipoDocumentoId,
    tipoDocumentoNombre: mapaTipos.get(doc.tipoDocumentoId)?.nombre ?? doc.tipoDocumentoId,
    instrucciones: doc.instrucciones,
    areaResponsable: doc.areaResponsable ?? null,
    requisitos: doc.requisitos ?? null,
    enlacePortal: doc.enlacePortal ?? null,
    updatedAt: doc.updatedAt,
  }));
}

/**
 * Formatea el resumen de una preparatoria para el listado paginado.
 */
export function formatearResumenPreparatoria(
  preparatoria,
  { numeroAspirantes = 0, totalDocumentos = 0, totalTramites = 0 } = {}
) {
  return {
    id: preparatoria.id,
    alias: preparatoria.alias,
    nombreCompleto: preparatoria.nombreCompleto,
    cct: preparatoria.cct ?? null,
    direccion: preparatoria.direccion ?? null,
    logo: construirLogo(preparatoria),
    informacionAdicional: preparatoria.informacionAdicional ?? null,
    activo: preparatoria.activo !== false,
    numeroAspirantes,
    totalDocumentos,
    totalTramites,
    createdAt: preparatoria.createdAt,
    updatedAt: preparatoria.updatedAt,
  };
}

/**
 * Formatea la ficha completa de una preparatoria (detalle, alta y edición).
 */
export function formatearDetallePreparatoria(
  preparatoria,
  { numeroAspirantes = 0, documentos = [], tramites = [], mapaTipos = new Map() } = {}
) {
  return {
    id: preparatoria.id,
    alias: preparatoria.alias,
    nombreCompleto: preparatoria.nombreCompleto,
    cct: preparatoria.cct ?? null,
    direccion: preparatoria.direccion ?? null,
    logo: construirLogo(preparatoria),
    informacionAdicional: preparatoria.informacionAdicional ?? null,
    activo: preparatoria.activo !== false,
    numeroAspirantes,
    documentos: enriquecerDocumentos(documentos, mapaTipos),
    tramites: (tramites || []).map((t) => ({
      id: t.id,
      nombre: t.nombre,
      descripcion: t.descripcion,
      orden: t.orden,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    })),
    createdAt: preparatoria.createdAt,
    updatedAt: preparatoria.updatedAt,
  };
}
