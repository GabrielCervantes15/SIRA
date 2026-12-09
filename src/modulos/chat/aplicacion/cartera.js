/**
 * HU4-7 / EQ-133 · Autorización por cartera para el chat.
 *
 * La cartera vigente la decide Monitoreo (el aspirante tiene su colaboradorId actual), no la
 * copia que guarda la conversación: si HU6 reasigna un aspirante y la conversación aún no se
 * actualizó, el colaborador anterior ya no debe ver el chat.
 */
export class ErrorChat extends Error {
  /** @param {Object} [detalle] Campos extra para el cuerpo de la respuesta (p. ej. `motivo` de la caja). */
  constructor(status, codigo, mensaje, detalle = {}) {
    super(mensaje);
    this.name = "ErrorChat";
    this.status = status;
    this.codigo = codigo;
    this.detalle = detalle;
  }
}

/** Ids con los que el colaborador aparece como dueño de aspirantes (id institucional y alias). */
export function idsCartera(repositorioMonitoreo, idInstitucional) {
  const id = String(idInstitucional ?? "").trim();
  if (!id) throw new ErrorChat(401, "NO_AUTORIZADO", "Se requiere iniciar sesión.");
  return typeof repositorioMonitoreo?._obtenerIdsColaborador === "function"
    ? repositorioMonitoreo._obtenerIdsColaborador(id)
    : new Set([id]);
}

/**
 * Devuelve la conversación y su aspirante si pertenecen a la cartera; si no, lanza 404 o 403.
 * @returns {Promise<{ conversacion: Object, aspirante: Object }>}
 */
export async function cargarConversacionAutorizada({ repositorioMensajeria, repositorioMonitoreo, idInstitucional, conversacionId }) {
  const ids = idsCartera(repositorioMonitoreo, idInstitucional);
  const conversacion = conversacionId ? await repositorioMensajeria.obtenerConversacionPorId(String(conversacionId)) : null;
  if (!conversacion) throw new ErrorChat(404, "NO_ENCONTRADO", "Conversación no encontrada.");
  const aspirante = await repositorioMonitoreo.obtenerAspirantePorId(conversacion.aspiranteId);
  if (!aspirante || !ids.has(aspirante.colaboradorId)) {
    throw new ErrorChat(403, "SIN_PERMISO", "Esta conversación no pertenece a tu cartera.");
  }
  return { conversacion, aspirante };
}

export const nombreDe = (a) => a?.nombreCompleto ?? a?.nombre ?? null;
export const carreraDe = (a) => a?.carreraSolicitada ?? a?.carrera ?? null;

/** Minúsculas y sin acentos, para comparar texto escrito por personas. */
export const normalizar = (texto) => String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/**
 * Conversaciones de la cartera con su aspirante vigente (sin repetir ni incluir las que ya no son del colaborador).
 * @returns {Promise<Array<{ conversacion: Object, aspirante: Object }>>}
 */
export async function conversacionesDeCartera({ repositorioMensajeria, repositorioMonitoreo, idInstitucional }) {
  const ids = idsCartera(repositorioMonitoreo, idInstitucional);
  const vistas = new Map();
  for (const id of ids) {
    for (const conversacion of await repositorioMensajeria.listarPorColaborador(id)) vistas.set(conversacion.id, conversacion);
  }
  const propias = [];
  for (const conversacion of vistas.values()) {
    const aspirante = await repositorioMonitoreo.obtenerAspirantePorId(conversacion.aspiranteId);
    if (aspirante && ids.has(aspirante.colaboradorId)) propias.push({ conversacion, aspirante });
  }
  return propias;
}

/** Suma de no leídos de las conversaciones no cerradas (el número del ícono global del chat). */
export const sumarNoLeidos = (propias) => propias
  .filter(({ conversacion }) => conversacion.estado !== "CERRADA")
  .reduce((suma, { conversacion }) => suma + (conversacion.noLeidos || 0), 0);
