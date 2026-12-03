export const ESTADOS = Object.freeze({
  ACTIVA: "ACTIVA",
  PENDIENTE_ASESOR: "PENDIENTE_ASESOR",
  EN_ATENCION_HUMANA: "EN_ATENCION_HUMANA",
  CERRADA: "CERRADA",
});

/**
 * La caja solo se desbloquea cuando la primera salida BOT_IA está confirmada
 * como ENVIADO por webhook. HTTP 200, PENDIENTE o FALLIDO no son suficientes.
 */
export function cajaDesbloqueada({
  estado,
  primeraRespuestaBotTipo = "BOT_IA",
  primeraRespuestaBotEstado,
  actorAutorizado = true,
  controlHumanoId = null,
  actorId = null,
}) {
  if (!actorAutorizado || estado === ESTADOS.CERRADA) return false;
  if (primeraRespuestaBotTipo !== "BOT_IA") return false;
  if (primeraRespuestaBotEstado !== "ENVIADO") return false;
  if (estado === ESTADOS.EN_ATENCION_HUMANA && controlHumanoId && controlHumanoId !== actorId) return false;
  return true;
}

/**
 * El colaborador asignado puede tomar su solicitud pendiente.
 * Un administrador requiere permiso explícito y pertenecer al mismo campus.
 */
export function puedeTomarConversacion({
  estado,
  actorId,
  actorRol,
  colaboradorAsignadoId = null,
  mismoCampus = false,
  permisoIntervencion = false,
}) {
  if (estado !== ESTADOS.PENDIENTE_ASESOR) return false;
  if (actorRol === "COLABORADOR" && colaboradorAsignadoId && actorId === colaboradorAsignadoId) return true;
  if (actorRol === "ADMIN" && mismoCampus && permisoIntervencion) return true;
  return false;
}

export function estadoAlTomar() {
  return ESTADOS.EN_ATENCION_HUMANA;
}

/**
 * Al devolver una intervención administrativa se restaura el estado previo.
 * Si no había responsable, vuelve a PENDIENTE_ASESOR en la bandeja sin asignar.
 * Un colaborador que devuelve el control a la IA deja la conversación ACTIVA.
 */
export function estadoAlDevolver({
  intervencionAdministrativa = false,
  colaboradorAsignadoId = null,
  estadoPrevio = ESTADOS.PENDIENTE_ASESOR,
}) {
  if (intervencionAdministrativa) {
    return colaboradorAsignadoId ? estadoPrevio : ESTADOS.PENDIENTE_ASESOR;
  }
  return ESTADOS.ACTIVA;
}

export function puedeVerConversacion({
  actorRol,
  esPropietario = false,
  mismoCampus = false,
  permisoIntervencion = false,
  sinAsignar = false,
}) {
  if (esPropietario) return true;
  if (actorRol === "ADMIN" && mismoCampus && permisoIntervencion) return true;
  if (sinAsignar) return false;
  return false;
}

export function etiquetaEstado(estado) {
  return {
    [ESTADOS.ACTIVA]: "Activa",
    [ESTADOS.PENDIENTE_ASESOR]: "Pendiente de asesor",
    [ESTADOS.EN_ATENCION_HUMANA]: "En atención humana",
    [ESTADOS.CERRADA]: "Cerrada",
  }[estado] ?? estado;
}
