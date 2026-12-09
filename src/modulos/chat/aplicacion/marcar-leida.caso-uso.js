/**
 * HU4-7 / EQ-133 · Marcar una conversación como leída (noLeidos = 0).
 * Es idempotente. Publica `chat.conversacion.leida` solo cuando de verdad había no leídos, para que
 * otras pestañas del mismo colaborador (canal SSE de HU4-13) actualicen su contador.
 * No cambia la última actividad ni los estados de entrega: leer no es actividad del aspirante.
 */
import { randomUUID } from "node:crypto";
import { cargarConversacionAutorizada, conversacionesDeCartera, sumarNoLeidos } from "./cartera.js";

export const EVENTO_CONVERSACION_LEIDA = "chat.conversacion.leida";

export class MarcarLeidaCasoUso {
  constructor({ repositorioMensajeria, repositorioMonitoreo, bus, reloj }) {
    if (!repositorioMensajeria) throw new Error("Se requiere repositorioMensajeria.");
    if (!repositorioMonitoreo) throw new Error("Se requiere repositorioMonitoreo.");
    this.mensajeria = repositorioMensajeria;
    this.monitoreo = repositorioMonitoreo;
    this.bus = bus;
    this.reloj = reloj || (() => new Date());
  }

  /** @param {{ colaboradorId: string, conversacionId: string }} params */
  async ejecutar({ colaboradorId, conversacionId }) {
    const { conversacion, aspirante } = await cargarConversacionAutorizada({
      repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo,
      idInstitucional: colaboradorId, conversacionId,
    });
    const habiaNoLeidos = conversacion.noLeidos;
    const actualizada = habiaNoLeidos > 0 ? await this.mensajeria.marcarLeida(conversacion.id) : conversacion;

    if (habiaNoLeidos > 0 && this.bus) {
      await this.bus.publicar(EVENTO_CONVERSACION_LEIDA, {
        eventId: randomUUID(), tipo: EVENTO_CONVERSACION_LEIDA, version: 1, publicadoEn: this.reloj().toISOString(),
        datos: {
          conversacionId: conversacion.id, aspiranteId: conversacion.aspiranteId,
          colaboradorId: aspirante.colaboradorId, leidosPor: String(colaboradorId), noLeidosAntes: habiaNoLeidos,
        },
      }).catch(() => {});
    }

    // Total de la cartera después de marcar, para refrescar el ícono global sin otra consulta.
    const totalNoLeidos = sumarNoLeidos(await conversacionesDeCartera({
      repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, idInstitucional: colaboradorId,
    }));
    return { conversacion: { id: actualizada.id, noLeidos: actualizada.noLeidos }, totalNoLeidos };
  }
}
