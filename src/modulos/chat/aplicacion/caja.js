/**
 * HU4-8 / EQ-134 · Estado de la caja de texto visto desde el chat: junta lo que necesita la regla
 * (mensajes, intervenciones, quién consulta) y la evalúa en servidor con `evaluarCaja`.
 */
import { evaluarCaja } from "../../mensajeria/dominio/regla-caja.js";
import { evaluarVentanaAtencion } from "../../whatsapp/interfaz.js";
import { idsCartera } from "./cartera.js";

/**
 * @param {{ repositorioMensajeria: any, repositorioMonitoreo: any, conversacion: Object, mensajes: Array,
 *           idInstitucional: string, rol?: string }} datos
 *   Se asume que la conversación ya pasó la autorización por cartera (cargarConversacionAutorizada).
 */
export async function calcularCaja({ repositorioMensajeria, repositorioMonitoreo, conversacion, mensajes, idInstitucional, rol = "colaborador" }) {
  const intervenciones = conversacion.estado === "EN_ATENCION_HUMANA"
    ? await repositorioMensajeria.listarIntervenciones(conversacion.id)
    : [];
  return evaluarCaja({
    conversacion, mensajes, intervenciones,
    actor: { ids: idsCartera(repositorioMonitoreo, idInstitucional), rol, esDuenoCartera: true },
  });
}

/** Ventana de atención de 24 h según el último mensaje del aspirante. Informativa: no cambia `habilitada`. */
export function ventanaDe(mensajes, ahora) {
  const ultimo = [...mensajes].reverse().find((m) => m.direccion === "ENTRANTE" && m.remitenteTipo === "ASPIRANTE");
  return evaluarVentanaAtencion(ultimo?.fechaEnvio ?? null, ahora);
}
