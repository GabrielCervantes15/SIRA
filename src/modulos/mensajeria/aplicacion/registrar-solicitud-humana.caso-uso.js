/**
 * HU4-10 / EQ-136 · Registra la solicitud de contacto humano de un aspirante y avisa a HU5.
 *
 * Consume `mensajeria.respuesta_recibida` (lo publica EQ-131 por cada mensaje entrante). Reglas (EQ-127 §4.8, §5, CA-04, CA-12, CA-22):
 *   - Expresión aprobada sin negación y conversación ACTIVA → pasa a PENDIENTE_ASESOR, guarda UNA solicitud (su id es el
 *     `cicloId`) y publica `mensajeria.solicitud_humana_registrada` para que HU5 cree la alerta.
 *   - Solicitud repetida mientras sigue PENDIENTE_ASESOR, o con un colaborador ya atendiendo (EN_ATENCION_HUMANA): no se
 *     duplica la solicitud ni el evento. Una solicitud nueva después de «Devolver a la IA» (ACTIVA) abre un ciclo nuevo.
 *   - Frase ambigua: no cambia nada; se publica `mensajeria.solicitud_humana_ambigua` para que el bot (EQ-137) pida
 *     confirmación. Cuando el aspirante confirme, quien la reciba llama a `registrar({ origen: "CONFIRMACION" })`.
 *   - Sin colaborador asignado (CA-22): igual queda PENDIENTE_ASESOR, con colaboradorId null en el evento; no se asigna a nadie.
 *   - Es idempotente por mensaje: un webhook reenviado no abre otro ciclo (la solicitud se busca por `mensajeId`).
 *   - No envía ningún texto al aspirante: la confirmación y la FAQ son del bot (EQ-137) y la hora de apertura de EQ-138.
 */
import { detectarSolicitudHumana, RESULTADOS_DETECCION } from "../dominio/detector-solicitud-humana.js";

export const EVENTO_RESPUESTA_RECIBIDA = "mensajeria.respuesta_recibida";
export const EVENTO_SOLICITUD_HUMANA_REGISTRADA = "mensajeria.solicitud_humana_registrada";
export const EVENTO_SOLICITUD_HUMANA_AMBIGUA = "mensajeria.solicitud_humana_ambigua";
const MAXIMO_AMBIGUAS_RECORDADAS = 1000;

export class RegistrarSolicitudHumanaCasoUso {
  /**
   * @param {Object} d
   * @param {Object} d.repositorioMensajeria
   * @param {Object} [d.repositorioMonitoreo] Para publicar la cartera vigente del aspirante.
   */
  constructor({ repositorioMensajeria, repositorioMonitoreo, bus, reloj }) {
    if (!repositorioMensajeria) throw new Error("Se requiere repositorioMensajeria.");
    this.mensajeria = repositorioMensajeria;
    this.monitoreo = repositorioMonitoreo;
    this.bus = bus;
    this.reloj = reloj || (() => new Date());
    this.turnos = new Map();
    this.ambiguasAvisadas = new Set();
  }

  async _enTurno(clave, operacion) {
    const anterior = this.turnos.get(clave) ?? Promise.resolve();
    const actual = anterior.catch(() => {}).then(operacion);
    const cola = actual.catch(() => {});
    this.turnos.set(clave, cola);
    try { return await actual; } finally { if (this.turnos.get(clave) === cola) this.turnos.delete(clave); }
  }

  async _publicar(tipo, datos, eventId) {
    if (!this.bus) return;
    await this.bus.publicar(tipo, { eventId, tipo, version: 1, publicadoEn: this.reloj().toISOString(), datos }).catch(() => {});
  }

  /**
   * Analiza un mensaje entrante ya guardado.
   * @param {{ conversacionId: string, mensajeId: string }} evento
   * @returns {Promise<{ resultado: string, registrada: boolean, motivo?: string, solicitudId?: string }>}
   */
  async procesarRespuesta({ conversacionId, mensajeId }) {
    const mensaje = (await this.mensajeria.listarMensajes(conversacionId)).find((m) => m.id === mensajeId);
    if (!mensaje || mensaje.direccion !== "ENTRANTE" || mensaje.remitenteTipo !== "ASPIRANTE") {
      return { resultado: RESULTADOS_DETECCION.NINGUNA, registrada: false, motivo: "NO_ES_MENSAJE_DEL_ASPIRANTE" };
    }
    const { resultado, expresion } = detectarSolicitudHumana(mensaje.contenido);

    if (resultado === RESULTADOS_DETECCION.SOLICITUD) {
      return { resultado, ...(await this.registrar({ conversacionId, mensajeId, expresion, origen: "EXPRESION" })) };
    }
    if (resultado === RESULTADOS_DETECCION.AMBIGUA) {
      const conversacion = await this.mensajeria.obtenerConversacionPorId(conversacionId);
      // Solo tiene sentido pedir confirmación si todavía no hay solicitud ni atención humana.
      if (conversacion?.estado === "ACTIVA" && !this.ambiguasAvisadas.has(mensajeId)) {
        this.ambiguasAvisadas.add(mensajeId);
        if (this.ambiguasAvisadas.size > MAXIMO_AMBIGUAS_RECORDADAS) this.ambiguasAvisadas.delete(this.ambiguasAvisadas.values().next().value);
        await this._publicar(EVENTO_SOLICITUD_HUMANA_AMBIGUA, {
          conversacionId, aspiranteId: conversacion.aspiranteId, mensajeId, ocurrioEn: mensaje.fechaEnvio,
        }, `solicitud_humana_ambigua:${mensajeId}`);
      }
      return { resultado, registrada: false, motivo: "REQUIERE_CONFIRMACION" };
    }
    return { resultado, registrada: false };
  }

  /**
   * Registra la solicitud (si corresponde). También la usa el bot cuando el aspirante confirma una frase ambigua.
   * @param {{ conversacionId: string, mensajeId: string, expresion?: string|null, origen?: "EXPRESION"|"CONFIRMACION" }} p
   * @returns {Promise<{ registrada: boolean, motivo?: string, solicitudId?: string }>}
   */
  async registrar({ conversacionId, mensajeId, expresion = null, origen = "EXPRESION" }) {
    return this._enTurno(conversacionId, async () => {
      const existente = await this.mensajeria.obtenerSolicitudHumanaPorMensaje(mensajeId);
      if (existente) return { registrada: false, motivo: "YA_REGISTRADA", solicitudId: existente.id };

      const conversacion = await this.mensajeria.obtenerConversacionPorId(conversacionId);
      if (!conversacion) return { registrada: false, motivo: "CONVERSACION_INEXISTENTE" };
      // Matriz EQ-127 §5: solo desde ACTIVA se abre un ciclo; pendiente o atendida no se duplican.
      if (conversacion.estado !== "ACTIVA") return { registrada: false, motivo: `ESTADO_${conversacion.estado}` };

      const mensaje = (await this.mensajeria.listarMensajes(conversacionId)).find((m) => m.id === mensajeId);
      const aspirante = this.monitoreo ? await this.monitoreo.obtenerAspirantePorId(conversacion.aspiranteId) : null;

      await this.mensajeria.cambiarEstado(conversacionId, "PENDIENTE_ASESOR");
      const solicitud = await this.mensajeria.registrarSolicitudHumana({
        conversacionId, aspiranteId: conversacion.aspiranteId, mensajeId, expresion, origen, fecha: mensaje?.fechaEnvio,
      });
      await this._publicar(EVENTO_SOLICITUD_HUMANA_REGISTRADA, {
        conversacionId, aspiranteId: conversacion.aspiranteId,
        colaboradorId: aspirante?.colaboradorId ?? conversacion.colaboradorId ?? null,
        cicloId: solicitud.id, mensajeId, expresion, origen, ocurrioEn: solicitud.fecha, registradaEn: solicitud.registradaEn,
      }, `solicitud_humana:${solicitud.id}`);
      return { registrada: true, solicitudId: solicitud.id };
    });
  }

  /** Suscribe al evento que publica EQ-131 por cada mensaje entrante. */
  suscribir(bus) {
    bus.suscribir(EVENTO_RESPUESTA_RECIBIDA, (evento) => this.procesarRespuesta(evento.datos ?? evento));
  }
}
