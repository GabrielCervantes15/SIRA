/**
 * Módulo de negocio Chat (arquitectura: «conecta la conversación de WhatsApp del colaborador con el CRM»).
 * HU4-7 / EQ-133: endpoints REST de lista por cartera, historial incremental y marcar leída.
 * Lee Mensajería (conversaciones y mensajes) y Monitoreo (aspirante y cartera) solo por sus repositorios.
 */
import { ListarConversacionesCasoUso } from "./aplicacion/listar-conversaciones.caso-uso.js";
import { ObtenerMensajesCasoUso } from "./aplicacion/obtener-mensajes.caso-uso.js";
import { MarcarLeidaCasoUso, EVENTO_CONVERSACION_LEIDA } from "./aplicacion/marcar-leida.caso-uso.js";
import { ErrorChat } from "./aplicacion/cartera.js";
import { ObtenerCajaCasoUso } from "./aplicacion/obtener-caja.caso-uso.js";
import { IntervencionAsesorCasoUso } from "./aplicacion/intervencion-asesor.caso-uso.js";
import { ResponderComoBotCasoUso } from "./aplicacion/bot-responder.caso-uso.js";
import { CanalEventosChat } from "./canal-eventos.js";
import { crearEnrutadorChat } from "./rutas.js";

export { ListarConversacionesCasoUso } from "./aplicacion/listar-conversaciones.caso-uso.js";
export { ObtenerMensajesCasoUso } from "./aplicacion/obtener-mensajes.caso-uso.js";
export { MarcarLeidaCasoUso, EVENTO_CONVERSACION_LEIDA } from "./aplicacion/marcar-leida.caso-uso.js";
export { ErrorChat } from "./aplicacion/cartera.js";
export { ObtenerCajaCasoUso } from "./aplicacion/obtener-caja.caso-uso.js";
export { calcularCaja } from "./aplicacion/caja.js";
export {
  IntervencionAsesorCasoUso, EVENTO_MENSAJE_ENVIADO, EVENTO_CONVERSACION_TOMADA, EVENTO_CONVERSACION_DEVUELTA_IA, telefonoParaEnvio,
} from "./aplicacion/intervencion-asesor.caso-uso.js";
export { ResponderComoBotCasoUso, EVENTO_CONTINGENCIA_BOT } from "./aplicacion/bot-responder.caso-uso.js";
export { TEXTOS_BOT, ORIGENES_BOT, clasificarRespuestaAclaracion, esMensajeDeCortesia } from "./aplicacion/textos-bot.js";
export { CanalEventosChat, CLAVES_TIEMPO_REAL } from "./canal-eventos.js";
export { crearEnrutadorChat } from "./rutas.js";

/**
 * @param {{ repositorioMensajeria: any, repositorioMonitoreo: any, bus?: any, reloj?: () => Date,
 *           proveedorWhatsApp?: any, procesarEstadosEntrega?: any, consultaFaq?: any, registrarSolicitudHumana?: any,
 *           textoConfirmacionSolicitud?: Function }} opciones
 *   `proveedorWhatsApp` habilita el envío del asesor (EQ-135); sin él (o si no sabe enviar texto, como un proveedor de pruebas solo de plantillas), enviar responde 501.
 */
export function crearModuloChat({ repositorioMensajeria, repositorioMonitoreo, bus, reloj, proveedorWhatsApp, procesarEstadosEntrega, opcionesCanal = {}, consultaFaq, registrarSolicitudHumana, textoConfirmacionSolicitud, esperarBot }) {
  const dependencias = { repositorioMensajeria, repositorioMonitoreo };
  const listarConversaciones = new ListarConversacionesCasoUso(dependencias);
  const obtenerMensajes = new ObtenerMensajesCasoUso(dependencias);
  const marcarLeida = new MarcarLeidaCasoUso({ ...dependencias, bus, reloj });
  const obtenerCaja = new ObtenerCajaCasoUso({ ...dependencias, reloj });
  const intervencion = typeof proveedorWhatsApp?.enviarTexto === "function"
    ? new IntervencionAsesorCasoUso({ ...dependencias, proveedorWhatsApp, procesarEstadosEntrega, bus, reloj })
    : { async enviar() { throw new ErrorChat(501, "NO_IMPLEMENTADO", "El envío por WhatsApp no está configurado."); }, tomar() { return this.enviar(); }, devolverIA() { return this.enviar(); } };
  // EQ-139: tiempo real (SSE). Sin bus no hay de dónde recibir eventos, así que el canal responde 501.
  const canal = bus ? new CanalEventosChat({ ...dependencias, ...opcionesCanal }) : null;
  canal?.suscribir(bus);
  // EQ-137: el bot responde con el conocimiento de HU10. Sin proveedor con texto libre, sin consulta de FAQ (EQ-154) o sin bus
  // no hay bot (el chat sigue funcionando para los asesores).
  const bot = bus && consultaFaq && registrarSolicitudHumana && typeof proveedorWhatsApp?.enviarTexto === "function"
    ? new ResponderComoBotCasoUso({
      ...dependencias, proveedorWhatsApp, consultaFaq, registrarSolicitudHumana, procesarEstadosEntrega, bus, reloj,
      textoConfirmacionSolicitud, esperar: esperarBot,
    })
    : null;
  bot?.suscribir(bus);
  return {
    listarConversaciones, obtenerMensajes, marcarLeida, obtenerCaja, intervencion, canal, bot,
    enrutador: crearEnrutadorChat({ listarConversaciones, obtenerMensajes, marcarLeida, obtenerCaja, intervencion, canal }),
  };
}
