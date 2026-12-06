/**
 * HU4-5 / EQ-131 · Convierte el payload ya verificado de WhatsApp Cloud API
 * (publicado como `whatsapp.webhook.recibido` por EQ-115) en Mensaje y
 * Conversacion del modelo de HU4-3, y publica `mensajeria.respuesta_recibida`
 * (catálogo de BASE-14) para quien siga en la cadena (HU4-10, HU5).
 *
 * Fuera de este ticket (no se toca aquí):
 *   - `statuses[]` (estados de entrega de SALIENTES) → EQ-132.
 *   - Texto libre / ventana de 24 h de SALIDA → EQ-132.
 *   - Detección de "quiero hablar con una persona" → EQ-136 (consume el
 *     evento que este caso de uso publica).
 */
import { randomUUID } from "node:crypto";

export const EVENTO_WEBHOOK_RECIBIDO = "whatsapp.webhook.recibido";
export const EVENTO_RESPUESTA_RECIBIDA = "mensajeria.respuesta_recibida";

export class ProcesarWebhookEntranteCasoUso {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.repositorioMensajeria  Ver dominio/repositorio-mensajeria.js.
   * @param {Object} dependencias.repositorioMonitoreo   Necesita buscarPorTelefono (EQ-131/HU4-5).
   * @param {Object} [dependencias.bus]
   * @param {() => Date} [dependencias.reloj]
   */
  constructor({ repositorioMensajeria, repositorioMonitoreo, bus, reloj }) {
    if (!repositorioMensajeria) throw new Error("Se requiere repositorioMensajeria.");
    if (!repositorioMonitoreo) throw new Error("Se requiere repositorioMonitoreo.");
    this.mensajeria = repositorioMensajeria;
    this.monitoreo = repositorioMonitoreo;
    this.bus = bus;
    this.reloj = reloj || (() => new Date());
    /** Mensajes de un teléfono que no corresponde a ningún aspirante (CA de HU4-5: "se ignora y se registra"). */
    this.mensajesSinAspirante = [];
  }

  /** Extrae los mensajes de texto entrantes del payload completo de Meta (puede traer varias entries/changes). */
  _extraerMensajesTexto(payload) {
    const mensajes = [];
    for (const entry of payload?.entry || []) {
      for (const change of entry.changes || []) {
        for (const m of change.value?.messages || []) mensajes.push(m);
        // change.value?.statuses: fuera de alcance aquí (EQ-132).
      }
    }
    return mensajes;
  }

  /**
   * Procesa un payload ya verificado (firma/estructura) por el servicio de EQ-115.
   * Es seguro llamarla más de una vez con el mismo payload: cada mensaje se
   * deduplica por whatsappMessageId dentro de agregarMensaje (EQ-129).
   * @returns {Promise<{ procesados: number, ignorados: number }>}
   */
  async procesarPayload(payload) {
    let procesados = 0;
    let ignorados = 0;

    for (const mensaje of this._extraerMensajesTexto(payload)) {
      const wamid = mensaje.id;
      const contenido = mensaje.type === "text" ? mensaje.text?.body ?? "" : `[mensaje de tipo ${mensaje.type}, no soportado aún]`;
      const fechaEnvio = mensaje.timestamp
        ? new Date(Number(mensaje.timestamp) * 1000).toISOString()
        : this.reloj().toISOString();

      const aspirante = await this.monitoreo.buscarPorTelefono(mensaje.from);
      if (!aspirante) {
        this.mensajesSinAspirante.push({ telefono: mensaje.from, whatsappMessageId: wamid, contenido, fechaEnvio });
        console.warn(`[mensajeria] mensaje de WhatsApp de un teléfono sin aspirante conocido: ${mensaje.from} (${wamid})`);
        ignorados += 1;
        continue;
      }

      let conversacion = await this.mensajeria.obtenerConversacionAbierta(aspirante.id);
      if (!conversacion) {
        conversacion = await this.mensajeria.crearConversacion({
          aspiranteId: aspirante.id, colaboradorId: aspirante.colaboradorId ?? null,
        });
      }

      const guardado = await this.mensajeria.agregarMensaje(conversacion.id, {
        direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", remitenteId: aspirante.id,
        contenido, whatsappMessageId: wamid, estadoEntrega: "ENTREGADO", fechaEnvio,
      });
      procesados += 1;

      if (this.bus) {
        await this.bus.publicar(EVENTO_RESPUESTA_RECIBIDA, {
          eventId: randomUUID(), conversacionId: conversacion.id, aspiranteId: aspirante.id,
          mensajeId: guardado.id, whatsappMessageId: wamid, fecha: fechaEnvio,
        }).catch(() => {});
      }
    }

    return { procesados, ignorados };
  }

  /** Suscribe este caso de uso al evento crudo que publica EQ-115. */
  suscribir(bus) {
    bus.suscribir(EVENTO_WEBHOOK_RECIBIDO, (evento) => this.procesarPayload(evento.datos ?? evento));
  }
}
