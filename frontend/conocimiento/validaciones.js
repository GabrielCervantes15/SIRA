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

/**
 * Normaliza texto para comparaciones sin acentos ni distinción de mayúsculas.
 * @param {unknown} texto
 * @returns {string}
 */
export function normalizarTextoComparacion(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function limpiarTextoOpcionalCliente(valor, maxLongitud = null) {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  if (!limpio) return null;
  return maxLongitud ? limpio.slice(0, maxLongitud) : limpio;
}

/**
 * Valida la lista de documentos configurados para una preparatoria contra el catálogo fijo.
 * @param {Array<Record<string, unknown>>} [documentos]
 * @param {Array<{ id: string, nombre?: string }>} [tiposDocumento]
 */
export function validarDocumentosPreparatoriaCliente(
  documentos = [],
  tiposDocumento = []
) {
  if (!Array.isArray(documentos)) {
    return {
      valido: false,
      codigo: "DOCUMENTOS_INVALIDOS",
      mensaje: "Los documentos deben proporcionarse como una lista.",
      errores: [{ indice: 0, mensaje: "Lista de documentos inválida." }],
      datos: [],
    };
  }

  const tiposPermitidos = Array.isArray(tiposDocumento) && tiposDocumento.length > 0
    ? new Set(tiposDocumento.map((t) => String(t.id)))
    : null;
  const tiposVistos = new Set();
  const errores = [];
  const datos = [];

  documentos.forEach((doc, indice) => {
    if (!doc || typeof doc !== "object" || doc.activo === false) {
      return;
    }

    const tipoDocumentoId =
      typeof doc.tipoDocumentoId === "string" ? doc.tipoDocumentoId.trim() : "";
    const instrucciones =
      typeof doc.instrucciones === "string" ? doc.instrucciones.trim() : "";
    const errorItem = {};

    if (!tipoDocumentoId) {
      errorItem.tipoDocumentoId = "El tipo de documento es obligatorio.";
    } else if (tiposPermitidos && !tiposPermitidos.has(tipoDocumentoId)) {
      errorItem.tipoDocumentoId = "El tipo de documento no pertenece al catálogo fijo.";
    } else if (tiposVistos.has(tipoDocumentoId)) {
      errorItem.tipoDocumentoId = "Este tipo de documento está repetido.";
    }

    if (!instrucciones) {
      errorItem.instrucciones =
        "Las instrucciones para obtener el documento son obligatorias.";
    }

    if (Object.keys(errorItem).length > 0) {
      errores.push({
        indice,
        tipoDocumentoId,
        ...errorItem,
        mensaje: Object.values(errorItem)[0],
      });
      return;
    }

    tiposVistos.add(tipoDocumentoId);
    datos.push({
      tipoDocumentoId,
      instrucciones,
      areaResponsable: limpiarTextoOpcionalCliente(doc.areaResponsable, 150),
      requisitos: limpiarTextoOpcionalCliente(doc.requisitos),
      enlacePortal: limpiarTextoOpcionalCliente(doc.enlacePortal, 300),
    });
  });

  return {
    valido: errores.length === 0,
    codigo: errores.length === 0 ? "" : "DOCUMENTO_INVALIDO",
    mensaje: errores[0]?.mensaje || "",
    errores,
    datos,
  };
}

/**
 * Valida los trámites hijos de una preparatoria, evitando vacíos y nombres duplicados.
 * @param {Array<Record<string, unknown>>} [tramites]
 */
export function validarTramitesPreparatoriaCliente(tramites = []) {
  if (!Array.isArray(tramites)) {
    return {
      valido: false,
      codigo: "TRAMITES_INVALIDOS",
      mensaje: "Los trámites deben proporcionarse como una lista.",
      errores: [{ indice: 0, mensaje: "Lista de trámites inválida." }],
      datos: [],
    };
  }

  const nombresVistos = new Set();
  const errores = [];
  const datos = [];
  let codigo = "";

  tramites.forEach((tramite, indice) => {
    const nombre = typeof tramite?.nombre === "string" ? tramite.nombre.trim() : "";
    const descripcion =
      typeof tramite?.descripcion === "string" ? tramite.descripcion.trim() : "";
    const errorItem = {};

    if (!nombre) {
      errorItem.nombre = "El nombre del trámite es obligatorio.";
    } else if (nombre.length > 150) {
      errorItem.nombre = "El nombre del trámite no puede exceder 150 caracteres.";
    } else {
      const clave = normalizarTextoComparacion(nombre);
      if (nombresVistos.has(clave)) {
        errorItem.nombre =
          "Ya existe un trámite con ese nombre en esta preparatoria.";
        if (!codigo) codigo = "TRAMITE_DUPLICADO";
      } else {
        nombresVistos.add(clave);
      }
    }

    if (!descripcion) {
      errorItem.descripcion = "La descripción del trámite es obligatoria.";
    }

    if (Object.keys(errorItem).length > 0) {
      if (!codigo) codigo = "TRAMITE_INVALIDO";
      errores.push({
        indice,
        ...errorItem,
        mensaje: Object.values(errorItem)[0],
      });
      return;
    }

    const idLimpio = typeof tramite?.id === "string" ? tramite.id.trim() : "";
    datos.push({
      ...(idLimpio ? { id: idLimpio } : {}),
      nombre,
      descripcion,
      orden: indice + 1,
    });
  });

  return {
    valido: errores.length === 0,
    codigo,
    mensaje: errores[0]?.mensaje || "",
    errores,
    datos,
  };
}

/**
 * Reordena un trámite hacia arriba o abajo asignando `orden` consecutivo.
 * @param {Array<Record<string, unknown>>} tramites
 * @param {number} indice
 * @param {"subir"|"bajar"|number} direccion
 */
export function moverTramiteEnLista(tramites = [], indice, direccion) {
  if (!Array.isArray(tramites) || tramites.length === 0) return [];
  const delta =
    direccion === "subir" || direccion === -1
      ? -1
      : direccion === "bajar" || direccion === 1
        ? 1
        : 0;
  const copia = tramites.map((item) => ({ ...item }));
  const destino = indice + delta;

  if (
    delta !== 0 &&
    indice >= 0 &&
    indice < copia.length &&
    destino >= 0 &&
    destino < copia.length
  ) {
    const temporal = copia[indice];
    copia[indice] = copia[destino];
    copia[destino] = temporal;
  }

  return copia.map((item, idx) => ({
    ...item,
    orden: idx + 1,
  }));
}


// ---------------------------------------------------------------------------
// Preguntas frecuentes (EQ-157 / HU10-12)
// ---------------------------------------------------------------------------

export const ALCANCES_FAQ_CLIENTE = ["GENERAL", "ESPECIFICO"];
export const MAX_PROGRAMA_O_PROCESO_FAQ = 150;
export const MAX_NOMBRE_CATEGORIA_FAQ = 120;

/**
 * Valida una pregunta frecuente (alta, edición o pregunta inicial de una categoría).
 * @param {Record<string, unknown>} [entrada]
 * @param {{ requerirCategoria?: boolean }} [opciones]
 */
export function validarPreguntaFaqCliente(entrada = {}, { requerirCategoria = true } = {}) {
  const errores = {};
  const categoriaId =
    typeof entrada.categoriaId === "string" ? entrada.categoriaId.trim() : "";
  const pregunta = typeof entrada.pregunta === "string" ? entrada.pregunta.trim() : "";
  const respuesta = typeof entrada.respuesta === "string" ? entrada.respuesta.trim() : "";
  const alcance =
    entrada.alcance === undefined || entrada.alcance === null || entrada.alcance === ""
      ? "GENERAL"
      : String(entrada.alcance).trim().toUpperCase();
  const programaCrudo =
    typeof entrada.programaOProceso === "string" ? entrada.programaOProceso.trim() : "";

  if (requerirCategoria && !categoriaId) {
    errores.categoriaId = "Selecciona la categoría de la pregunta.";
  }
  if (!pregunta) {
    errores.pregunta = "La pregunta es obligatoria.";
  }
  if (!respuesta) {
    errores.respuesta = "La respuesta es obligatoria.";
  }
  if (!ALCANCES_FAQ_CLIENTE.includes(alcance)) {
    errores.alcance = "El alcance debe ser General o Específico.";
  }

  let programaOProceso = null;
  if (alcance === "ESPECIFICO") {
    if (!programaCrudo) {
      errores.programaOProceso =
        "Indica el programa o proceso para una pregunta de alcance específico.";
    } else if (programaCrudo.length > MAX_PROGRAMA_O_PROCESO_FAQ) {
      errores.programaOProceso =
        `El programa o proceso no puede exceder ${MAX_PROGRAMA_O_PROCESO_FAQ} caracteres.`;
    } else {
      programaOProceso = programaCrudo;
    }
  }

  return {
    valido: Object.keys(errores).length === 0,
    errores,
    mensaje: Object.values(errores)[0] || "",
    datos: {
      ...(requerirCategoria ? { categoriaId } : {}),
      pregunta,
      respuesta,
      alcance,
      programaOProceso,
    },
  };
}

/**
 * Valida una categoría de FAQ. Al crearla exige al menos una pregunta válida.
 * @param {Record<string, unknown>} [entrada]
 * @param {{ requerirPreguntas?: boolean }} [opciones]
 */
export function validarCategoriaFaqCliente(entrada = {}, { requerirPreguntas = true } = {}) {
  const errores = {};
  const nombre = typeof entrada.nombre === "string" ? entrada.nombre.trim() : "";
  const preguntasCrudas = Array.isArray(entrada.preguntas) ? entrada.preguntas : [];

  if (!nombre) {
    errores.nombre = "El nombre de la categoría es obligatorio.";
  } else if (nombre.length > MAX_NOMBRE_CATEGORIA_FAQ) {
    errores.nombre =
      `El nombre no puede exceder ${MAX_NOMBRE_CATEGORIA_FAQ} caracteres.`;
  }

  const erroresPreguntas = [];
  const preguntas = [];
  if (requerirPreguntas) {
    if (preguntasCrudas.length === 0) {
      errores.preguntas = "Una categoría debe incluir al menos una pregunta válida.";
    }
    preguntasCrudas.forEach((cruda, indice) => {
      const res = validarPreguntaFaqCliente(cruda, { requerirCategoria: false });
      if (!res.valido) {
        erroresPreguntas.push({ indice, errores: res.errores, mensaje: res.mensaje });
      } else {
        preguntas.push(res.datos);
      }
    });
    if (erroresPreguntas.length > 0 && !errores.preguntas) {
      errores.preguntas =
        `La pregunta ${erroresPreguntas[0].indice + 1}: ${erroresPreguntas[0].mensaje}`;
    }
  }

  return {
    valido: Object.keys(errores).length === 0,
    errores,
    erroresPreguntas,
    mensaje: Object.values(errores)[0] || "",
    datos: {
      nombre,
      ...(requerirPreguntas ? { preguntas } : {}),
    },
  };
}

/**
 * Una pregunta no puede eliminarse si es la última de su categoría (RN-146-09).
 * @param {{ id?: string }} pregunta
 * @param {Array<{ id?: string }>} preguntasDeLaCategoria
 */
export function puedeEliminarPreguntaCliente(pregunta, preguntasDeLaCategoria = []) {
  const total = Array.isArray(preguntasDeLaCategoria) ? preguntasDeLaCategoria.length : 0;
  if (!pregunta || total <= 1) {
    return {
      permitido: false,
      codigo: "ULTIMA_PREGUNTA_DE_CATEGORIA",
      mensaje:
        "Una categoría no puede quedar sin preguntas. Reasigna la pregunta a otra categoría o elimina la categoría después de reasignarla.",
    };
  }
  return { permitido: true, codigo: "", mensaje: "" };
}

/**
 * Una categoría solo puede eliminarse cuando ya no conserva preguntas (CA-146-08).
 * @param {{ totalPreguntas?: number, preguntas?: unknown[] }} categoria
 */
export function puedeEliminarCategoriaCliente(categoria) {
  const total = Number.isFinite(Number(categoria?.totalPreguntas))
    ? Number(categoria.totalPreguntas)
    : Array.isArray(categoria?.preguntas)
      ? categoria.preguntas.length
      : 0;
  if (total > 0) {
    return {
      permitido: false,
      codigo: "CATEGORIA_CON_PREGUNTAS",
      mensaje:
        "No se puede eliminar una categoría que aún tiene preguntas. Primero reasigna sus preguntas a otra categoría.",
    };
  }
  return { permitido: true, codigo: "", mensaje: "" };
}


// ---------------------------------------------------------------------------
// Aviso de mensajes predefinidos hacia HU 8 (EQ-158 / HU10-13)
// ---------------------------------------------------------------------------

export const ENLACE_CATALOGO_HU8_DEFECTO = "/app?vista=mensajes&categoria=RESPUESTA";

/**
 * Valida que el enlace al catálogo de HU 8 sea una ruta relativa segura bajo `/app`.
 * @param {unknown} enlace
 * @returns {string}
 */
export function sanitizarEnlaceCatalogoHu8(enlace) {
  if (typeof enlace !== "string") return ENLACE_CATALOGO_HU8_DEFECTO;
  const limpio = enlace.trim();
  if (!limpio || /[\s\r\n\0]/.test(limpio) || limpio.startsWith("//")) {
    return ENLACE_CATALOGO_HU8_DEFECTO;
  }
  if (limpio === "/app" || limpio.startsWith("/app/") || limpio.startsWith("/app?")) {
    return limpio;
  }
  return ENLACE_CATALOGO_HU8_DEFECTO;
}

/**
 * Formatea el resumen de sincronización HU 10 -> HU 8 en texto legible en español.
 * @param {{ creados?: number, actualizados?: number, desactivados?: number, total?: number, regenerados?: number, enlaceCatalogo?: string }|null|undefined} mensajesHu8
 */
export function formatearAvisoMensajesHu8(mensajesHu8) {
  const enlace = sanitizarEnlaceCatalogoHu8(mensajesHu8?.enlaceCatalogo);
  const textoEnlace = "Ver catálogo de mensajes (HU 8)";

  if (!mensajesHu8 || typeof mensajesHu8 !== "object") {
    return {
      mostrar: false,
      totalCambios: 0,
      texto: "",
      enlace,
      textoEnlace,
    };
  }

  const creados = Math.max(0, Number(mensajesHu8.creados) || 0);
  const actualizados = Math.max(0, Number(mensajesHu8.actualizados) || 0);
  const desactivados = Math.max(0, Number(mensajesHu8.desactivados) || 0);
  const totalCambios = creados + actualizados + desactivados;

  if (totalCambios === 0) {
    const regenerados = Math.max(0, Number(mensajesHu8.regenerados ?? mensajesHu8.total) || 0);
    return {
      mostrar: false,
      totalCambios: 0,
      texto: regenerados > 0
        ? `El catálogo de mensajes predefinidos ya está sincronizado (${regenerados} revisados, sin cambios pendientes).`
        : "El catálogo de mensajes predefinidos no requirió cambios.",
      enlace,
      textoEnlace,
    };
  }

  const partes = [];
  if (creados > 0) {
    partes.push(creados === 1 ? "1 creado" : `${creados} creados`);
  }
  if (actualizados > 0) {
    partes.push(actualizados === 1 ? "1 actualizado" : `${actualizados} actualizados`);
  }
  if (desactivados > 0) {
    partes.push(desactivados === 1 ? "1 desactivado" : `${desactivados} desactivados`);
  }

  return {
    mostrar: true,
    totalCambios,
    texto: `Se actualizaron los mensajes predefinidos en el catálogo (${partes.join(", ")}).`,
    enlace,
    textoEnlace,
  };
}
