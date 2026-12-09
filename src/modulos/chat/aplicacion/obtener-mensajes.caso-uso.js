/**
 * HU4-7 / EQ-133 · Historial incremental de una conversación.
 *
 * Sin cursor devuelve los `limit` mensajes MÁS RECIENTES (orden cronológico, el más nuevo al final).
 *   antes=<mensajeId>    los `limit` anteriores a ese mensaje (cargar más al subir en el chat).
 *   despues=<mensajeId>  todos los posteriores a ese mensaje, de más antiguo a más nuevo (ponerse al día
 *                        después de perder la conexión en tiempo real); también acotado por `limit`.
 * `antes` y `despues` no se combinan. El cursor es el id de un mensaje de esa conversación (no una fecha),
 * así no se pierden ni repiten mensajes con la misma hora. Consultar el historial NO marca como leído.
 */
import { ErrorChat, cargarConversacionAutorizada } from "./cartera.js";
import { calcularCaja } from "./caja.js";

export function mensajePublico(m) {
  return {
    id: m.id,
    direccion: m.direccion,
    remitenteTipo: m.remitenteTipo,
    remitenteId: m.remitenteId ?? null,
    contenido: m.contenido,
    estadoEntrega: m.estadoEntrega,
    ...(m.estadoEntrega === "FALLIDO" ? { motivoFalla: m.motivoFalla ?? null } : {}),
    fecha: m.fechaEnvio,
  };
}

export class ObtenerMensajesCasoUso {
  constructor({ repositorioMensajeria, repositorioMonitoreo }) {
    if (!repositorioMensajeria) throw new Error("Se requiere repositorioMensajeria.");
    if (!repositorioMonitoreo) throw new Error("Se requiere repositorioMonitoreo.");
    this.mensajeria = repositorioMensajeria;
    this.monitoreo = repositorioMonitoreo;
  }

  /** @param {{ colaboradorId: string, conversacionId: string, limit?: any, antes?: string, despues?: string }} params */
  async ejecutar(params = {}) {
    const { conversacion } = await cargarConversacionAutorizada({
      repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo,
      idInstitucional: params.colaboradorId, conversacionId: params.conversacionId,
    });

    const antes = params.antes ? String(params.antes) : null;
    const despues = params.despues ? String(params.despues) : null;
    if (antes && despues) throw new ErrorChat(400, "PARAMETRO_INVALIDO", "Usa antes o despues, no ambos.");
    const limite = parseInt(params.limit, 10);
    const limit = Number.isFinite(limite) && limite > 0 ? Math.min(limite, 100) : 30;

    const todos = await this.mensajeria.listarMensajes(conversacion.id);
    const posicion = (id) => {
      const i = todos.findIndex((m) => m.id === id);
      if (i < 0) throw new ErrorChat(400, "CURSOR_INVALIDO", "El mensaje de referencia no existe en esta conversación.");
      return i;
    };

    let inicio; let fin;
    if (despues) {
      inicio = posicion(despues) + 1;
      fin = Math.min(todos.length, inicio + limit);
    } else {
      fin = antes ? posicion(antes) : todos.length;
      inicio = Math.max(0, fin - limit);
    }
    const pagina = todos.slice(inicio, fin);

    const caja = await calcularCaja({
      repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, conversacion, mensajes: todos, idInstitucional: params.colaboradorId,
    });
    return {
      conversacion: {
        id: conversacion.id, estado: conversacion.estado, noLeidos: conversacion.noLeidos,
        caja: { habilitada: caja.habilitada, motivo: caja.motivo },
      },
      mensajes: pagina.map(mensajePublico),
      hayMasAntiguos: inicio > 0,
      hayMasNuevos: fin < todos.length,
      cursorAntes: pagina[0]?.id ?? null,
      cursorDespues: pagina[pagina.length - 1]?.id ?? null,
    };
  }
}
