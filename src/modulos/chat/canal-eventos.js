/**
 * HU4-13 / EQ-139 · Canal de tiempo real (Server-Sent Events) del chat.
 *
 * El navegador abre `GET /api/v1/chat/eventos` (EventSource, misma sesión por cookie) y SIRA le empuja lo que
 * ocurre en SU cartera, sin que tenga que preguntar. Decisión BASE-15: SSE, con el REST de EQ-133 como sondeo de
 * respaldo (por eso existen `despues` en el historial y la lista con no leídos).
 *
 * Eventos que recibe el cliente (`event:`), todos con `data:` JSON y `id:` para recuperar lo perdido:
 *   conectado               al abrir: { colaboradorId, totalNoLeidos, epoca, latidoMs }       (sin id)
 *   mensaje.nuevo           { conversacionId, mensaje }  entrante del aspirante o enviado por un asesor/bot
 *   estado.entrega          { conversacionId, mensajeId, estadoAnterior, estadoNuevo, motivoFalla, fecha, cajaDesbloqueada }
 *   no_leidos               { conversacionId, noLeidos, totalNoLeidos }
 *   conversacion.actualizada{ conversacionId, causa: TOMADA|DEVUELTA_IA|SOLICITUD_HUMANA, estado, caja:{habilitada,motivo} }
 *   resincronizar           { motivo }  no se pudo recuperar lo perdido: vuelve a pedir lista e historial por REST
 *   cerrado                 { motivo }  el servidor cierra (sesion_expirada, demasiadas_conexiones, cliente_lento, servidor_detenido)
 * Además un comentario `: ping` cada `intervaloLatidoMs` para que proxys y navegador no den por muerta la conexión.
 *
 * Aislamiento (EQ-121 HU4-C07): cada evento se entrega SOLO si la conversación pertenece a la cartera de esa conexión,
 * evaluado en el momento de entregar con el dueño vigente del aspirante. Nunca viaja el id de WhatsApp ni el teléfono.
 * La sesión se revalida en cada entrega y en cada latido: al cerrar sesión no se vuelve a enviar nada.
 *
 * Recuperación: cada evento tiene id `${epoca}:${n}`. Con `Last-Event-ID` (EventSource lo manda solo al reconectar) se
 * reenvían los eventos del buffer posteriores a ese id. Si el id es de otra época (servidor reiniciado) o ya salió del
 * buffer, se envía `resincronizar`.
 */
import { randomBytes } from "node:crypto";
import { ErrorChat, conversacionesDeCartera, idsCartera, sumarNoLeidos } from "./aplicacion/cartera.js";
import { calcularCaja } from "./aplicacion/caja.js";
import { mensajePublico } from "./aplicacion/obtener-mensajes.caso-uso.js";

export const CLAVES_TIEMPO_REAL = Object.freeze([
  "mensajeria.respuesta_recibida",
  "chat.mensaje.enviado",
  "mensajeria.estado_entrega_actualizado",
  "chat.conversacion.leida",
  "chat.conversacion.tomada",
  "chat.conversacion.devuelta_ia",
  "mensajeria.solicitud_humana_registrada",
]);

const CAUSA_POR_CLAVE = Object.freeze({
  "chat.conversacion.tomada": "TOMADA",
  "chat.conversacion.devuelta_ia": "DEVUELTA_IA",
  "mensajeria.solicitud_humana_registrada": "SOLICITUD_HUMANA",
});

export class CanalEventosChat {
  /**
   * @param {Object} o
   * @param {Object} o.repositorioMensajeria
   * @param {Object} o.repositorioMonitoreo
   * @param {number} [o.intervaloLatidoMs=25000]
   * @param {number} [o.maxConexionesPorUsuario=5]  Al pasar el tope se cierra la más antigua (pestañas olvidadas).
   * @param {number} [o.maxConexiones=500]
   * @param {number} [o.tamanoBuffer=200]           Eventos recientes guardados para reconexiones.
   * @param {number} [o.maxBytesPendientes=1048576] Cliente que no lee: se cierra al acumular más que esto.
   */
  constructor({ repositorioMensajeria, repositorioMonitoreo, intervaloLatidoMs = 25_000, maxConexionesPorUsuario = 5, maxConexiones = 500, tamanoBuffer = 200, maxBytesPendientes = 1_048_576 }) {
    if (!repositorioMensajeria) throw new Error("Se requiere repositorioMensajeria.");
    if (!repositorioMonitoreo) throw new Error("Se requiere repositorioMonitoreo.");
    this.mensajeria = repositorioMensajeria;
    this.monitoreo = repositorioMonitoreo;
    this.intervaloLatidoMs = intervaloLatidoMs;
    this.maxPorUsuario = maxConexionesPorUsuario;
    this.maxConexiones = maxConexiones;
    this.tamanoBuffer = tamanoBuffer;
    this.maxBytesPendientes = maxBytesPendientes;
    this.epoca = randomBytes(4).toString("hex");
    this.contador = 0;       // último id de evento emitido
    this.conexionesAbiertas = 0;
    this.buffer = [];
    this.conexiones = new Set();
    this.cola = Promise.resolve();
    this.cancelaciones = [];
  }

  get conexionesActivas() { return this.conexiones.size; }

  /** Se engancha a los eventos del bus que le interesan al chat. */
  suscribir(bus) {
    for (const clave of CLAVES_TIEMPO_REAL) {
      this.cancelaciones.push(bus.suscribir(clave, (evento) => this.publicar(clave, evento)));
    }
  }

  _enCola(tarea) {
    const siguiente = this.cola.then(tarea);
    this.cola = siguiente.catch((error) => console.error("[chat-sse] error al difundir:", error));
    return siguiente;
  }

  /** Traduce un evento del bus a los del canal y los entrega, uno tras otro (se conserva el orden). */
  publicar(clave, evento) {
    return this._enCola(async () => {
      for (const interno of await this._traducir(clave, evento)) {
        interno.id = `${this.epoca}:${++this.contador}`;
        this.buffer.push(interno);
        if (this.buffer.length > this.tamanoBuffer) this.buffer.shift();
        for (const conexion of [...this.conexiones]) await this._entregar(conexion, interno);
      }
    });
  }

  async _traducir(clave, evento) {
    const d = evento?.datos ?? evento ?? {};
    const conversacionId = d.conversacionId;
    if (!conversacionId) return [];
    switch (clave) {
      case "mensajeria.respuesta_recibida": {
        const mensaje = (await this.mensajeria.listarMensajes(conversacionId)).find((m) => m.id === d.mensajeId);
        if (!mensaje) return [];
        return [
          { tipo: "mensaje.nuevo", conversacionId, datos: { conversacionId, mensaje: mensajePublico(mensaje) } },
          { tipo: "no_leidos", conversacionId, datos: { conversacionId } },
        ];
      }
      case "chat.mensaje.enviado":
        return d.mensaje ? [
          { tipo: "mensaje.nuevo", conversacionId, datos: { conversacionId, mensaje: d.mensaje } },
          { tipo: "no_leidos", conversacionId, datos: { conversacionId } },
        ] : [];
      case "mensajeria.estado_entrega_actualizado":
        return [{
          tipo: "estado.entrega", conversacionId,
          datos: {
            conversacionId, mensajeId: d.mensajeId, estadoAnterior: d.estadoAnterior, estadoNuevo: d.estadoNuevo,
            motivoFalla: d.motivoFalla ?? null, fecha: d.fecha, cajaDesbloqueada: Boolean(d.cajaDesbloqueada),
          },
        }];
      case "chat.conversacion.leida":
        return [{ tipo: "no_leidos", conversacionId, datos: { conversacionId } }];
      default:
        return CAUSA_POR_CLAVE[clave]
          ? [{ tipo: "conversacion.actualizada", conversacionId, datos: { conversacionId, causa: CAUSA_POR_CLAVE[clave] } }]
          : [];
    }
  }

  /** La conversación y su aspirante, solo si pertenecen a la cartera de esta conexión AHORA. */
  async _autorizar(conexion, conversacionId) {
    try {
      const conversacion = await this.mensajeria.obtenerConversacionPorId(conversacionId);
      if (!conversacion) return null;
      const aspirante = await this.monitoreo.obtenerAspirantePorId(conversacion.aspiranteId);
      return aspirante && conexion.ids.has(aspirante.colaboradorId) ? { conversacion, aspirante } : null;
    } catch (error) {
      console.error("[chat-sse] no se pudo autorizar la entrega:", error);
      return null;
    }
  }

  async _total(conexion) {
    return sumarNoLeidos(await conversacionesDeCartera({
      repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, idInstitucional: conexion.usuarioId,
    }));
  }

  async _entregar(conexion, interno) {
    if (!conexion.abierta) return;
    if (!conexion.sesionVigente()) return this._cerrar(conexion, "sesion_expirada");
    const contexto = await this._autorizar(conexion, interno.conversacionId);
    if (!contexto || !conexion.abierta) return;

    let datos = interno.datos;
    if (interno.tipo === "no_leidos") {
      datos = { ...datos, noLeidos: contexto.conversacion.noLeidos, totalNoLeidos: await this._total(conexion) };
    } else if (interno.tipo === "conversacion.actualizada") {
      const mensajes = await this.mensajeria.listarMensajes(contexto.conversacion.id);
      const caja = await calcularCaja({
        repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, conversacion: contexto.conversacion, mensajes, idInstitucional: conexion.usuarioId,
      });
      datos = { ...datos, estado: contexto.conversacion.estado, caja: { habilitada: caja.habilitada, motivo: caja.motivo } };
    }
    this._escribir(conexion, `event: ${interno.tipo}\nid: ${interno.id}\ndata: ${JSON.stringify(datos)}\n\n`);
  }

  _escribir(conexion, texto) {
    if (!conexion.abierta) return false;
    if (conexion.res.writableLength > this.maxBytesPendientes) {
      this._cerrar(conexion, "cliente_lento", false);
      return false;
    }
    try { conexion.res.write(texto); return true; } catch { this._retirar(conexion); return false; }
  }

  _retirar(conexion) {
    conexion.abierta = false;
    clearInterval(conexion.latido);
    this.conexiones.delete(conexion);
  }

  _cerrar(conexion, motivo, avisar = true) {
    if (!conexion.abierta) return;
    if (avisar) { try { conexion.res.write(`event: cerrado\ndata: ${JSON.stringify({ motivo })}\n\n`); } catch { /* ya cerrada */ } }
    this._retirar(conexion);
    try { conexion.res.end(); } catch { /* ya cerrada */ }
  }

  /** Cierra todas las conexiones (apagado del servidor): si no, `server.close()` esperaría para siempre. */
  cerrarTodo() {
    for (const cancelar of this.cancelaciones.splice(0)) cancelar();
    for (const conexion of [...this.conexiones]) this._cerrar(conexion, "servidor_detenido");
  }

  /**
   * Abre el canal para una petición ya autenticada (rol colaborador).
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   * @param {{ usuario: { idInstitucional: string }, sesionVigente?: () => boolean }} contexto
   */
  async conectar(req, res, { usuario, sesionVigente = () => true }) {
    const usuarioId = String(usuario?.idInstitucional ?? "");
    const ids = idsCartera(this.monitoreo, usuarioId); // 401 si no hay colaborador
    if (this.conexiones.size >= this.maxConexiones) {
      res.writeHead(503, { "Content-Type": "application/json; charset=utf-8", "Retry-After": "10", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ codigo: "CAPACIDAD_AGOTADA", mensaje: "Hay demasiadas conexiones de tiempo real abiertas; intenta de nuevo en unos segundos." }));
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    });
    res.flushHeaders?.();
    req.socket?.setTimeout?.(0);
    req.socket?.setNoDelay?.(true);

    const conexion = { res, usuarioId, ids, sesionVigente, abierta: true, latido: null, creadaEn: ++this.conexionesAbiertas };
    const alCerrar = () => this._retirar(conexion);
    req.on("close", alCerrar);
    res.on("close", alCerrar);
    res.on("error", alCerrar);

    const ultimoId = String(req.headers["last-event-id"] ?? "").trim() || null;
    await this._enCola(async () => {
      if (!conexion.abierta) return;
      const totalNoLeidos = await this._total(conexion);
      this._escribir(conexion, `retry: 3000\n\nevent: conectado\ndata: ${JSON.stringify({
        colaboradorId: usuarioId, totalNoLeidos, epoca: this.epoca, latidoMs: this.intervaloLatidoMs,
      })}\n\n`);
      if (ultimoId) await this._recuperar(conexion, ultimoId);
      // Se registra dentro de la cola: ningún evento se cuela entre la recuperación y la entrega en vivo.
      if (!conexion.abierta) return;
      this.conexiones.add(conexion);
      const propias = [...this.conexiones].filter((c) => c.usuarioId === usuarioId);
      for (const vieja of propias.slice(0, Math.max(0, propias.length - this.maxPorUsuario))) this._cerrar(vieja, "demasiadas_conexiones");
    });

    if (!conexion.abierta) return;
    conexion.latido = setInterval(() => {
      if (!conexion.sesionVigente()) this._cerrar(conexion, "sesion_expirada");
      else this._escribir(conexion, ": ping\n\n");
    }, this.intervaloLatidoMs);
    conexion.latido.unref?.();
  }

  async _recuperar(conexion, ultimoId) {
    const [epoca, numero] = ultimoId.split(":");
    const n = Number(numero);
    const primero = this.buffer[0] ? Number(this.buffer[0].id.split(":")[1]) : null;
    const hayHueco = primero !== null && n < primero - 1;
    if (epoca !== this.epoca || !Number.isInteger(n) || n < 0 || n > this.contador || hayHueco) {
      this._escribir(conexion, `event: resincronizar\ndata: ${JSON.stringify({ motivo: epoca !== this.epoca ? "servidor_reiniciado" : "eventos_perdidos" })}\n\n`);
      return;
    }
    for (const interno of this.buffer.filter((e) => Number(e.id.split(":")[1]) > n)) await this._entregar(conexion, interno);
  }
}

export { ErrorChat };
