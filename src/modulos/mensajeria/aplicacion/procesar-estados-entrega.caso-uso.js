/**
 * HU4-6 / EQ-132 · Aplica los estados de entrega de WhatsApp (sent / delivered / read / failed)
 * a los mensajes salientes y publica `mensajeria.estado_entrega_actualizado` para quien lo
 * necesite (el canal SSE de HU4-13 y, más adelante, la regla de desbloqueo de HU4-8).
 *
 * Consume el mismo evento crudo que EQ-131 (`whatsapp.webhook.recibido`); cada caso de uso toma
 * de ahí solo lo suyo: EQ-131 los `messages[]` entrantes y este los `statuses[]`.
 *
 * Reglas (HU4-C06):
 *   - El estado solo avanza (PENDIENTE → ENVIADO → ENTREGADO → LEIDO). Se aceptan saltos porque Meta
 *     puede mandar `read` sin que llegue antes `sent`, y un estado viejo que llega tarde se ignora.
 *   - Una notificación repetida es inocua: no cambia nada y no vuelve a publicar el evento.
 *   - FALLIDO guarda su motivo; es definitivo.
 *   - Un estado de un mensaje que aún no existe aquí (llegó antes de que se guardara el envío, o es de un
 *     mensaje del lote de HU1, que vive en Monitoreo) se guarda como pendiente y se aplica con
 *     `aplicarPendientes(wamid)` cuando el mensaje se registra.
 *   - Nunca toca la última actividad ni el contador de no leídos: un estado no es un mensaje.
 */
import { randomUUID } from "node:crypto";
import { extraerEstadosEntrega } from "../../whatsapp/estados-entrega.js";
import { transicionEstadoEntregaValida } from "../../whatsapp/interfaz.js";
import { evaluarPrimeraRespuesta } from "../dominio/regla-caja.js";

export const EVENTO_WEBHOOK_RECIBIDO = "whatsapp.webhook.recibido";
export const EVENTO_ESTADO_ENTREGA_ACTUALIZADO = "mensajeria.estado_entrega_actualizado";
export const MAXIMO_ESTADOS_PENDIENTES = 500;

export class ProcesarEstadosEntregaCasoUso {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.repositorioMensajeria  Ver dominio/repositorio-mensajeria.js.
   * @param {Object} [dependencias.bus]
   * @param {() => Date} [dependencias.reloj]
   * @param {(wamid: string, estado: string, datos: { fecha: string, motivoFalla: string|null }) => any} [dependencias.registrarEnProveedor]
   *   Mantiene al día el «último estado conocido» del proveedor de WhatsApp (obtenerEstadoEntrega).
   */
  constructor({ repositorioMensajeria, bus, reloj, registrarEnProveedor = null }) {
    if (!repositorioMensajeria) throw new Error("Se requiere repositorioMensajeria.");
    this.mensajeria = repositorioMensajeria;
    this.bus = bus;
    this.reloj = reloj || (() => new Date());
    this.registrarEnProveedor = registrarEnProveedor;
    /** @type {Map<string, { estadoEntrega: string, fechaActualizacion: string, motivoFalla: string|null }>} */
    this.pendientes = new Map();
  }

  /** Conecta el último estado conocido del proveedor (Cloud API); el simulador no lo necesita. */
  conectarProveedor(proveedor) {
    this.registrarEnProveedor = typeof proveedor?.registrarEstadoEntrega === "function"
      ? (wamid, estado, datos) => proveedor.registrarEstadoEntrega(wamid, estado, datos)
      : null;
  }

  /**
   * Procesa un payload ya verificado (firma y estructura) por el servicio de EQ-115.
   * @returns {Promise<{ aplicados: number, sinCambio: number, pendientes: number }>}
   */
  async procesarPayload(payload) {
    const resultado = { aplicados: 0, sinCambio: 0, pendientes: 0 };
    for (const estado of extraerEstadosEntrega(payload)) {
      const datos = {
        estadoEntrega: estado.estadoEntrega,
        fechaActualizacion: estado.fechaActualizacion || this.reloj().toISOString(),
        motivoFalla: estado.motivoFalla,
      };
      const salida = await this._aplicar(estado.whatsappMessageId, datos);
      resultado[salida] += 1;
    }
    return resultado;
  }

  /**
   * Aplica el estado que llegó antes de que existiera el mensaje. Se llama justo después de guardar
   * un saliente con su whatsappMessageId (HU4-9). Devuelve el mensaje actualizado o null.
   */
  async aplicarPendientes(whatsappMessageId) {
    const pendiente = this.pendientes.get(whatsappMessageId);
    if (!pendiente) return null;
    if (!(await this.mensajeria.obtenerMensajePorWhatsappId(whatsappMessageId))) return null;
    this.pendientes.delete(whatsappMessageId);
    await this._aplicar(whatsappMessageId, pendiente);
    return this.mensajeria.obtenerMensajePorWhatsappId(whatsappMessageId);
  }

  /** @returns {Promise<"aplicados"|"sinCambio"|"pendientes">} */
  async _aplicar(whatsappMessageId, datos) {
    try {
      await this.registrarEnProveedor?.(whatsappMessageId, datos.estadoEntrega, {
        fecha: datos.fechaActualizacion, motivoFalla: datos.motivoFalla,
      });
    } catch (error) {
      console.warn(`[mensajeria] no se pudo actualizar el último estado conocido del proveedor: ${error?.message}`);
    }

    const mensaje = await this.mensajeria.obtenerMensajePorWhatsappId(whatsappMessageId);
    if (!mensaje) {
      this._guardarPendiente(whatsappMessageId, datos);
      return "pendientes";
    }
    // Los estados de Meta describen mensajes que SIRA envió; un entrante no tiene estado que avanzar.
    if (mensaje.direccion !== "SALIENTE") return "sinCambio";
    if (!transicionEstadoEntregaValida(mensaje.estadoEntrega, datos.estadoEntrega)) return "sinCambio";

    const actualizado = await this.mensajeria.actualizarEstadoEntrega(whatsappMessageId, datos.estadoEntrega, {
      motivoFalla: datos.motivoFalla, fecha: datos.fechaActualizacion,
    });
    if (!actualizado) return "sinCambio";

    if (this.bus) {
      const conversacion = await this.mensajeria.obtenerConversacionPorId(mensaje.conversacionId);
      // EQ-134: ¿este cambio fue el que confirmó la primera respuesta de la IA? (la caja se desbloquea)
      const mensajesAhora = await this.mensajeria.listarMensajes(mensaje.conversacionId);
      const despues = evaluarPrimeraRespuesta(mensajesAhora).confirmada;
      const antes = evaluarPrimeraRespuesta(
        mensajesAhora.map((m) => (m.id === mensaje.id ? { ...m, estadoEntrega: mensaje.estadoEntrega } : m)),
      ).confirmada;
      await this.bus.publicar(EVENTO_ESTADO_ENTREGA_ACTUALIZADO, {
        // Determinista: la misma transición del mismo mensaje siempre es el mismo evento.
        eventId: `${whatsappMessageId}:${datos.estadoEntrega}`,
        tipo: EVENTO_ESTADO_ENTREGA_ACTUALIZADO,
        version: 1,
        publicadoEn: this.reloj().toISOString(),
        datos: {
          conversacionId: mensaje.conversacionId,
          aspiranteId: conversacion?.aspiranteId ?? null,
          colaboradorId: conversacion?.colaboradorId ?? null,
          mensajeId: mensaje.id,
          whatsappMessageId,
          estadoAnterior: mensaje.estadoEntrega,
          estadoNuevo: datos.estadoEntrega,
          motivoFalla: datos.motivoFalla,
          fecha: datos.fechaActualizacion,
          // true solo en el cambio que confirmó la primera respuesta de la IA (EQ-134): el SSE puede
          // avisar «caja habilitada» sin recalcular. Para el estado actual, usar evaluarCaja.
          cajaDesbloqueada: despues && !antes,
        },
      }).catch(() => {});
    }
    return "aplicados";
  }

  _guardarPendiente(whatsappMessageId, datos) {
    const previo = this.pendientes.get(whatsappMessageId);
    // Entre varios estados sin mensaje se conserva el más avanzado.
    if (previo && !transicionEstadoEntregaValida(previo.estadoEntrega, datos.estadoEntrega)) return;
    this.pendientes.delete(whatsappMessageId);
    this.pendientes.set(whatsappMessageId, datos);
    if (this.pendientes.size > MAXIMO_ESTADOS_PENDIENTES) {
      this.pendientes.delete(this.pendientes.keys().next().value);
    }
  }

  /** Suscribe este caso de uso al evento crudo que publica EQ-115. */
  suscribir(bus) {
    bus.suscribir(EVENTO_WEBHOOK_RECIBIDO, (evento) => this.procesarPayload(evento.datos ?? evento));
  }
}
