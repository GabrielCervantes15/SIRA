/**
 * HU4-9 / EQ-135 · Intervención del asesor: enviar un mensaje, tomar y devolver la conversación a la IA.
 *
 * Decisión de diseño (EQ-127 §4.5 vs. criterio de HU4 «al redactar, el sistema pausará la IA»):
 * ENVIAR TOMA LA CONVERSACIÓN AUTOMÁTICAMENTE si está en ACTIVA o PENDIENTE_ASESOR y la caja está habilitada.
 * Es exactamente la misma transición que el botón «Tomar conversación» (ambos pasan por `_tomar`): pausa la IA
 * (estado EN_ATENCION_HUMANA, EQ-127 §4.2), registra TOMAR y deja al asesor como único con el control. El
 * choque entre asesores se evita en servidor: si otra persona tiene el control, la caja está bloqueada
 * (`OTRO_ACTOR_TIENE_EL_CONTROL`) y el envío se rechaza con 409; las operaciones de una misma conversación
 * se serializan, así que dos envíos simultáneos nunca toman la conversación dos veces.
 *
 * Orden al enviar:
 *   autorizar cartera → validar texto → (turno de la conversación) → caja habilitada → ventana de 24 h →
 *   pausar IA → enviar por WhatsApp → guardar mensaje → registrar TOMAR/ENVIAR → leer → historial de Monitoreo → eventos.
 * Si WhatsApp rechaza o no responde, NO queda nada guardado y la conversación vuelve al estado anterior.
 *
 * Devolver a la IA: solo quien tiene el control; EN_ATENCION_HUMANA → ACTIVA (EQ-127 §4.2/§4.4).
 */
import { randomUUID } from "node:crypto";
import { evaluarCaja, controladorActual, MOTIVOS_CAJA } from "../../mensajeria/dominio/regla-caja.js";
import { ErrorWhatsApp, LONGITUD_MAXIMA_TEXTO_WHATSAPP } from "../../whatsapp/interfaz.js";
import { ErrorChat, cargarConversacionAutorizada, idsCartera, conversacionesDeCartera, sumarNoLeidos } from "./cartera.js";
import { calcularCaja, ventanaDe } from "./caja.js";
import { mensajePublico } from "./obtener-mensajes.caso-uso.js";

export const EVENTO_MENSAJE_ENVIADO = "chat.mensaje.enviado";
export const EVENTO_CONVERSACION_TOMADA = "chat.conversacion.tomada";
export const EVENTO_CONVERSACION_DEVUELTA_IA = "chat.conversacion.devuelta_ia";
export const MAXIMO_CLAVES_IDEMPOTENCIA = 1000;

const PATRON_TELEFONO = /^\+[1-9]\d{7,14}$/;
const PATRON_CLAVE = /^[\w.:-]{1,64}$/;
const CODIGOS_REINTENTABLES = new Set(["RED_NO_DISPONIBLE", "TIEMPO_AGOTADO", "SERVICIO_NO_DISPONIBLE"]);

/** Teléfono tal como lo guarda el sistema (+código de país); se quitan espacios, guiones y paréntesis, sin adivinar el país. */
export function telefonoParaEnvio(telefono) {
  const limpio = String(telefono ?? "").replace(/[\s().-]/g, "");
  return PATRON_TELEFONO.test(limpio) ? limpio : null;
}

export class IntervencionAsesorCasoUso {
  /**
   * @param {Object} d
   * @param {Object} d.repositorioMensajeria
   * @param {Object} d.repositorioMonitoreo
   * @param {{ enviarTexto: Function }} d.proveedorWhatsApp
   * @param {{ aplicarPendientes?: Function }} [d.procesarEstadosEntrega] Para aplicar el estado que llegó antes de guardar el mensaje (EQ-132).
   */
  constructor({ repositorioMensajeria, repositorioMonitoreo, proveedorWhatsApp, procesarEstadosEntrega, bus, reloj }) {
    if (!repositorioMensajeria) throw new Error("Se requiere repositorioMensajeria.");
    if (!repositorioMonitoreo) throw new Error("Se requiere repositorioMonitoreo.");
    if (typeof proveedorWhatsApp?.enviarTexto !== "function") throw new Error("Se requiere un proveedorWhatsApp con enviarTexto.");
    this.mensajeria = repositorioMensajeria;
    this.monitoreo = repositorioMonitoreo;
    this.whatsapp = proveedorWhatsApp;
    this.estados = procesarEstadosEntrega;
    this.bus = bus;
    this.reloj = reloj || (() => new Date());
    this.turnos = new Map();         // conversacionId → cola de operaciones (una a la vez por conversación)
    this.claves = new Map();         // `${conversacionId}:${clave}` → resultado ya devuelto (doble clic / reintento)
  }

  /** Serializa las operaciones de una misma conversación. */
  async _enTurno(conversacionId, operacion) {
    const anterior = this.turnos.get(conversacionId) ?? Promise.resolve();
    const actual = anterior.catch(() => {}).then(operacion);
    const cola = actual.catch(() => {});
    this.turnos.set(conversacionId, cola);
    try { return await actual; }
    finally { if (this.turnos.get(conversacionId) === cola) this.turnos.delete(conversacionId); }
  }

  async _contexto(colaboradorId, conversacionId) {
    const { conversacion, aspirante } = await cargarConversacionAutorizada({
      repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, idInstitucional: colaboradorId, conversacionId,
    });
    return { conversacion, aspirante, ids: idsCartera(this.monitoreo, colaboradorId) };
  }

  async _publicar(tipo, datos, eventId = randomUUID()) {
    if (!this.bus) return;
    await this.bus.publicar(tipo, { eventId, tipo, version: 1, publicadoEn: this.reloj().toISOString(), datos }).catch(() => {});
  }

  _bloqueo(caja) {
    const status = caja.motivo === MOTIVOS_CAJA.SIN_PERMISO ? 403 : 409;
    return new ErrorChat(status, "CAJA_BLOQUEADA", caja.mensaje, { motivo: caja.motivo });
  }

  /** Pasa a EN_ATENCION_HUMANA si hace falta. Devuelve el estado previo si hubo cambio, o null si ya la tenía este asesor. */
  async _pausarIA(conversacion) {
    if (conversacion.estado === "EN_ATENCION_HUMANA") return null;
    await this.mensajeria.cambiarEstado(conversacion.id, "EN_ATENCION_HUMANA");
    return conversacion.estado;
  }

  async _registrar(conversacionId, colaboradorId, accion) {
    return this.mensajeria.registrarIntervencion({
      conversacionId, actorId: String(colaboradorId), actorTipo: "COLABORADOR", accion, fecha: this.reloj().toISOString(),
    });
  }

  async _totalNoLeidos(colaboradorId) {
    return sumarNoLeidos(await conversacionesDeCartera({
      repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, idInstitucional: colaboradorId,
    }));
  }

  // -------------------------------------------------------------------------------------------------------------
  /**
   * @param {{ colaboradorId: string, conversacionId: string, contenido: any, claveIdempotencia?: string }} p
   * @returns {Promise<{ mensaje: Object, conversacion: Object, caja: Object, tomoConversacion: boolean, duplicado: boolean }>}
   */
  async enviar({ colaboradorId, conversacionId, contenido, claveIdempotencia }) {
    const { conversacion: inicial, aspirante } = await this._contexto(colaboradorId, conversacionId);

    if (typeof contenido !== "string" || !contenido.trim()) throw new ErrorChat(400, "MENSAJE_VACIO", "El contenido del mensaje es obligatorio.");
    const texto = contenido.trim();
    if (texto.length > LONGITUD_MAXIMA_TEXTO_WHATSAPP) {
      throw new ErrorChat(400, "MENSAJE_DEMASIADO_LARGO", `El mensaje no puede exceder ${LONGITUD_MAXIMA_TEXTO_WHATSAPP} caracteres.`);
    }
    if (claveIdempotencia != null && !PATRON_CLAVE.test(String(claveIdempotencia))) {
      throw new ErrorChat(400, "PARAMETRO_INVALIDO", "claveIdempotencia debe tener de 1 a 64 caracteres (letras, números, . _ : -).");
    }
    const telefono = telefonoParaEnvio(aspirante.telefono);
    if (!telefono) throw new ErrorChat(422, "TELEFONO_INVALIDO", "El aspirante no tiene un teléfono con formato internacional válido (+ y código de país).");
    const llave = claveIdempotencia != null ? `${inicial.id}:${claveIdempotencia}` : null;

    return this._enTurno(inicial.id, async () => {
      if (llave && this.claves.has(llave)) return { ...this.claves.get(llave), duplicado: true };

      // Se vuelve a leer dentro del turno: otra operación pudo cambiar la conversación mientras esperábamos.
      const conversacion = await this.mensajeria.obtenerConversacionPorId(inicial.id);
      const mensajes = await this.mensajeria.listarMensajes(conversacion.id);
      const caja = await calcularCaja({
        repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, conversacion, mensajes, idInstitucional: colaboradorId,
      });
      if (!caja.habilitada) throw this._bloqueo(caja);

      const ahora = this.reloj();
      const ventana = ventanaDe(mensajes, ahora);
      if (!ventana.abierta) {
        throw new ErrorChat(409, "VENTANA_CERRADA",
          "Pasaron más de 24 h desde el último mensaje del aspirante: WhatsApp solo permite enviarle una plantilla aprobada.",
          { ventanaAtencion: ventana });
      }

      const estadoPrevio = await this._pausarIA(conversacion); // IA pausada antes de enviar: no responde en paralelo
      let resultado;
      try {
        resultado = await this.whatsapp.enviarTexto({ telefono, texto, ultimoEntranteEn: ventana.ultimoEntranteEn });
      } catch (error) {
        if (estadoPrevio) await this.mensajeria.cambiarEstado(conversacion.id, estadoPrevio);
        throw this._errorDeWhatsApp(error, ventana);
      }

      const guardado = await this.mensajeria.agregarMensaje(conversacion.id, {
        direccion: "SALIENTE", remitenteTipo: "COLABORADOR", remitenteId: String(colaboradorId), contenido: texto,
        estadoEntrega: resultado.estadoEntrega, whatsappMessageId: resultado.whatsappMessageId, fechaEnvio: resultado.fechaActualizacion ?? ahora.toISOString(),
      });
      // Si el webhook de estado llegó antes de que existiera el mensaje, se aplica ahora (EQ-132).
      const mensaje = (await this.estados?.aplicarPendientes?.(resultado.whatsappMessageId)) ?? guardado;

      const tomo = estadoPrevio !== null;
      if (tomo) await this._registrar(conversacion.id, colaboradorId, "TOMAR");
      await this._registrar(conversacion.id, colaboradorId, "ENVIAR");
      const leida = await this.mensajeria.marcarLeida(conversacion.id); // contestar implica haber leído

      // Historial del expediente (HU3). Un saliente NO es actividad del aspirante: no se toca fechaUltimaActividad (EQ-77 §6.3).
      await this.monitoreo.registrarActividad?.({
        aspiranteId: aspirante.id, tipoEvento: "MENSAJE_ENVIADO", titulo: "Mensaje enviado por colaborador", detalle: texto,
        autorTipo: "COLABORADOR", autorId: String(colaboradorId), fechaEvento: guardado.fechaEnvio,
        metadatos: { conversacionId: conversacion.id, mensajeId: guardado.id, canal: "WHATSAPP" },
      }).catch((error) => console.warn(`[chat] no se pudo registrar el historial del expediente: ${error?.message}`));

      const actual = await this.mensajeria.obtenerConversacionPorId(conversacion.id);
      const mensajesAhora = await this.mensajeria.listarMensajes(conversacion.id);
      const cajaAhora = await calcularCaja({
        repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, conversacion: actual, mensajes: mensajesAhora, idInstitucional: colaboradorId,
      });
      const salida = {
        mensaje: mensajePublico(mensaje),
        conversacion: { id: actual.id, estado: actual.estado, noLeidos: leida.noLeidos },
        caja: { habilitada: cajaAhora.habilitada, motivo: cajaAhora.motivo },
        totalNoLeidos: await this._totalNoLeidos(colaboradorId),
        tomoConversacion: tomo,
        duplicado: false,
      };
      if (llave) {
        this.claves.set(llave, salida);
        if (this.claves.size > MAXIMO_CLAVES_IDEMPOTENCIA) this.claves.delete(this.claves.keys().next().value);
      }

      const base = { conversacionId: actual.id, aspiranteId: aspirante.id, colaboradorId: aspirante.colaboradorId, actorId: String(colaboradorId) };
      if (tomo) await this._publicar(EVENTO_CONVERSACION_TOMADA, { ...base, estadoPrevio, estadoNuevo: actual.estado, origen: "ENVIO" }, `${actual.id}:tomada:${guardado.id}`);
      await this._publicar(EVENTO_MENSAJE_ENVIADO, { ...base, mensaje: salida.mensaje, tomoConversacion: tomo }, `${guardado.id}:enviado`);
      return salida;
    });
  }

  _errorDeWhatsApp(error, ventana) {
    if (error instanceof ErrorWhatsApp) {
      if (error.codigo === "VENTANA_CERRADA" || error.codigo === "META_131047") {
        return new ErrorChat(409, "VENTANA_CERRADA", "WhatsApp indica que la ventana de atención de 24 h ya cerró; solo se puede enviar una plantilla aprobada.", { ventanaAtencion: ventana });
      }
      if (CODIGOS_REINTENTABLES.has(error.codigo) || error.reintentable) {
        return new ErrorChat(503, "WHATSAPP_NO_DISPONIBLE", "WhatsApp no está disponible en este momento. El mensaje no se envió; intenta de nuevo.");
      }
      if (error.codigo === "SOLICITUD_INVALIDA") return new ErrorChat(400, "MENSAJE_INVALIDO", error.message);
      return new ErrorChat(502, "ENVIO_RECHAZADO", `WhatsApp rechazó el mensaje: ${error.message}`);
    }
    console.error("[chat] error inesperado al enviar por WhatsApp:", error);
    return new ErrorChat(502, "ENVIO_RECHAZADO", "No se pudo enviar el mensaje por WhatsApp.");
  }

  // -------------------------------------------------------------------------------------------------------------
  /** Botón «Tomar conversación» (EQ-127 §4.5): misma transición que el envío, sin enviar nada. Idempotente para quien ya la tiene. */
  async tomar({ colaboradorId, conversacionId }) {
    const { conversacion: inicial, aspirante } = await this._contexto(colaboradorId, conversacionId);
    return this._enTurno(inicial.id, async () => {
      const conversacion = await this.mensajeria.obtenerConversacionPorId(inicial.id);
      const mensajes = await this.mensajeria.listarMensajes(conversacion.id);
      const caja = await calcularCaja({
        repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, conversacion, mensajes, idInstitucional: colaboradorId,
      });
      if (!caja.habilitada) throw this._bloqueo(caja);

      const estadoPrevio = await this._pausarIA(conversacion);
      if (estadoPrevio !== null) {
        const toma = await this._registrar(conversacion.id, colaboradorId, "TOMAR");
        await this._publicar(EVENTO_CONVERSACION_TOMADA, {
          conversacionId: conversacion.id, aspiranteId: aspirante.id, colaboradorId: aspirante.colaboradorId,
          actorId: String(colaboradorId), estadoPrevio, estadoNuevo: "EN_ATENCION_HUMANA", origen: "BOTON",
        }, `${conversacion.id}:tomada:${toma.id}`);
      }
      return { conversacion: { id: conversacion.id, estado: "EN_ATENCION_HUMANA" }, yaLaTenia: estadoPrevio === null };
    });
  }

  /** «Devolver a la IA» (EQ-127 §4.2): solo quien tiene el control; vuelve a ACTIVA y se libera el control. */
  async devolverIA({ colaboradorId, conversacionId }) {
    const { conversacion: inicial, aspirante, ids } = await this._contexto(colaboradorId, conversacionId);
    return this._enTurno(inicial.id, async () => {
      const conversacion = await this.mensajeria.obtenerConversacionPorId(inicial.id);
      if (conversacion.estado !== "EN_ATENCION_HUMANA") {
        throw new ErrorChat(409, "SIN_CONTROL_HUMANO", "Esta conversación no está en atención humana; la IA ya la atiende o no hay nada que devolver.", { estado: conversacion.estado });
      }
      const controlador = controladorActual(await this.mensajeria.listarIntervenciones(conversacion.id));
      if (controlador && !ids.has(controlador.actorId)) {
        throw new ErrorChat(409, "CAJA_BLOQUEADA", "Otra persona tiene el control de esta conversación.", { motivo: MOTIVOS_CAJA.OTRO_ACTOR_TIENE_EL_CONTROL });
      }
      await this.mensajeria.cambiarEstado(conversacion.id, "ACTIVA");
      const devolucion = await this._registrar(conversacion.id, colaboradorId, "DEVOLVER_IA");
      await this._publicar(EVENTO_CONVERSACION_DEVUELTA_IA, {
        conversacionId: conversacion.id, aspiranteId: aspirante.id, colaboradorId: aspirante.colaboradorId,
        actorId: String(colaboradorId), estadoPrevio: "EN_ATENCION_HUMANA", estadoNuevo: "ACTIVA",
      }, `${conversacion.id}:devuelta_ia:${devolucion.id}`);
      return { conversacion: { id: conversacion.id, estado: "ACTIVA" } };
    });
  }
}
