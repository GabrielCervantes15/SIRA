/**
 * Módulo de negocio Chat (arquitectura: «conecta la conversación de WhatsApp del colaborador con el CRM»).
 * HU4-7 / EQ-133: endpoints REST de lista por cartera, historial incremental y marcar leída.
 * Lee Mensajería (conversaciones y mensajes) y Monitoreo (aspirante y cartera) solo por sus repositorios.
 */
import { ListarConversacionesCasoUso } from "./aplicacion/listar-conversaciones.caso-uso.js";
import { ObtenerMensajesCasoUso } from "./aplicacion/obtener-mensajes.caso-uso.js";
import { MarcarLeidaCasoUso, EVENTO_CONVERSACION_LEIDA } from "./aplicacion/marcar-leida.caso-uso.js";
import { ObtenerCajaCasoUso } from "./aplicacion/obtener-caja.caso-uso.js";
import { crearEnrutadorChat } from "./rutas.js";

export { ListarConversacionesCasoUso } from "./aplicacion/listar-conversaciones.caso-uso.js";
export { ObtenerMensajesCasoUso } from "./aplicacion/obtener-mensajes.caso-uso.js";
export { MarcarLeidaCasoUso, EVENTO_CONVERSACION_LEIDA } from "./aplicacion/marcar-leida.caso-uso.js";
export { ErrorChat } from "./aplicacion/cartera.js";
export { ObtenerCajaCasoUso } from "./aplicacion/obtener-caja.caso-uso.js";
export { calcularCaja } from "./aplicacion/caja.js";
export { crearEnrutadorChat } from "./rutas.js";

/** @param {{ repositorioMensajeria: any, repositorioMonitoreo: any, bus?: any, reloj?: () => Date }} opciones */
export function crearModuloChat({ repositorioMensajeria, repositorioMonitoreo, bus, reloj }) {
  const dependencias = { repositorioMensajeria, repositorioMonitoreo };
  const listarConversaciones = new ListarConversacionesCasoUso(dependencias);
  const obtenerMensajes = new ObtenerMensajesCasoUso(dependencias);
  const marcarLeida = new MarcarLeidaCasoUso({ ...dependencias, bus, reloj });
  const obtenerCaja = new ObtenerCajaCasoUso({ ...dependencias, reloj });
  return {
    listarConversaciones, obtenerMensajes, marcarLeida, obtenerCaja,
    enrutador: crearEnrutadorChat({ listarConversaciones, obtenerMensajes, marcarLeida, obtenerCaja }),
  };
}
