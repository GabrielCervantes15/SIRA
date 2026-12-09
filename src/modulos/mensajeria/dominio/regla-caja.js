/**
 * HU4-8 / EQ-134 · Regla de servidor de la caja de texto del colaborador.
 * Fuente: docs/decisiones/EQ-127_HU4-1_definicion_funcional.md §4.13 (CA-19, CA-20, CA-21).
 *
 * La caja de texto está bloqueada hasta que la IA haya respondido al aspirante y WhatsApp lo haya
 * confirmado por webhook. Funciones puras (sin I/O): el frontend solo pinta lo que el servidor devuelve
 * y el envío del asesor (EQ-135) debe volver a evaluar esta misma regla antes de enviar.
 *
 * Definición de «primera respuesta»: una salida de BOT_IA posterior al primer mensaje del aspirante
 * (una *respuesta* supone que el aspirante escribió antes). Los mensajes automáticos del lote de HU1 se
 * envían sin que el aspirante haya escrito, por eso solos NO desbloquean la caja. Cuenta como confirmada
 * cuando su estado de entrega es ENVIADO, o uno posterior (ENTREGADO, LEIDO), que implica haber sido enviada.
 * PENDIENTE (p. ej. solo HTTP 200 de Meta) y FALLIDO no desbloquean.
 */

export const MOTIVOS_CAJA = Object.freeze({
  SIN_RESPUESTA_DEL_ASPIRANTE: "SIN_RESPUESTA_DEL_ASPIRANTE",
  PRIMERA_RESPUESTA_PENDIENTE: "PRIMERA_RESPUESTA_PENDIENTE",
  PRIMERA_RESPUESTA_FALLIDA: "PRIMERA_RESPUESTA_FALLIDA",
  CONVERSACION_CERRADA: "CONVERSACION_CERRADA",
  OTRO_ACTOR_TIENE_EL_CONTROL: "OTRO_ACTOR_TIENE_EL_CONTROL",
  SIN_PERMISO: "SIN_PERMISO",
});

const MENSAJES_CAJA = Object.freeze({
  SIN_RESPUESTA_DEL_ASPIRANTE: "El contacto humano directo solo se habilita tras la primera respuesta del aspirante.",
  PRIMERA_RESPUESTA_PENDIENTE: "Se habilitará cuando WhatsApp confirme el envío de la primera respuesta automática.",
  PRIMERA_RESPUESTA_FALLIDA: "La primera respuesta automática no pudo enviarse; la caja sigue bloqueada.",
  CONVERSACION_CERRADA: "La conversación está cerrada.",
  OTRO_ACTOR_TIENE_EL_CONTROL: "Otra persona tiene el control de esta conversación.",
  SIN_PERMISO: "No tienes permiso para escribir en esta conversación.",
});

const ESTADOS_ENVIO_CONFIRMADO = new Set(["ENVIADO", "ENTREGADO", "LEIDO"]);

/**
 * ¿La IA ya respondió al aspirante y WhatsApp lo confirmó? No depende de quién consulta.
 * @param {Array<{ direccion: string, remitenteTipo: string, estadoEntrega: string }>} mensajes Del más antiguo al más reciente.
 * @returns {{ confirmada: boolean, motivo: string|null }} motivo null si está confirmada.
 */
export function evaluarPrimeraRespuesta(mensajes = []) {
  const primeraEntrante = mensajes.findIndex((m) => m.direccion === "ENTRANTE" && m.remitenteTipo === "ASPIRANTE");
  if (primeraEntrante < 0) return { confirmada: false, motivo: MOTIVOS_CAJA.SIN_RESPUESTA_DEL_ASPIRANTE };

  const respuestas = mensajes.slice(primeraEntrante + 1).filter((m) => m.direccion === "SALIENTE" && m.remitenteTipo === "BOT_IA");
  if (respuestas.some((m) => ESTADOS_ENVIO_CONFIRMADO.has(m.estadoEntrega))) return { confirmada: true, motivo: null };
  if (respuestas.length > 0 && respuestas.every((m) => m.estadoEntrega === "FALLIDO")) {
    return { confirmada: false, motivo: MOTIVOS_CAJA.PRIMERA_RESPUESTA_FALLIDA };
  }
  return { confirmada: false, motivo: MOTIVOS_CAJA.PRIMERA_RESPUESTA_PENDIENTE };
}

/**
 * Quién tiene el control humano ahora, según las intervenciones (en orden cronológico):
 * TOMAR lo asigna; DEVOLVER_IA y TERMINAR_INTERVENCION lo liberan; ENVIAR no lo cambia.
 * @returns {{ actorId: string, actorTipo: string }|null}
 */
export function controladorActual(intervenciones = []) {
  let controlador = null;
  for (const i of intervenciones) {
    if (i.accion === "TOMAR") controlador = { actorId: i.actorId, actorTipo: i.actorTipo };
    else if (i.accion === "DEVOLVER_IA" || i.accion === "TERMINAR_INTERVENCION") controlador = null;
  }
  return controlador;
}

/**
 * Estado de la caja de texto para un actor concreto.
 * Orden de las comprobaciones: permiso → conversación cerrada → primera respuesta → control de otra persona.
 *
 * @param {Object} entrada
 * @param {{ estado: string }} entrada.conversacion
 * @param {Array} entrada.mensajes
 * @param {Array} [entrada.intervenciones]
 * @param {{ ids: Iterable<string>, rol: string, esDuenoCartera: boolean }} entrada.actor
 *   `ids`: identificadores con los que el actor aparece en las intervenciones (id institucional y alias).
 *   Solo el colaborador dueño de la cartera puede escribir; el permiso de administración se define aparte (EQ-127 §4.7).
 * @returns {{ habilitada: boolean, motivo: string|null, mensaje: string|null, primeraRespuestaConfirmada: boolean }}
 */
export function evaluarCaja({ conversacion, mensajes = [], intervenciones = [], actor }) {
  const primera = evaluarPrimeraRespuesta(mensajes);
  const bloqueada = (motivo) => ({ habilitada: false, motivo, mensaje: MENSAJES_CAJA[motivo], primeraRespuestaConfirmada: primera.confirmada });

  if (!actor || actor.rol !== "colaborador" || !actor.esDuenoCartera) return bloqueada(MOTIVOS_CAJA.SIN_PERMISO);
  if (conversacion?.estado === "CERRADA") return bloqueada(MOTIVOS_CAJA.CONVERSACION_CERRADA);
  if (!primera.confirmada) return bloqueada(primera.motivo);

  if (conversacion?.estado === "EN_ATENCION_HUMANA") {
    const controlador = controladorActual(intervenciones);
    const ids = new Set(actor.ids ?? []);
    if (controlador && !ids.has(controlador.actorId)) return bloqueada(MOTIVOS_CAJA.OTRO_ACTOR_TIENE_EL_CONTROL);
  }
  return { habilitada: true, motivo: null, mensaje: null, primeraRespuestaConfirmada: true };
}
