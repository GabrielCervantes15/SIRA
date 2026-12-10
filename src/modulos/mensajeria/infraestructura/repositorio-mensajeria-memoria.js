import { randomUUID } from "node:crypto";
import {
  ESTADOS_CONVERSACION, ESTADOS_ABIERTOS, ESTADOS_ENTREGA, DIRECCIONES_MENSAJE, REMITENTES, ACCIONES_INTERVENCION,
} from "../dominio/repositorio-mensajeria.js";

const copiar = (o) => (o ? { ...o } : o);

/** Implementación en memoria del modelo de Mensajería (EQ-129). Ver dominio/repositorio-mensajeria.js. */
export class RepositorioMensajeriaMemoria {
  constructor({ conversaciones = [], mensajes = [], intervenciones = [], solicitudesHumanas = [], reloj } = {}) {
    this.conversaciones = new Map(conversaciones.map((c) => [c.id, { ...c }]));
    this.mensajes = mensajes.map((m) => ({ ...m }));
    this.intervenciones = intervenciones.map((i) => ({ ...i }));
    this.solicitudesHumanas = solicitudesHumanas.map((x) => ({ ...x }));
    this.reloj = reloj || (() => new Date());
  }

  async obtenerConversacionAbierta(aspiranteId) {
    const abiertas = [...this.conversaciones.values()]
      .filter((c) => c.aspiranteId === aspiranteId && ESTADOS_ABIERTOS.includes(c.estado))
      .sort((a, b) => new Date(b.creadaEn) - new Date(a.creadaEn));
    return copiar(abiertas[0]) ?? null;
  }

  async crearConversacion({ aspiranteId, colaboradorId = null, canal = "WHATSAPP" }) {
    if (!aspiranteId) throw new Error("aspiranteId es obligatorio.");
    const ahora = this.reloj().toISOString();
    const conversacion = {
      id: randomUUID(), aspiranteId, canal, estado: "ACTIVA", colaboradorId,
      noLeidos: 0, fechaUltimaActividad: ahora, creadaEn: ahora,
    };
    this.conversaciones.set(conversacion.id, conversacion);
    return copiar(conversacion);
  }

  async obtenerConversacionPorId(id) {
    return copiar(this.conversaciones.get(id)) ?? null;
  }

  /** EQ-130 (simulador): todas las conversaciones del aspirante, abiertas y cerradas, de la más antigua a la más reciente. */
  async listarPorAspirante(aspiranteId) {
    return [...this.conversaciones.values()]
      .filter((c) => c.aspiranteId === aspiranteId)
      .sort((a, b) => new Date(a.creadaEn) - new Date(b.creadaEn))
      .map(copiar);
  }

  async listarPorColaborador(colaboradorId) {
    return [...this.conversaciones.values()]
      .filter((c) => c.colaboradorId === colaboradorId)
      .sort((a, b) => new Date(b.fechaUltimaActividad) - new Date(a.fechaUltimaActividad))
      .map(copiar);
  }

  async agregarMensaje(conversacionId, datos) {
    const conversacion = this.conversaciones.get(conversacionId);
    if (!conversacion) throw new Error(`No existe la conversación ${conversacionId}.`);
    if (!DIRECCIONES_MENSAJE.includes(datos.direccion)) throw new Error(`direccion inválida: ${datos.direccion}`);
    if (!REMITENTES.includes(datos.remitenteTipo)) throw new Error(`remitenteTipo inválido: ${datos.remitenteTipo}`);

    // Idempotencia del webhook (EQ-131/HU4-5): el mismo whatsappMessageId nunca se inserta dos veces.
    if (datos.whatsappMessageId) {
      const existente = this.mensajes.find((m) => m.whatsappMessageId === datos.whatsappMessageId);
      if (existente) return copiar(existente);
    }

    const ahora = this.reloj().toISOString();
    const mensaje = {
      id: randomUUID(), conversacionId,
      direccion: datos.direccion, remitenteTipo: datos.remitenteTipo, remitenteId: datos.remitenteId ?? null,
      contenido: datos.contenido, estadoEntrega: datos.estadoEntrega || "PENDIENTE",
      whatsappMessageId: datos.whatsappMessageId ?? null, fechaEnvio: datos.fechaEnvio || ahora,
      // EQ-137: a qué mensaje del aspirante responde el bot y qué clase de mensaje es (solo se guardan si vienen).
      ...(datos.enRespuestaA ? { enRespuestaA: datos.enRespuestaA } : {}),
      ...(datos.origenBot ? { origenBot: datos.origenBot } : {}),
    };
    this.mensajes.push(mensaje);

    conversacion.fechaUltimaActividad = mensaje.fechaEnvio;
    if (datos.direccion === "ENTRANTE") conversacion.noLeidos += 1;

    return copiar(mensaje);
  }

  /**
   * HU5-5 (EQ-165): último mensaje ENTRANTE de cada aspirante, en todas sus conversaciones.
   * Con `hasta`, devuelve solo los aspirantes cuyo último entrante es igual o anterior a ese
   * instante (los candidatos a inactividad). Una sola pasada por los mensajes.
   * En PostgreSQL: DISTINCT ON (c.aspirante_id) … WHERE m.direccion = 'ENTRANTE'
   * ORDER BY c.aspirante_id, m.fecha_envio DESC, filtrado después por fecha_envio <= hasta.
   * @param {{ hasta?: Date|string }} [filtro]
   * @returns {Promise<Array<{ aspiranteId: string, conversacionId: string, mensajeId: string, fechaEnvio: string }>>}
   */
  async ultimosEntrantesPorAspirante({ hasta } = {}) {
    const ultimos = new Map();
    for (const m of this.mensajes) {
      if (m.direccion !== "ENTRANTE") continue;
      const aspiranteId = this.conversaciones.get(m.conversacionId)?.aspiranteId;
      if (!aspiranteId) continue;
      const actual = ultimos.get(aspiranteId);
      const fecha = Date.parse(m.fechaEnvio);
      if (!actual || fecha > actual.ms || (fecha === actual.ms && m.id > actual.mensajeId)) {
        ultimos.set(aspiranteId, { aspiranteId, conversacionId: m.conversacionId, mensajeId: m.id, fechaEnvio: m.fechaEnvio, ms: fecha });
      }
    }
    const limite = hasta === undefined ? Infinity : new Date(hasta).getTime();
    return [...ultimos.values()].filter((u) => u.ms <= limite).map(({ ms, ...u }) => u);
  }

  async listarMensajes(conversacionId) {
    return this.mensajes
      .filter((m) => m.conversacionId === conversacionId)
      .sort((a, b) => new Date(a.fechaEnvio) - new Date(b.fechaEnvio))
      .map(copiar);
  }

  async obtenerMensajePorWhatsappId(whatsappMessageId) {
    if (!whatsappMessageId) return null;
    return copiar(this.mensajes.find((m) => m.whatsappMessageId === whatsappMessageId)) ?? null;
  }

  /**
   * Cambia el estado de entrega. Este repositorio solo guarda; la regla «no retroceder» la aplica
   * quien llama (ProcesarEstadosEntregaCasoUso, EQ-132). `motivoFalla` y `fecha` son opcionales.
   */
  async actualizarEstadoEntrega(whatsappMessageId, estadoEntrega, { motivoFalla = null, fecha } = {}) {
    if (!ESTADOS_ENTREGA.includes(estadoEntrega)) throw new Error(`estadoEntrega inválido: ${estadoEntrega}`);
    const mensaje = this.mensajes.find((m) => m.whatsappMessageId === whatsappMessageId);
    if (!mensaje) return null;
    mensaje.estadoEntrega = estadoEntrega;
    if (estadoEntrega === "FALLIDO") mensaje.motivoFalla = motivoFalla ?? null;
    else delete mensaje.motivoFalla;
    if (fecha) mensaje.estadoActualizadoEn = fecha;
    return copiar(mensaje);
  }

  async cambiarEstado(conversacionId, nuevoEstado) {
    if (!ESTADOS_CONVERSACION.includes(nuevoEstado)) throw new Error(`estado inválido: ${nuevoEstado}`);
    const conversacion = this.conversaciones.get(conversacionId);
    if (!conversacion) throw new Error(`No existe la conversación ${conversacionId}.`);
    conversacion.estado = nuevoEstado;
    return copiar(conversacion);
  }

  async asignarColaborador(conversacionId, colaboradorId) {
    const conversacion = this.conversaciones.get(conversacionId);
    if (!conversacion) throw new Error(`No existe la conversación ${conversacionId}.`);
    conversacion.colaboradorId = colaboradorId;
    return copiar(conversacion);
  }

  async marcarLeida(conversacionId) {
    const conversacion = this.conversaciones.get(conversacionId);
    if (!conversacion) throw new Error(`No existe la conversación ${conversacionId}.`);
    conversacion.noLeidos = 0;
    return copiar(conversacion);
  }

  /** Idempotente por mensajeId: registrar dos veces el mismo mensaje devuelve la solicitud original. */
  async registrarSolicitudHumana(datos) {
    for (const campo of ["conversacionId", "aspiranteId", "mensajeId"]) {
      if (!datos?.[campo]) throw new Error(`registrarSolicitudHumana requiere ${campo}.`);
    }
    if (!this.conversaciones.has(datos.conversacionId)) throw new Error(`No existe la conversación ${datos.conversacionId}.`);
    const existente = this.solicitudesHumanas.find((x) => x.mensajeId === datos.mensajeId);
    if (existente) return copiar(existente);
    const ahora = this.reloj().toISOString();
    const solicitud = {
      id: randomUUID(), conversacionId: datos.conversacionId, aspiranteId: datos.aspiranteId, mensajeId: datos.mensajeId,
      expresion: datos.expresion ?? null, origen: datos.origen === "CONFIRMACION" ? "CONFIRMACION" : "EXPRESION",
      fecha: datos.fecha || ahora, registradaEn: ahora,
    };
    this.solicitudesHumanas.push(solicitud);
    return copiar(solicitud);
  }

  async obtenerSolicitudHumanaPorMensaje(mensajeId) {
    return copiar(this.solicitudesHumanas.find((x) => x.mensajeId === mensajeId)) ?? null;
  }

  async listarSolicitudesHumanas(conversacionId) {
    return this.solicitudesHumanas.filter((x) => x.conversacionId === conversacionId).map(copiar);
  }

  async listarIntervenciones(conversacionId) {
    return this.intervenciones.filter((i) => i.conversacionId === conversacionId).map(copiar);
  }

  async registrarIntervencion(datos) {
    if (!ACCIONES_INTERVENCION.includes(datos.accion)) throw new Error(`accion inválida: ${datos.accion}`);
    const intervencion = {
      id: randomUUID(), conversacionId: datos.conversacionId, actorId: datos.actorId,
      actorTipo: datos.actorTipo, accion: datos.accion, fecha: datos.fecha || this.reloj().toISOString(),
    };
    this.intervenciones.push(intervencion);
    return copiar(intervencion);
  }
}
