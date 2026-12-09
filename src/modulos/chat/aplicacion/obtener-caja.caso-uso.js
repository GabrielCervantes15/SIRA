/**
 * HU4-8 / EQ-134 · GET /conversaciones/:id/caja: ¿puede el colaborador escribir ahora?
 * El frontend solo representa este resultado; el envío del asesor (EQ-135) vuelve a evaluar la misma regla.
 * `ventanaAtencion` es informativa (24 h desde el último mensaje del aspirante, EQ-132) y no cambia `habilitada`.
 */
import { cargarConversacionAutorizada } from "./cartera.js";
import { calcularCaja, ventanaDe } from "./caja.js";

export class ObtenerCajaCasoUso {
  constructor({ repositorioMensajeria, repositorioMonitoreo, reloj }) {
    if (!repositorioMensajeria) throw new Error("Se requiere repositorioMensajeria.");
    if (!repositorioMonitoreo) throw new Error("Se requiere repositorioMonitoreo.");
    this.mensajeria = repositorioMensajeria;
    this.monitoreo = repositorioMonitoreo;
    this.reloj = reloj || (() => new Date());
  }

  /** @param {{ colaboradorId: string, conversacionId: string, rol?: string }} params */
  async ejecutar({ colaboradorId, conversacionId, rol }) {
    const { conversacion } = await cargarConversacionAutorizada({
      repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, idInstitucional: colaboradorId, conversacionId,
    });
    const mensajes = await this.mensajeria.listarMensajes(conversacion.id);
    const caja = await calcularCaja({
      repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, conversacion, mensajes, idInstitucional: colaboradorId, rol,
    });
    return {
      conversacionId: conversacion.id,
      estadoConversacion: conversacion.estado,
      caja: { habilitada: caja.habilitada, motivo: caja.motivo, mensaje: caja.mensaje },
      ventanaAtencion: ventanaDe(mensajes, this.reloj()),
    };
  }
}
