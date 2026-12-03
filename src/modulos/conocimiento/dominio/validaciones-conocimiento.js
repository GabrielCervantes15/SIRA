/**
 * Validaciones de dominio del módulo Conocimiento (HU 10 · EQ-148).
 * Basadas en docs/EQ-146_Definicion_funcional.md (RN-146-01 a RN-146-11).
 */
import { ErrorConocimiento } from "./errores.js";

export const PATRON_CCT = /^[0-9]{2}[A-Z]{3}[0-9]{4}[A-Z]$/;
export const ALCANCES_FAQ_PERMITIDOS = Object.freeze(["GENERAL", "ESPECIFICO"]);

/**
 * Normaliza una cadena para búsquedas y comparaciones insensibles a acentos,
 * mayúsculas y espacios repetidos.
 * @param {unknown} texto
 * @returns {string}
 */
export function normalizarTextoBusqueda(texto) {
  if (texto == null) return "";
  return String(texto)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normaliza una CCT: trim + mayúsculas. Devuelve `null` si viene vacía o nula.
 * @param {unknown} valor
 * @returns {string|null}
 */
export function normalizarCct(valor) {
  if (valor == null) return null;
  const limpio = String(valor).trim().toUpperCase();
  return limpio === "" ? null : limpio;
}

/**
 * Valida una CCT (opcional según RN-146-03). Si trae valor, debe cumplir `PATRON_CCT`.
 * @param {unknown} valor
 * @returns {string|null} CCT normalizada o null
 */
export function validarCct(valor) {
  const normalizada = normalizarCct(valor);
  if (normalizada === null) return null;
  if (!PATRON_CCT.test(normalizada)) {
    throw new ErrorConocimiento(
      400,
      "CCT_INVALIDA",
      "La CCT debe tener 10 caracteres con formato oficial (ej. 26DCT0037G).",
      { cct: "Formato de CCT inválido. Ejemplo válido: 26DCT0037G." }
    );
  }
  return normalizada;
}

function limpiarTextoOpcional(valor, maxLen) {
  if (valor == null) return null;
  const limpio = String(valor).trim();
  if (!limpio) return null;
  return maxLen && limpio.length > maxLen ? limpio.slice(0, maxLen) : limpio;
}

/**
 * Valida los datos de creación o actualización de una preparatoria (RN-146-02, RN-146-03).
 * @param {Record<string, unknown>} [datos]
 */
export function validarPreparatoria(datos = {}) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
    throw new ErrorConocimiento(
      400,
      "PREPARATORIA_INVALIDA",
      "Los datos de la preparatoria deben enviarse como un objeto."
    );
  }

  const errores = {};
  const alias = typeof datos.alias === "string" ? datos.alias.trim() : "";
  const nombreCompleto =
    typeof datos.nombreCompleto === "string" ? datos.nombreCompleto.trim() : "";

  if (!alias) {
    errores.alias = "El alias de la preparatoria es obligatorio.";
  } else if (alias.length > 120) {
    errores.alias = "El alias no puede exceder 120 caracteres.";
  }

  if (!nombreCompleto) {
    errores.nombreCompleto = "El nombre completo de la preparatoria es obligatorio.";
  } else if (nombreCompleto.length > 220) {
    errores.nombreCompleto = "El nombre completo no puede exceder 220 caracteres.";
  }

  let cct = null;
  try {
    cct = validarCct(datos.cct);
  } catch (err) {
    errores.cct = err.message;
  }

  const direccion = limpiarTextoOpcional(datos.direccion);
  const informacionAdicional = limpiarTextoOpcional(datos.informacionAdicional);
  const logoRuta = limpiarTextoOpcional(datos.logoRuta, 300);
  const logoMime = limpiarTextoOpcional(datos.logoMime, 50);

  if (Object.keys(errores).length > 0) {
    const codigo =
      Object.keys(errores).length === 1 && errores.cct
        ? "CCT_INVALIDA"
        : "PREPARATORIA_INVALIDA";
    throw new ErrorConocimiento(
      400,
      codigo,
      Object.values(errores)[0],
      errores
    );
  }

  return {
    alias,
    nombreCompleto,
    cct,
    direccion,
    logoRuta,
    logoMime,
    informacionAdicional,
    activo: datos.activo === undefined ? true : Boolean(datos.activo),
  };
}

/**
 * Valida las instrucciones particulares de un tipo de documento en una preparatoria (RN-146-06).
 * @param {Record<string, unknown>} [datos]
 */
export function validarDocumentoPreparatoria(datos = {}) {
  const errores = {};
  const tipoDocumentoId =
    typeof datos.tipoDocumentoId === "string" ? datos.tipoDocumentoId.trim() : "";
  const instrucciones =
    typeof datos.instrucciones === "string" ? datos.instrucciones.trim() : "";

  if (!tipoDocumentoId) {
    errores.tipoDocumentoId = "El tipo de documento es obligatorio.";
  }
  if (!instrucciones) {
    errores.instrucciones = "Las instrucciones para obtener el documento son obligatorias.";
  }

  if (Object.keys(errores).length > 0) {
    throw new ErrorConocimiento(
      400,
      "DOCUMENTO_INVALIDO",
      Object.values(errores)[0],
      errores
    );
  }

  return {
    tipoDocumentoId,
    instrucciones,
    areaResponsable: limpiarTextoOpcional(datos.areaResponsable, 150),
    requisitos: limpiarTextoOpcional(datos.requisitos),
    enlacePortal: limpiarTextoOpcional(datos.enlacePortal, 300),
  };
}

/**
 * Valida un trámite hijo de una preparatoria (RN-146-07).
 * @param {Record<string, unknown>} [datos]
 */
export function validarTramitePreparatoria(datos = {}) {
  const errores = {};
  const nombre = typeof datos.nombre === "string" ? datos.nombre.trim() : "";
  const descripcion =
    typeof datos.descripcion === "string" ? datos.descripcion.trim() : "";

  if (!nombre) {
    errores.nombre = "El nombre del trámite es obligatorio.";
  } else if (nombre.length > 150) {
    errores.nombre = "El nombre del trámite no puede exceder 150 caracteres.";
  }

  if (!descripcion) {
    errores.descripcion = "La descripción del trámite es obligatoria.";
  }

  const orden =
    datos.orden === undefined || datos.orden === null ? 1 : Number(datos.orden);
  if (!Number.isInteger(orden) || orden < 1) {
    errores.orden = "El orden del trámite debe ser un entero positivo.";
  }

  if (Object.keys(errores).length > 0) {
    throw new ErrorConocimiento(
      400,
      "TRAMITE_INVALIDO",
      Object.values(errores)[0],
      errores
    );
  }

  return { nombre, descripcion, orden };
}

/**
 * Valida una pregunta frecuente y su alcance (RN-146-10, RN-146-11).
 * @param {Record<string, unknown>} [datos]
 */
export function validarPreguntaFaq(datos = {}) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
    throw new ErrorConocimiento(
      400,
      "FAQ_INVALIDA",
      "Los datos de la pregunta frecuente deben enviarse como un objeto."
    );
  }

  const errores = {};
  const pregunta = typeof datos.pregunta === "string" ? datos.pregunta.trim() : "";
  const respuesta = typeof datos.respuesta === "string" ? datos.respuesta.trim() : "";
  const alcanceCrudo =
    datos.alcance === undefined || datos.alcance === null || datos.alcance === ""
      ? "GENERAL"
      : String(datos.alcance).trim().toUpperCase();

  if (!pregunta) {
    errores.pregunta = "La pregunta es obligatoria.";
  }
  if (!respuesta) {
    errores.respuesta = "La respuesta es obligatoria.";
  }
  if (!ALCANCES_FAQ_PERMITIDOS.includes(alcanceCrudo)) {
    errores.alcance = "El alcance debe ser GENERAL o ESPECIFICO.";
  }

  const programaOProceso = limpiarTextoOpcional(datos.programaOProceso, 150);
  if (alcanceCrudo === "ESPECIFICO" && !programaOProceso) {
    errores.programaOProceso =
      "Para una pregunta de alcance ESPECIFICO debes indicar el programa o proceso.";
  }
  if (alcanceCrudo === "GENERAL" && programaOProceso !== null) {
    errores.programaOProceso =
      "Una pregunta de alcance GENERAL no debe incluir programaOProceso.";
  }

  const orden =
    datos.orden === undefined || datos.orden === null ? 1 : Number(datos.orden);
  if (!Number.isInteger(orden) || orden < 1) {
    errores.orden = "El orden de la pregunta debe ser un entero positivo.";
  }

  if (Object.keys(errores).length > 0) {
    throw new ErrorConocimiento(400, "FAQ_INVALIDA", Object.values(errores)[0], errores);
  }

  return {
    pregunta,
    respuesta,
    alcance: alcanceCrudo,
    programaOProceso: alcanceCrudo === "ESPECIFICO" ? programaOProceso : null,
    llaveHu8: limpiarTextoOpcional(datos.llaveHu8, 120),
    mensajeHu8Id: limpiarTextoOpcional(datos.mensajeHu8Id, 60),
    orden,
  };
}

/**
 * Valida una categoría de FAQ (RN-146-08, RN-146-09, CA-146-08).
 * Al crear (`requerirPreguntas = true`), exige al menos una pregunta válida.
 *
 * @param {Record<string, unknown>} [datos]
 * @param {{ requerirPreguntas?: boolean }} [opciones]
 */
export function validarCategoriaFaq(datos = {}, { requerirPreguntas = true } = {}) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
    throw new ErrorConocimiento(
      400,
      "CATEGORIA_FAQ_INVALIDA",
      "Los datos de la categoría deben enviarse como un objeto."
    );
  }

  const errores = {};
  const nombre = typeof datos.nombre === "string" ? datos.nombre.trim() : "";
  if (!nombre) {
    errores.nombre = "El nombre de la categoría es obligatorio.";
  } else if (nombre.length > 120) {
    errores.nombre = "El nombre de la categoría no puede exceder 120 caracteres.";
  }

  const orden =
    datos.orden === undefined || datos.orden === null ? 1 : Number(datos.orden);
  if (!Number.isInteger(orden) || orden < 1) {
    errores.orden = "El orden de la categoría debe ser un entero positivo.";
  }

  let preguntasValidadas = [];
  if (requerirPreguntas) {
    const crudas = Array.isArray(datos.preguntas) ? datos.preguntas : [];
    if (crudas.length === 0) {
      errores.preguntas =
        "Una categoría de preguntas frecuentes debe contener al menos una pregunta válida.";
    } else {
      try {
        preguntasValidadas = crudas.map((p, idx) =>
          validarPreguntaFaq({ orden: idx + 1, ...p })
        );
      } catch (err) {
        errores.preguntas = err.message;
      }
    }
  }

  if (Object.keys(errores).length > 0) {
    throw new ErrorConocimiento(
      400,
      "CATEGORIA_FAQ_INVALIDA",
      Object.values(errores)[0],
      errores
    );
  }

  return {
    nombre,
    orden,
    ...(requerirPreguntas ? { preguntas: preguntasValidadas } : {}),
  };
}
