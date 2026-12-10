/**
 * HU4-11 / EQ-137 · El bot responde al aspirante con el conocimiento de HU10, aplica la contingencia y escala.
 *
 * Reacciona a `mensajeria.respuesta_recibida` (cada mensaje entrante que guarda EQ-131). Reglas (EQ-127 §4.8–§4.11, CA-05/06/09/11,
 * EQ-154, EQ-161 §3.2):
 *   - Solo responde con la conversación en ACTIVA o PENDIENTE_ASESOR. Con un colaborador atendiendo (EN_ATENCION_HUMANA) calla (CA-09).
 *   - Responde con FAQ únicamente si `consultaBot.consultar` (EQ-154) devuelve una coincidencia utilizable. Nunca inventa una respuesta.
 *   - Sin respuesta confiable aplica la CONTINGENCIA: avisa honestamente al aspirante y publica
 *     `mensajeria.contingencia_bot_registrada` (una vez por mensaje entrante) para que HU5 cree la alerta. Es el escalamiento.
 *   - Solicitud de persona (la detecta/registra EQ-136): envía UN solo mensaje con la confirmación y, si el mismo mensaje trae una
 *     pregunta, la respuesta FAQ o la contingencia (§4.10). Pregunta y solicitud se separan quitando la expresión aprobada.
 *   - Frase ambigua: pide confirmación («¿Quieres que un colaborador continúe…?»); si el aspirante responde que sí, se registra
 *     la solicitud con origen CONFIRMACION. Cualquier otra respuesta sigue el flujo normal.
 *   - Saludos, gracias y despedidas no son preguntas: no se responden ni generan contingencia. Imágenes, audios, etc. tampoco se interpretan.
 *   - Idempotente: cada respuesta guarda `enRespuestaA` y un mensaje ya respondido no se vuelve a responder (webhook reenviado).
 *   - Las operaciones de una misma conversación se serializan.
 *   - Los mensajes salen como BOT_IA por el proveedor de WhatsApp (texto libre; la ventana de 24 h acaba de abrirse con el mensaje del aspirante).
 *
 * Fuera de horario (textos B y C, siguiente apertura de HU9) es EQ-138: se conecta con `textoConfirmacionSolicitud`.
 */
import { randomUUID } from "node:crypto";
import { RESULTADOS_DETECCION, quitarSolicitudHumana } from "../../mensajeria/dominio/detector-solicitud-humana.js";
import { ErrorWhatsApp } from "../../whatsapp/interfaz.js";
import { telefonoParaEnvio } from "./intervencion-asesor.caso-uso.js";
import { mensajePublico } from "./obtener-mensajes.caso-uso.js";
import {
  TEXTOS_BOT, ORIGENES_BOT, clasificarRespuestaAclaracion, esMensajeDeCortesia, esMensajeNoSoportado,
} from "./textos-bot.js";

export const EVENTO_RESPUESTA_RECIBIDA = "mensajeria.respuesta_recibida";
export const EVENTO_CONTINGENCIA_BOT = "mensajeria.contingencia_bot_registrada";
export const EVENTO_MENSAJE_ENVIADO = "chat.mensaje.enviado";
const ESTADOS_CON_BOT = new Set(["ACTIVA", "PENDIENTE_ASESOR"]);
const MAXIMO_PREGUNTA_FAQ = 500;
const MAXIMO_CONTEXTO_FAQ = 150;
const ESPERAS_REINTENTO_MS = [300, 1000];

const esperarReal = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

export class ResponderComoBotCasoUso {
  /**
   * @param {Object} d
   * @param {Object} d.repositorioMensajeria
   * @param {Object} d.repositorioMonitoreo
   * @param {{ enviarTexto: Function }} d.proveedorWhatsApp
   * @param {{ consultar: (e: { pregunta: string, programaOProceso?: string|null }) => Promise<Object> }} d.consultaFaq  `moduloConocimiento.consultaBot` (EQ-154)
   * @param {{ procesarRespuesta: Function, registrar: Function }} d.registrarSolicitudHumana  Caso de uso de EQ-136
   * @param {{ aplicarPendientes?: Function }} [d.procesarEstadosEntrega]
   * @param {(mensajeEntrante: Object) => string|Promise<string>} [d.textoConfirmacionSolicitud]  Punto de enganche de EQ-138 (textos B y C).
   * @param {(ms: number) => Promise<void>} [d.esperar]
   */
  constructor({ repositorioMensajeria, repositorioMonitoreo, proveedorWhatsApp, consultaFaq, registrarSolicitudHumana, procesarEstadosEntrega, bus, reloj, textoConfirmacionSolicitud, esperar }) {
    if (!repositorioMensajeria) throw new Error("Se requiere repositorioMensajeria.");
    if (!repositorioMonitoreo) throw new Error("Se requiere repositorioMonitoreo.");
    if (typeof proveedorWhatsApp?.enviarTexto !== "function") throw new Error("Se requiere un proveedorWhatsApp con enviarTexto.");
    if (typeof consultaFaq?.consultar !== "function") throw new Error("Se requiere consultaFaq.consultar (EQ-154).");
    if (!registrarSolicitudHumana) throw new Error("Se requiere registrarSolicitudHumana (EQ-136).");
    this.mensajeria = repositorioMensajeria;
    this.monitoreo = repositorioMonitoreo;
    this.whatsapp = proveedorWhatsApp;
    this.faq = consultaFaq;
    this.solicitudes = registrarSolicitudHumana;
    this.estados = procesarEstadosEntrega;
    this.bus = bus;
    this.reloj = reloj || (() => new Date());
    this.textoConfirmacion = textoConfirmacionSolicitud || (() => TEXTOS_BOT.CONFIRMACION_DENTRO_DE_HORARIO);
    this.esperar = esperar || esperarReal;
    this.turnos = new Map();
  }

  suscribir(bus) {
    return bus.suscribir(EVENTO_RESPUESTA_RECIBIDA, (evento) => this.responder(evento.datos ?? evento));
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
   * @param {{ conversacionId: string, mensajeId: string }} evento
   * @returns {Promise<{ accion: string, motivo?: string }>} Qué hizo el bot (útil para pruebas y bitácora).
   */
  async responder({ conversacionId, mensajeId }) {
    if (!conversacionId || !mensajeId) return { accion: "OMITIDO", motivo: "EVENTO_INCOMPLETO" };
    return this._enTurno(conversacionId, () => this._responder(conversacionId, mensajeId));
  }

  async _responder(conversacionId, mensajeId) {
    const conversacion = await this.mensajeria.obtenerConversacionPorId(conversacionId);
    if (!conversacion) return { accion: "OMITIDO", motivo: "CONVERSACION_INEXISTENTE" };
    if (!ESTADOS_CON_BOT.has(conversacion.estado)) return { accion: "OMITIDO", motivo: `ESTADO_${conversacion.estado}` };

    const mensajes = await this.mensajeria.listarMensajes(conversacionId);
    const posicion = mensajes.findIndex((m) => m.id === mensajeId);
    const entrante = mensajes[posicion];
    if (!entrante || entrante.direccion !== "ENTRANTE" || entrante.remitenteTipo !== "ASPIRANTE") return { accion: "OMITIDO", motivo: "NO_ES_MENSAJE_DEL_ASPIRANTE" };
    if (esMensajeNoSoportado(entrante.contenido)) return { accion: "OMITIDO", motivo: "MENSAJE_NO_SOPORTADO" };
    if (mensajes.some((m) => m.enRespuestaA === mensajeId)) return { accion: "OMITIDO", motivo: "YA_RESPONDIDO" };

    const aspirante = await this.monitoreo.obtenerAspirantePorId(conversacion.aspiranteId);
    const contexto = { conversacion, aspirante, entrante };
    const texto = String(entrante.contenido ?? "");

    // 1) ¿Es la respuesta a «¿Quieres que un colaborador continúe…?»
    const previos = mensajes.slice(0, posicion);
    const ultimoSaliente = [...previos].reverse().find((m) => m.direccion === "SALIENTE");
    const ultimoEntranteAntes = [...previos].reverse().find((m) => m.direccion === "ENTRANTE");
    const aclaracionPendiente = conversacion.estado === "ACTIVA" && ultimoSaliente?.origenBot === ORIGENES_BOT.ACLARACION_SOLICITUD
      && (!ultimoEntranteAntes || Date.parse(ultimoEntranteAntes.fechaEnvio) <= Date.parse(ultimoSaliente.fechaEnvio));
    if (aclaracionPendiente) {
      const respuesta = clasificarRespuestaAclaracion(texto);
      if (respuesta === "AFIRMATIVA") {
        await this.solicitudes.registrar({ conversacionId, mensajeId, expresion: null, origen: "CONFIRMACION" });
        await this._enviar(contexto, await this.textoConfirmacion(entrante), ORIGENES_BOT.CONFIRMACION_SOLICITUD);
        return { accion: "CONFIRMACION_SOLICITUD" };
      }
      if (respuesta === "NEGATIVA") return { accion: "OMITIDO", motivo: "ACLARACION_RECHAZADA" };
    }

    // 2) ¿Pide una persona? (el registro es idempotente: da igual si EQ-136 ya lo hizo antes por su propia suscripción)
    const deteccion = await this.solicitudes.procesarRespuesta({ conversacionId, mensajeId });
    if (deteccion.resultado === RESULTADOS_DETECCION.AMBIGUA && conversacion.estado === "ACTIVA") {
      await this._enviar(contexto, TEXTOS_BOT.ACLARACION_SOLICITUD, ORIGENES_BOT.ACLARACION_SOLICITUD);
      return { accion: "ACLARACION_SOLICITUD" };
    }
    const hayExpresionDeSolicitud = deteccion.resultado === RESULTADOS_DETECCION.SOLICITUD;
    // Solo se confirma si esta solicitud quedó registrada; repetirla mientras sigue pendiente no genera otra confirmación.
    const confirmar = hayExpresionDeSolicitud && (deteccion.registrada || deteccion.motivo === "YA_REGISTRADA");

    // 3) Pregunta del aspirante (sin la expresión de solicitud) contra el conocimiento de HU10
    const pregunta = hayExpresionDeSolicitud ? quitarSolicitudHumana(texto) : texto;
    const faq = !pregunta.trim() || esMensajeDeCortesia(pregunta) ? null : await this._consultarFaq(pregunta, aspirante);
    const sinPregunta = !faq || (hayExpresionDeSolicitud && faq.motivo === "CONSULTA_INSUFICIENTE");
    const hayContingencia = Boolean(faq) && !faq.respuestaUtilizable && !sinPregunta;

    if (hayContingencia) await this._escalar(contexto, faq, pregunta);

    const partes = [];
    if (confirmar) partes.push(await this.textoConfirmacion(entrante));
    if (faq?.respuestaUtilizable) partes.push(faq.coincidencia.respuesta);
    else if (hayContingencia) partes.push(TEXTOS_BOT.CONTINGENCIA);
    if (!partes.length) return { accion: "OMITIDO", motivo: sinPregunta ? "SIN_PREGUNTA" : "SIN_RESPUESTA" };

    const origen = faq?.respuestaUtilizable ? ORIGENES_BOT.FAQ : hayContingencia ? ORIGENES_BOT.CONTINGENCIA : ORIGENES_BOT.CONFIRMACION_SOLICITUD;
    await this._enviar(contexto, partes.join("\n\n"), origen);
    return { accion: confirmar ? "CONFIRMACION_SOLICITUD" : faq?.respuestaUtilizable ? "RESPUESTA_FAQ" : "CONTINGENCIA", combinada: partes.length > 1 };
  }

  /** Consulta a HU10. Un fallo del servicio NUNCA se convierte en una respuesta inventada: se trata como falta de respuesta confiable. */
  async _consultarFaq(pregunta, aspirante) {
    const carrera = aspirante?.carreraSolicitada ?? aspirante?.carrera ?? null;
    try {
      return await this.faq.consultar({
        pregunta: pregunta.slice(0, MAXIMO_PREGUNTA_FAQ),
        programaOProceso: carrera && String(carrera).length <= MAXIMO_CONTEXTO_FAQ ? carrera : null,
      });
    } catch (error) {
      console.error(`[bot] la consulta de FAQ falló (${error?.codigo ?? error?.message}); se aplica la contingencia.`);
      return { respuestaUtilizable: false, coincidencia: null, motivo: "ERROR_CONOCIMIENTO", puntuacion: null };
    }
  }

  /** Escalamiento: avisa a HU5 (alerta CONTINGENCIA_BOT). El eventId es fijo por mensaje: un reintento no duplica. */
  async _escalar({ conversacion, aspirante, entrante }, faq, pregunta) {
    const puntuacion = faq.puntuacion ?? faq.mejorCandidata?.puntuacion;
    await this._publicar(EVENTO_CONTINGENCIA_BOT, {
      conversacionId: conversacion.id, aspiranteId: conversacion.aspiranteId,
      colaboradorId: aspirante?.colaboradorId ?? conversacion.colaboradorId ?? null,
      mensajeId: entrante.id, ocurrioEn: entrante.fechaEnvio,
      ...(typeof puntuacion === "number" ? { puntuacion } : {}),
      texto: pregunta.slice(0, 500), motivoFaq: faq.motivo ?? null,
    }, `contingencia:${entrante.id}`);
  }

  /** Envía por WhatsApp (con reintentos si el fallo es transitorio), guarda como BOT_IA y avisa al canal en tiempo real. */
  async _enviar({ conversacion, aspirante, entrante }, texto, origenBot) {
    const telefono = telefonoParaEnvio(aspirante?.telefono);
    if (!telefono) {
      console.warn(`[bot] el aspirante ${conversacion.aspiranteId} no tiene un teléfono válido: no se pudo responder.`);
      return null;
    }
    let resultado = null;
    for (let intento = 0; ; intento += 1) {
      try {
        resultado = await this.whatsapp.enviarTexto({ telefono, texto, ultimoEntranteEn: entrante.fechaEnvio });
        break;
      } catch (error) {
        const transitorio = error instanceof ErrorWhatsApp && error.reintentable;
        if (!transitorio || intento >= ESPERAS_REINTENTO_MS.length) {
          console.error(`[bot] no se pudo enviar la respuesta (${error?.codigo ?? error?.message}); el aspirante queda sin respuesta automática.`);
          return null;
        }
        await this.esperar(ESPERAS_REINTENTO_MS[intento]);
      }
    }
    const guardado = await this.mensajeria.agregarMensaje(conversacion.id, {
      direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: texto, estadoEntrega: resultado.estadoEntrega,
      whatsappMessageId: resultado.whatsappMessageId, fechaEnvio: resultado.fechaActualizacion ?? this.reloj().toISOString(),
      enRespuestaA: entrante.id, origenBot,
    });
    // Si el webhook de estado llegó antes de guardar el mensaje, se aplica ahora (EQ-132).
    const mensaje = (await this.estados?.aplicarPendientes?.(resultado.whatsappMessageId)) ?? guardado;
    await this._publicar(EVENTO_MENSAJE_ENVIADO, {
      conversacionId: conversacion.id, aspiranteId: conversacion.aspiranteId,
      colaboradorId: aspirante?.colaboradorId ?? conversacion.colaboradorId ?? null,
      actorId: "BOT_IA", mensaje: mensajePublico(mensaje), tomoConversacion: false,
    }, `${guardado.id}:enviado`);
    return mensaje;
  }
}

export { randomUUID };
