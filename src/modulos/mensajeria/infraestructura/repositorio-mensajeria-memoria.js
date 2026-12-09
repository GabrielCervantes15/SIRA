import { randomUUID } from "node:crypto";
import {
  ESTADOS_CONVERSACION, ESTADOS_ABIERTOS, ESTADOS_ENTREGA, DIRECCIONES_MENSAJE, REMITENTES, ACCIONES_INTERVENCION,
} from "../dominio/repositorio-mensajeria.js";

const copiar = (o) => (o ? { ...o } : o);

/** Implementación en memoria del modelo de Mensajería (EQ-129). Ver dominio/repositorio-mensajeria.js. */
export class RepositorioMensajeriaMemoria {
  constructor({ conversaciones = [], mensajes = [], intervenciones = [], reloj } = {}) {
    this.conversaciones = new Map(conversaciones.map((c) => [c.id, { ...c }]));
    this.mensajes = mensajes.map((m) => ({ ...m }));
    this.intervenciones = intervenciones.map((i) => ({ ...i }));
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
    };
    this.mensajes.push(mensaje);

    conversacion.fechaUltimaActividad = mensaje.fechaEnvio;
    if (datos.direccion === "ENTRANTE") conversacion.noLeidos += 1;

    return copiar(mensaje);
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
