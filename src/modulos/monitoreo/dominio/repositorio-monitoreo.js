/**
 * Puerto de Dominio: Repositorio de Monitoreo
 * Define el contrato de persistencia y consulta para el módulo de Monitoreo.
 */

/**
 * @typedef {Object} OpcionesFiltros
 * @property {string[]} carreras           Carreras asignadas únicamente al colaborador autenticado.
 * @property {string[]} preparatorias      Catálogo general de preparatorias.
 * @property {string[]} periodos           Catálogo general de períodos de admisión.
 * @property {string[]} estadosSolicitud   Catálogo general de estados de la solicitud.
 * @property {string[]} semaforos          Colores del semáforo de inactividad (Verde, Naranja, Rojo).
 */

/**
 * @typedef {Object} FiltrosConsultaAspirantes
 * @property {string} colaboradorId
 * @property {string} [nombre]
 * @property {string} [semaforo]
 * @property {string} [carrera]
 * @property {string} [preparatoria]
 * @property {string} [periodo]
 * @property {string} [estadoSolicitud]
 * @property {boolean} [mostrarAceptados]
 * @property {number} [limit]
 * @property {number} [offset]
 * @property {string} [ordenarPor]
 * @property {"ASC"|"DESC"} [ordenDireccion]
 */

/**
 * @typedef {Object} MensajeChat
 * @property {string} id
 * @property {string} aspiranteId
 * @property {"ENTRANTE"|"SALIENTE"|"enviado"|"recibido"} direccion
 * @property {string} remitenteTipo
 * @property {string|null} remitenteId
 * @property {string} contenido
 * @property {string} tipoContenido
 * @property {string} estadoEntrega
 * @property {string} fechaEnvio
 */

/**
 * Evento del historial del aspirante (tabla aspirantes.historial_eventos) (HU3-6 / EQ-43).
 * @typedef {Object} EventoHistorial
 * @property {string} id
 * @property {string} aspiranteId
 * @property {"MENSAJE_ENVIADO"|"CONSTANCIA_ENTREGADA"|"CAMBIO_ESTADO"|"RECHAZO_SOLICITUD"|"NOTA_SEGUIMIENTO"|"MENSAJE_AUTOMATICO"|"ALERTA_DESCARTADA"} tipoEvento
 *   MENSAJE_AUTOMATICO: envío del lote de HU1, enviado o no enviado (EQ-87); `metadatos` lleva canal, lote y envío.
 *   ALERTA_DESCARTADA: el colaborador descartó una alerta de HU 5 (EQ-168); `metadatos` lleva alerta, motivo y fechas.
 * @property {string} titulo
 * @property {string|null} [detalle]
 * @property {string|null} [motivoRechazo]
 * @property {"SISTEMA"|"IA"|"COLABORADOR"|"REGISTRO_ESCOLAR"} [autorTipo]
 * @property {string|null} [autorId]
 * @property {string} fechaEvento
 * @property {Object} [metadatos]
 */

/**
 * Rango opcional e inclusivo para consultar el historial.
 * @typedef {Object} RangoHistorial
 * @property {string|null} [desde] - ISO 8601
 * @property {string|null} [hasta] - ISO 8601
 */

/**
 * Interfaz esperada para cualquier implementación del repositorio de Monitoreo.
 *
 * - obtenerHistorialAspirante(aspiranteId, rango?) → Promise<EventoHistorial[]>
 * - registrarActividad(evento) → Promise<EventoHistorial>
 *
 * Cartera (la usa el módulo Colaboradores por medio de `moduloMonitoreo.cartera`, HU 6,
 * y el módulo Conocimiento para el conteo de aspirantes por preparatoria, HU 10 / EQ-148):
 * - idInstitucionalDe(colaboradorId) → string|null
 * - contarAspirantesPorColaborador() → Promise<Record<string, number>>
 * - contarAspirantesPorPreparatoria() → Promise<Record<string, number>>   (HU10-3 / RN-146-04)
 * - previsualizarAsignacion({ campus, carreras }) → Promise<Array<{ aspiranteId, carrera, colaboradorActual }>>
 * - reasignarAspirantes({ colaboradorId, campus, carreras }) → Promise<{ aspirantesIds, transferencias, deshacer() }>
 * - transferirAspiranteManual({ aspiranteId, colaboradorDestino }) → Promise<{ transferencia, deshacer() }|null>
 * - carteraPorCarrera(colaboradorId) → Promise<Array<{ campus, carrera, aspirantes }>>   (HU6-18)
 * - reasignarCartera({ desde, movimientos:[{ campus, carrera, hacia }] }) → Promise<{ aspirantesIds, transferencias, deshacer() }>   (HU6-18)
 */
export const METODOS_REPOSITORIO_MONITOREO = Object.freeze([
  "obtenerFiltrosColaborador",
  "listarAspirantes",
  "obtenerAspirantePorId",
  "buscarPorTelefono",
  "obtenerConversacionAspirante",
  "obtenerHistorialAspirante",
  "registrarActividad",
  "idInstitucionalDe",
  "contarAspirantesPorColaborador",
  "contarAspirantesPorPreparatoria",
  "previsualizarAsignacion",
  "reasignarAspirantes",
  "transferirAspiranteManual",
  "carteraPorCarrera",
  "reasignarCartera",
]);

