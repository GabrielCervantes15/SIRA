/**
 * EQ-114 · BASE-10: puerto de integración con WhatsApp.
 * Los consumidores dependen de este contrato, no de Meta ni del simulador.
 */
export const METODOS_PROVEEDOR_WHATSAPP = Object.freeze([
  "enviarPlantilla",
  "enviarTexto",
  "obtenerEstadoEntrega",
]);

// Coinciden con el catálogo de estados de entrega del esquema aspirantes.
export const ESTADOS_ENTREGA_WHATSAPP = Object.freeze({
  PENDIENTE: "PENDIENTE",
  ENVIADO: "ENVIADO",
  ENTREGADO: "ENTREGADO",
  LEIDO: "LEIDO",
  FALLIDO: "FALLIDO",
});

/**
 * @typedef {Object} SolicitudPlantilla
 * @property {string} telefono Número internacional con + y código de país.
 * @property {string} plantilla Nombre técnico de la plantilla.
 * @property {string} idioma Código de idioma configurado para la plantilla.
 * @property {string[]} [parametros] Valores de texto, en el orden de la plantilla.
 */

/**
 * @typedef {Object} SolicitudTexto  (EQ-132 · HU4-6)
 * @property {string} telefono Número internacional con + y código de país.
 * @property {string} texto Texto libre, 1 a 4096 caracteres.
 * @property {string|Date|null} ultimoEntranteEn Fecha del último mensaje que el aspirante envió a SIRA;
 *   null si nunca escribió. Es lo que abre la ventana de atención de 24 h.
 */

/**
 * @typedef {Object} EstadoEntregaWhatsApp
 * @property {string} whatsappMessageId Identificador opaco del proveedor.
 * @property {keyof typeof ESTADOS_ENTREGA_WHATSAPP} estadoEntrega
 * @property {string} fechaActualizacion Fecha ISO 8601 del estado.
 * @property {string|null} motivoFalla Motivo si el estado es FALLIDO; null en otro caso.
 */

/**
 * @typedef {Object} IProveedorWhatsApp
 * @property {(solicitud: SolicitudPlantilla) => Promise<EstadoEntregaWhatsApp>} enviarPlantilla
 * @property {(solicitud: SolicitudTexto) => Promise<EstadoEntregaWhatsApp>} enviarTexto
 *   Texto libre: solo dentro de la ventana de atención de 24 h (error VENTANA_CERRADA si no).
 * @property {(whatsappMessageId: string) => Promise<EstadoEntregaWhatsApp|null>} obtenerEstadoEntrega
 *   Lee el último estado conocido; null si no existe. No promete consultar Meta directamente.
 */

export class ErrorWhatsApp extends Error {
  constructor(codigo, mensaje, { reintentable = false } = {}) {
    super(mensaje);
    this.name = "ErrorWhatsApp";
    this.codigo = codigo;
    this.reintentable = reintentable === true;
  }
}

/** Longitud máxima del cuerpo de un mensaje de texto de WhatsApp. */
export const LONGITUD_MAXIMA_TEXTO_WHATSAPP = 4096;

/** Ventana de atención: el texto libre solo se permite durante las 24 h posteriores al último mensaje del aspirante. */
export const VENTANA_ATENCION_MS = 24 * 3_600_000;

/**
 * Transiciones válidas del estado de entrega (no se retrocede; se permiten saltos porque
 * Meta puede entregar `delivered` o `read` sin que llegue antes `sent`).
 */
export const TRANSICIONES_ESTADO_ENTREGA = Object.freeze({
  [ESTADOS_ENTREGA_WHATSAPP.PENDIENTE]: [ESTADOS_ENTREGA_WHATSAPP.ENVIADO, ESTADOS_ENTREGA_WHATSAPP.ENTREGADO, ESTADOS_ENTREGA_WHATSAPP.LEIDO, ESTADOS_ENTREGA_WHATSAPP.FALLIDO],
  [ESTADOS_ENTREGA_WHATSAPP.ENVIADO]: [ESTADOS_ENTREGA_WHATSAPP.ENTREGADO, ESTADOS_ENTREGA_WHATSAPP.LEIDO, ESTADOS_ENTREGA_WHATSAPP.FALLIDO],
  [ESTADOS_ENTREGA_WHATSAPP.ENTREGADO]: [ESTADOS_ENTREGA_WHATSAPP.LEIDO],
  [ESTADOS_ENTREGA_WHATSAPP.LEIDO]: [],
  [ESTADOS_ENTREGA_WHATSAPP.FALLIDO]: [],
});

/** ¿Se puede pasar de `actual` a `nuevo`? Repetir el mismo estado no es una transición (es inocuo). */
export function transicionEstadoEntregaValida(actual, nuevo) {
  return Array.isArray(TRANSICIONES_ESTADO_ENTREGA[actual]) && TRANSICIONES_ESTADO_ENTREGA[actual].includes(nuevo);
}

function aMilisegundos(valor) {
  if (valor == null) return null;
  const ms = valor instanceof Date ? valor.getTime() : Date.parse(valor);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Ventana de atención de 24 h de WhatsApp (EQ-121 §3: «24 h desde el último entrante»).
 * Es independiente del límite de contactos nuevos en 24 h de la cola de HU1.
 * @param {string|Date|null} ultimoEntranteEn
 * @param {string|Date} ahora
 * @returns {{ abierta: boolean, ultimoEntranteEn: string|null, cierraEn: string|null }}
 */
export function evaluarVentanaAtencion(ultimoEntranteEn, ahora = new Date()) {
  const ultimo = aMilisegundos(ultimoEntranteEn);
  const actual = aMilisegundos(ahora);
  if (ultimo === null || actual === null) return { abierta: false, ultimoEntranteEn: null, cierraEn: null };
  const cierre = ultimo + VENTANA_ATENCION_MS;
  return {
    abierta: actual < cierre,
    ultimoEntranteEn: new Date(ultimo).toISOString(),
    cierraEn: new Date(cierre).toISOString(),
  };
}

export function implementaProveedorWhatsApp(objeto) {
  return Boolean(objeto && typeof objeto === "object" &&
    METODOS_PROVEEDOR_WHATSAPP.every((metodo) => typeof objeto[metodo] === "function"));
}

/** Validación estructural compartida. No comprueba consentimiento ni aprobación en Meta. */
export function validarSolicitudPlantilla(solicitud) {
  if (!solicitud || typeof solicitud !== "object" || Array.isArray(solicitud)) {
    throw new ErrorWhatsApp("SOLICITUD_INVALIDA", "Se requiere una solicitud de plantilla.");
  }
  const { telefono, plantilla, idioma, parametros = [] } = solicitud;
  if (typeof telefono !== "string" || !/^\+[1-9]\d{7,14}$/.test(telefono)) {
    throw new ErrorWhatsApp("SOLICITUD_INVALIDA", "El teléfono debe tener formato internacional (+ y 8 a 15 dígitos).");
  }
  if (typeof plantilla !== "string" || !/^[a-z0-9_]{1,512}$/.test(plantilla)) {
    throw new ErrorWhatsApp("SOLICITUD_INVALIDA", "Indica el nombre técnico de la plantilla.");
  }
  if (typeof idioma !== "string" || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(idioma)) {
    throw new ErrorWhatsApp("SOLICITUD_INVALIDA", "Indica un código de idioma válido, por ejemplo es_MX.");
  }
  if (!Array.isArray(parametros) || Array.from(parametros).some((p) => typeof p !== "string" || !p.trim())) {
    throw new ErrorWhatsApp("SOLICITUD_INVALIDA", "Los parámetros deben ser textos no vacíos en el orden de la plantilla.");
  }
  return { telefono, plantilla, idioma, parametros: [...parametros] };
}

/**
 * Validación estructural de un mensaje de texto libre (EQ-132). No evalúa la ventana:
 * eso lo hace cada proveedor con su reloj (ver `evaluarVentanaAtencion`).
 */
export function validarSolicitudTexto(solicitud) {
  if (!solicitud || typeof solicitud !== "object" || Array.isArray(solicitud)) {
    throw new ErrorWhatsApp("SOLICITUD_INVALIDA", "Se requiere una solicitud de texto.");
  }
  const { telefono, texto, ultimoEntranteEn = null } = solicitud;
  if (typeof telefono !== "string" || !/^\+[1-9]\d{7,14}$/.test(telefono)) {
    throw new ErrorWhatsApp("SOLICITUD_INVALIDA", "El teléfono debe tener formato internacional (+ y 8 a 15 dígitos).");
  }
  if (typeof texto !== "string" || !texto.trim()) {
    throw new ErrorWhatsApp("SOLICITUD_INVALIDA", "El texto del mensaje no puede estar vacío.");
  }
  if (texto.length > LONGITUD_MAXIMA_TEXTO_WHATSAPP) {
    throw new ErrorWhatsApp("SOLICITUD_INVALIDA", `El texto no puede exceder ${LONGITUD_MAXIMA_TEXTO_WHATSAPP} caracteres.`);
  }
  if (ultimoEntranteEn !== null && aMilisegundos(ultimoEntranteEn) === null) {
    throw new ErrorWhatsApp("SOLICITUD_INVALIDA", "ultimoEntranteEn debe ser una fecha válida o null.");
  }
  return { telefono, texto, ultimoEntranteEn };
}

/** Error uniforme cuando el texto libre se intenta fuera de la ventana de 24 h. */
export function errorVentanaCerrada(ventana) {
  const detalle = ventana.cierraEn ? ` La ventana cerró el ${ventana.cierraEn}.` : " El aspirante aún no ha escrito.";
  return new ErrorWhatsApp("VENTANA_CERRADA", `Fuera de la ventana de atención de 24 h: solo se puede enviar una plantilla aprobada.${detalle}`);
}
