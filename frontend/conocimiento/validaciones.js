/**
 * Funciones puras de validación y utilidades para Centro de Conocimiento (EQ-155 / HU10-10).
 * Sin dependencias del DOM para permitir pruebas directas en Node.
 */

export const PATRON_CCT = /^[0-9]{2}[A-Z]{3}[0-9]{4}[A-Z]$/;
export const TAMANO_MAXIMO_LOGO_BYTES = 1024 * 1024;
export const TIPOS_MIME_LOGO_PERMITIDOS = [
  "image/png",
  "image/jpeg",
  "image/webp",
];

/**
 * Normaliza una CCT eliminando espacios y convirtiendo a mayúsculas.
 * @param {unknown} valor
 * @returns {string}
 */
export function normalizarCctCliente(valor) {
  if (typeof valor !== "string") return "";
  return valor.replace(/\s+/g, "").trim().toUpperCase();
}

/**
 * Valida la Clave de Centro de Trabajo (CCT), que es opcional.
 * @param {unknown} valor
 * @returns {{ valida: boolean, normalizada: string|null, mensaje: string }}
 */
export function validarCctCliente(valor) {
  const normalizada = normalizarCctCliente(valor);
  if (!normalizada) {
    return { valida: true, normalizada: null, mensaje: "" };
  }
  if (!PATRON_CCT.test(normalizada)) {
    return {
      valida: false,
      normalizada,
      mensaje: "La CCT debe tener 10 caracteres válidos (ej. 26DCT0037I).",
    };
  }
  return { valida: true, normalizada, mensaje: "" };
}

/**
 * Valida en cliente el archivo de logotipo seleccionado (PNG/JPG/WebP <= 1 MB).
 * @param {{ type?: string, size?: number, name?: string }|null|undefined} archivo
 * @returns {{ valido: boolean, codigo: string, mensaje: string }}
 */
export function validarArchivoLogoCliente(archivo) {
  if (!archivo || typeof archivo !== "object") {
    return {
      valido: false,
      codigo: "ARCHIVO_VACIO",
      mensaje: "Selecciona una imagen válida en formato PNG, JPEG o WebP.",
    };
  }

  const tipo = String(archivo.type || "").split(";")[0].trim().toLowerCase();
  if (!TIPOS_MIME_LOGO_PERMITIDOS.includes(tipo)) {
    return {
      valido: false,
      codigo: "TIPO_NO_PERMITIDO",
      mensaje: "Solo se permiten imágenes PNG, JPEG o WebP.",
    };
  }

  const tamano = Number(archivo.size);
  if (!Number.isFinite(tamano) || tamano <= 0) {
    return {
      valido: false,
      codigo: "ARCHIVO_VACIO",
      mensaje: "El archivo de logotipo está vacío o no se pudo leer.",
    };
  }

  if (tamano > TAMANO_MAXIMO_LOGO_BYTES) {
    return {
      valido: false,
      codigo: "LOGO_DEMASIADO_GRANDE",
      mensaje: "El logotipo no puede superar 1 MB de tamaño.",
    };
  }

  return { valido: true, codigo: "", mensaje: "" };
}

/**
 * Valida los campos del formulario de alta/edición de preparatoria.
 * @param {Record<string, unknown>} [entrada]
 */
export function validarFormularioPreparatoria(entrada = {}) {
  const errores = {};
  const alias = typeof entrada.alias === "string" ? entrada.alias.trim() : "";
  const nombreCompleto =
    typeof entrada.nombreCompleto === "string" ? entrada.nombreCompleto.trim() : "";
  const direccion =
    typeof entrada.direccion === "string" ? entrada.direccion.trim() || null : null;
  const informacionAdicional =
    typeof entrada.informacionAdicional === "string"
      ? entrada.informacionAdicional.trim() || null
      : null;

  if (!alias) {
    errores.alias = "El nombre corto o alias es obligatorio.";
  } else if (alias.length > 120) {
    errores.alias = "El alias no puede exceder 120 caracteres.";
  }

  if (!nombreCompleto) {
    errores.nombreCompleto = "El nombre completo de la preparatoria es obligatorio.";
  } else if (nombreCompleto.length > 220) {
    errores.nombreCompleto = "El nombre completo no puede exceder 220 caracteres.";
  }

  const resCct = validarCctCliente(entrada.cct);
  if (!resCct.valida) {
    errores.cct = resCct.mensaje;
  }

  return {
    valido: Object.keys(errores).length === 0,
    errores,
    datos: {
      alias,
      nombreCompleto,
      cct: resCct.normalizada,
      direccion,
      informacionAdicional,
    },
  };
}

/**
 * Devuelve hasta 2 iniciales en mayúsculas para mostrar como respaldo del logo.
 * @param {string} alias
 * @returns {string}
 */
export function inicialesPreparatoria(alias) {
  const palabras = String(alias || "PR")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (palabras.length === 0) return "PR";
  if (palabras.length === 1) {
    return palabras[0].slice(0, 2).toUpperCase();
  }
  return `${palabras[0][0] || ""}${palabras[1][0] || ""}`.toUpperCase();
}
