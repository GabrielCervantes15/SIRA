/**
 * Generador puro y determinista de llaves e identificadores hacia el catálogo de HU 8 (EQ-153 / HU10-8).
 *
 * Garantiza:
 *   - IDs estables compatibles con `PATRON_ID = /^[a-z][a-z0-9_-]{2,59}$/` (máx. 60 caracteres).
 *   - Llaves estables para FAQ (`RN-146-12` a `RN-146-14`) y documentos de preparatoria.
 *   - Mensajes de categoría `RESPUESTA` y disparador `RESPUESTA`.
 */
import { createHash } from "node:crypto";

export const PATRON_ID_HU8 = /^[a-z][a-z0-9_-]{2,59}$/;
export const ENLACE_CATALOGO_HU8 = "/app?vista=mensajes&categoria=RESPUESTA";

const VARIABLES_PERMITIDAS_HU8 = new Set(["aspirante", "carrera", "valor", "magnitud"]);

/**
 * Convierte un texto arbitrario en un slug estable en minúsculas sin acentos (`[a-z0-9-]`).
 * @param {unknown} valor
 * @returns {string}
 */
export function slugEstableHu8(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Construye un identificador válido para `mensajes.catalogo_mensaje.id` (`3..60` chars).
 * Si supera 60 caracteres, acota de forma determinista añadiendo un hash SHA-256 corto (8 hex).
 * @param {string} prefijo
 * @param {string} cuerpo
 * @param {string} semillaHash
 * @returns {string}
 */
export function construirIdEstableHu8(prefijo, cuerpo, semillaHash) {
  const baseLimpia = `${prefijo}-${cuerpo || "item"}`
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");

  const conInicioLetra = /^[a-z]/.test(baseLimpia) ? baseLimpia : `m-${baseLimpia}`;
  if (conInicioLetra.length >= 3 && conInicioLetra.length <= 60) {
    return conInicioLetra;
  }

  const hash8 = createHash("sha256").update(String(semillaHash)).digest("hex").slice(0, 8);
  if (conInicioLetra.length < 3) {
    return `hu10-${hash8}`;
  }

  const recorte = conInicioLetra.slice(0, 51).replace(/[-_]+$/g, "");
  return `${recorte}-${hash8}`;
}

function sanitizarTextoParaCatalogo(texto) {
  return String(texto ?? "")
    .trim()
    .replace(/\{\{?\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}?/g, (completo, nombre) =>
      VARIABLES_PERMITIDAS_HU8.has(nombre) ? completo : `[${nombre}]`
    );
}

/**
 * Devuelve el `id` estable del mensaje en HU 8 correspondiente a una FAQ.
 * Si la FAQ ya cuenta con un `mensajeHu8Id` válido (p. ej. `res-001` de semilla o uno generado antes),
 * lo conserva para actualizar el mismo registro sin duplicar.
 * @param {{ id: string, mensajeHu8Id?: string|null }} faq
 * @returns {string}
 */
export function generarIdMensajeHu8Faq(faq) {
  const existente = typeof faq?.mensajeHu8Id === "string" ? faq.mensajeHu8Id.trim() : "";
  if (existente && PATRON_ID_HU8.test(existente)) {
    return existente;
  }
  const slug = slugEstableHu8(faq?.id).replace(/^faq-/, "") || "pregunta";
  return construirIdEstableHu8("hu10-faq", slug, `faq::${faq?.id ?? ""}`);
}

/**
 * Genera la llave legible y estable almacenada en `faq.llaveHu8` (máx. 120 chars).
 * @param {{ pregunta: string, alcance?: string, programaOProceso?: string|null }} faq
 * @returns {string}
 */
export function generarLlaveHu8Faq(faq) {
  const pregunta = String(faq?.pregunta ?? "").trim();
  const esEspecifico = String(faq?.alcance ?? "GENERAL").trim().toUpperCase() === "ESPECIFICO";
  const programa = typeof faq?.programaOProceso === "string" ? faq.programaOProceso.trim() : "";
  const cruda = esEspecifico && programa ? `FAQ [${programa}]: ${pregunta}` : `FAQ: ${pregunta}`;
  return cruda.slice(0, 120);
}

/**
 * Construye el payload de catálogo HU 8 para una pregunta frecuente.
 * @param {Object} faq
 * @param {{ categoriaNombre?: string|null }} [opciones]
 */
export function construirMensajeHu8DesdeFaq(faq, { categoriaNombre = null } = {}) {
  const id = generarIdMensajeHu8Faq(faq);
  const llaveHu8 = generarLlaveHu8Faq(faq);
  const pregunta = String(faq?.pregunta ?? "").trim();
  const texto = sanitizarTextoParaCatalogo(faq?.respuesta);
  const grupo = (categoriaNombre && String(categoriaNombre).trim()) || "Preguntas frecuentes";
  const esEspecifico = String(faq?.alcance ?? "GENERAL").trim().toUpperCase() === "ESPECIFICO";
  const programa = typeof faq?.programaOProceso === "string" ? faq.programaOProceso.trim() : "";

  const llaves = [{ tipo: "FAQ", valor: pregunta.slice(0, 300) }];
  if (esEspecifico && programa) {
    llaves.push({ tipo: "Programa o proceso", valor: programa.slice(0, 300) });
  }

  const reglas = [
    `Categoría en Centro de Conocimiento: «${grupo}».`,
    esEspecifico && programa
      ? `Alcance específico: aplica únicamente para «${programa}».`
      : "Alcance general: aplica a cualquier aspirante.",
  ];

  return {
    id,
    llaveHu8,
    mensajeCatalogo: {
      id,
      categoria: "RESPUESTA",
      disparador: "RESPUESTA",
      nombre: pregunta.slice(0, 120),
      grupo: grupo.slice(0, 60),
      pregunta: pregunta.slice(0, 300),
      texto,
      requierePlantillaMeta: false,
      plantillaMeta: null,
      fuente: "HU10",
      llaves,
      reglas,
    },
  };
}

/**
 * Devuelve el `id` determinista en HU 8 para un documento de preparatoria.
 * @param {string} preparatoriaId
 * @param {string} tipoDocumentoId
 * @returns {string}
 */
export function generarIdMensajeHu8Documento(preparatoriaId, tipoDocumentoId) {
  const prepSlug = slugEstableHu8(preparatoriaId).replace(/^prep-/, "") || "plantel";
  const tipoSlug = slugEstableHu8(tipoDocumentoId) || "documento";
  return construirIdEstableHu8(
    "hu10-prep",
    `${prepSlug}-${tipoSlug}`,
    `prep::${preparatoriaId}::${tipoDocumentoId}`
  );
}

/**
 * Construye el payload de catálogo HU 8 para las instrucciones de un documento de preparatoria.
 * @param {Object} preparatoria
 * @param {Object} documento
 * @param {{ tipoDocumentoNombre?: string }} [opciones]
 */
export function construirMensajeHu8DesdeDocumento(
  preparatoria,
  documento,
  { tipoDocumentoNombre } = {}
) {
  const id = generarIdMensajeHu8Documento(preparatoria.id, documento.tipoDocumentoId);
  const nombreTipo =
    (tipoDocumentoNombre && String(tipoDocumentoNombre).trim()) ||
    (documento.tipoDocumentoNombre && String(documento.tipoDocumentoNombre).trim()) ||
    String(documento.tipoDocumentoId);
  const alias = String(preparatoria.alias ?? preparatoria.nombreCompleto ?? preparatoria.id).trim();
  const pregunta = `¿Cómo obtengo ${nombreTipo} en ${alias}?`;

  const partesTexto = [String(documento.instrucciones ?? "").trim()];
  if (documento.areaResponsable && String(documento.areaResponsable).trim()) {
    partesTexto.push(`Área responsable: ${String(documento.areaResponsable).trim()}.`);
  }
  if (documento.requisitos && String(documento.requisitos).trim()) {
    const req = String(documento.requisitos).trim();
    partesTexto.push(`Requisitos: ${req.endsWith(".") ? req : `${req}.`}`);
  }
  if (documento.enlacePortal && String(documento.enlacePortal).trim()) {
    partesTexto.push(`Portal: ${String(documento.enlacePortal).trim()}`);
  }
  const texto = sanitizarTextoParaCatalogo(partesTexto.filter(Boolean).join(" "));

  return {
    id,
    mensajeCatalogo: {
      id,
      categoria: "RESPUESTA",
      disparador: "RESPUESTA",
      nombre: `${alias} · ${nombreTipo}`.slice(0, 120),
      grupo: "Preparatorias",
      pregunta: pregunta.slice(0, 300),
      texto,
      requierePlantillaMeta: false,
      plantillaMeta: null,
      fuente: "HU10",
      llaves: [
        { tipo: "Preparatoria", valor: alias.slice(0, 300) },
        { tipo: "Documento", valor: nombreTipo.slice(0, 300) },
      ],
      reglas: [
        `Instrucciones particulares de «${alias}» para tramitar «${nombreTipo}».`,
        "Generado automáticamente desde el Centro de Conocimiento (HU 10).",
      ],
    },
  };
}
