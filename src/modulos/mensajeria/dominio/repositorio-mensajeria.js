/**
 * HU4-3 / EQ-129 · Modelo de datos del Centro de Mensajería.
 * Nombres y transiciones según docs/decisiones/EQ-127_HU4-1_definicion_funcional.md §4.1–4.3.
 *
 * Alcance deliberado de esta pieza: SOLO el modelo y su persistencia (crear,
 * leer, agregar mensaje, cambiar estado, registrar intervención). Las reglas
 * de negocio (desbloqueo de caja EQ-134, pausa/reanudación de IA EQ-135,
 * detección de solicitud EQ-136, fuera de horario EQ-138) son de otros
 * tickets y se construyen ENCIMA de este repositorio, no dentro de él.
 *
 * Consulta agregada por HU5-5 (EQ-165): `ultimosEntrantesPorAspirante({ hasta })` devuelve el último
 * mensaje ENTRANTE de cada aspirante (solo los de antes de `hasta`), para detectar inactividad.
 */

export const ESTADOS_CONVERSACION = Object.freeze(["ACTIVA", "PENDIENTE_ASESOR", "EN_ATENCION_HUMANA", "CERRADA"]);
export const ESTADOS_ABIERTOS = Object.freeze(["ACTIVA", "PENDIENTE_ASESOR", "EN_ATENCION_HUMANA"]);
export const ESTADOS_ENTREGA = Object.freeze(["PENDIENTE", "ENVIADO", "ENTREGADO", "LEIDO", "FALLIDO"]);
export const DIRECCIONES_MENSAJE = Object.freeze(["ENTRANTE", "SALIENTE"]);
export const REMITENTES = Object.freeze(["ASPIRANTE", "BOT_IA", "COLABORADOR", "SISTEMA"]);
export const ACCIONES_INTERVENCION = Object.freeze(["TOMAR", "ENVIAR", "DEVOLVER_IA", "TERMINAR_INTERVENCION"]);

/**
 * @typedef {Object} Conversacion
 * @property {string} id
 * @property {string} aspiranteId
 * @property {string} canal                 Hoy siempre "WHATSAPP" (BASE-15).
 * @property {"ACTIVA"|"PENDIENTE_ASESOR"|"EN_ATENCION_HUMANA"|"CERRADA"} estado
 * @property {string|null} colaboradorId     Dueño de la cartera del aspirante; null si no hay cartera asignada.
 * @property {number} noLeidos
 * @property {string} fechaUltimaActividad   ISO 8601.
 * @property {string} creadaEn               ISO 8601.
 */

/**
 * @typedef {Object} Mensaje
 * @property {string} id
 * @property {string} conversacionId
 * @property {"ENTRANTE"|"SALIENTE"} direccion
 * @property {"ASPIRANTE"|"BOT_IA"|"COLABORADOR"|"SISTEMA"} remitenteTipo
 * @property {string|null} remitenteId
 * @property {string} contenido
 * @property {"PENDIENTE"|"ENVIADO"|"ENTREGADO"|"LEIDO"|"FALLIDO"} estadoEntrega
 * @property {string|null} whatsappMessageId  Llave de idempotencia del webhook (EQ-131).
 * @property {string} fechaEnvio              ISO 8601.
 * @property {string|null} [motivoFalla]      Solo si estadoEntrega es FALLIDO (EQ-132).
 * @property {string} [enRespuestaA]          Id del mensaje del aspirante al que responde el bot (EQ-137); evita responder dos veces.
 * @property {string} [origenBot]             ACLARACION_SOLICITUD, CONFIRMACION_SOLICITUD, FAQ o CONTINGENCIA (EQ-137).
 * @property {string} [estadoActualizadoEn]   ISO 8601 del último cambio de estado informado por WhatsApp (EQ-132).
 */

/**
 * @typedef {Object} Intervencion
 * @property {string} id
 * @property {string} conversacionId
 * @property {string} actorId
 * @property {"COLABORADOR"|"ADMINISTRADOR"} actorTipo
 * @property {"TOMAR"|"ENVIAR"|"DEVOLVER_IA"|"TERMINAR_INTERVENCION"} accion
 * @property {string} fecha                  ISO 8601.
 */

/**
 * @typedef {Object} SolicitudHumana  (EQ-136) Una por ciclo de atención: su `id` es el `cicloId` que usa HU5 para no duplicar alertas.
 * @property {string} id
 * @property {string} conversacionId
 * @property {string} aspiranteId
 * @property {string} mensajeId             Mensaje entrante que la originó (único: un mensaje no abre dos ciclos).
 * @property {string|null} expresion        Expresión aprobada que coincidió, o null si la confirmó el aspirante.
 * @property {"EXPRESION"|"CONFIRMACION"} origen
 * @property {string} fecha                 ISO 8601 del mensaje del aspirante.
 * @property {string} registradaEn          ISO 8601 de cuando SIRA la registró.
 */

/**
 * Métodos que debe cumplir cualquier implementación (memoria o Postgres).
 * Sigue el mismo patrón que dominio/repositorio-colaboradores.js.
 */
export const METODOS_REPOSITORIO_MENSAJERIA = Object.freeze([
  "obtenerConversacionAbierta",   // (aspiranteId) → Conversacion|null — reutiliza según §4.3
  "crearConversacion",            // ({ aspiranteId, colaboradorId }) → Conversacion, siempre en ACTIVA
  "obtenerConversacionPorId",     // (id) → Conversacion|null
  "listarPorColaborador",         // (colaboradorId) → Conversacion[] — solo su cartera
  "agregarMensaje",               // (conversacionId, datosMensaje) → Mensaje
  "listarMensajes",               // (conversacionId) → Mensaje[], del más antiguo al más reciente
  "obtenerMensajePorWhatsappId",  // (whatsappMessageId) → Mensaje|null (EQ-132)
  "actualizarEstadoEntrega",      // (whatsappMessageId, estadoEntrega, { motivoFalla?, fecha? }?) → Mensaje|null
  "cambiarEstado",                // (conversacionId, nuevoEstado) → Conversacion
  "asignarColaborador",           // (conversacionId, colaboradorId) → Conversacion
  "marcarLeida",                  // (conversacionId) → Conversacion — noLeidos = 0
  "registrarIntervencion",        // (datosIntervencion) → Intervencion
  "registrarSolicitudHumana",     // ({ conversacionId, aspiranteId, mensajeId, expresion, origen, fecha }) → SolicitudHumana; idempotente por mensajeId (EQ-136)
  "obtenerSolicitudHumanaPorMensaje", // (mensajeId) → SolicitudHumana|null (EQ-136)
  "listarSolicitudesHumanas",     // (conversacionId) → SolicitudHumana[], de la más antigua a la más reciente (EQ-136)
  "listarIntervenciones",         // (conversacionId) → Intervencion[], de la más antigua a la más reciente (EQ-134)
]);
