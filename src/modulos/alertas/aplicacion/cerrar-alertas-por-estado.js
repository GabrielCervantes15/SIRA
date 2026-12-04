/**
 * HU5-6 (EQ-166) · Cierre automático de alertas cuando la solicitud llega a un estado final.
 *
 * Escucha `registro_escolar.solicitud.estado_cambiado`, el evento de Registro Escolar del
 * Sprint 1 (EQ-13 · BASE-8; hoy lo publica el adaptador simulado). Reglas de EQ-161 §8:
 * - ACEPTADA o RECHAZADA → las alertas PENDIENTES del aspirante pasan a CERRADA_AUTOMATICAMENTE,
 *   con la causa, la fecha y el eventId de origen. No se borran ni cuentan como atención o descarte.
 * - RECIBIDA, EN_REVISION y CONSTANCIA_RECHAZADA no cierran nada.
 * - Las alertas ya atendidas, descartadas o cerradas no se tocan.
 * - Idempotente: un evento repetido no hace nada la segunda vez.
 */
import { validarEventoEstadoCambiado, TIPO_ESTADO_CAMBIADO } from "../../registro-escolar/eventos.js";
import { causaCierrePorEstado, cerrarAlertaAutomaticamente, ErrorAlerta } from "../dominio/alerta.js";

export { TIPO_ESTADO_CAMBIADO };
const MAX_EVENTOS_RECORDADOS = 10_000;

/**
 * @param {{ repositorio: object, reloj?: () => Date, registrarError?: (mensaje: string, detalle?: any) => void }} dependencias
 */
export function crearCierreAlertasPorEstado({ repositorio, reloj = () => new Date(), registrarError = () => {} }) {
  if (!repositorio?.pendientesDeAspirante || !repositorio?.guardarTransicion) {
    throw new Error("crearCierreAlertasPorEstado requiere el repositorio de alertas.");
  }
  const procesados = new Set();

  function recordar(eventId) {
    procesados.add(eventId);
    if (procesados.size > MAX_EVENTOS_RECORDADOS) procesados.delete(procesados.values().next().value);
  }

  /**
   * @returns {Promise<{ aplicado: boolean, motivo?: string, cerradas: string[] }>}
   */
  async function procesar(evento) {
    const { valido, errores } = validarEventoEstadoCambiado(evento);
    if (!valido) return { aplicado: false, motivo: `evento inválido: ${errores.join(" ")}`, cerradas: [] };
    if (procesados.has(evento.eventId)) return { aplicado: false, motivo: "evento repetido", cerradas: [] };

    const { aspiranteId, estadoNuevo } = evento.datos;
    const causa = causaCierrePorEstado(estadoNuevo);
    if (!causa) {
      recordar(evento.eventId);
      return { aplicado: false, motivo: `el estado ${estadoNuevo} no es final`, cerradas: [] };
    }

    const cerradas = [];
    for (const alerta of await repositorio.pendientesDeAspirante(aspiranteId)) {
      try {
        const cerrada = cerrarAlertaAutomaticamente(alerta, { causa, eventoId: evento.eventId, en: reloj() });
        await repositorio.guardarTransicion(cerrada);
        cerradas.push(alerta.id);
      } catch (error) {
        // Otro proceso la atendió o descartó en ese momento: se respeta lo que ya pasó.
        if (error instanceof ErrorAlerta && error.codigo === "ALERTA_NO_PENDIENTE") continue;
        throw error;
      }
    }
    recordar(evento.eventId);
    return { aplicado: true, cerradas };
  }

  return {
    procesar,
    /** Manejador para `bus.suscribir(TIPO_ESTADO_CAMBIADO, ...)`: nunca deja caer el bus. */
    async manejar(evento) {
      try {
        return await procesar(evento);
      } catch (error) {
        registrarError(`[alertas] no se pudieron cerrar las alertas de ${evento?.datos?.aspiranteId}: ${error.message}`, error);
        return { aplicado: false, motivo: error.message, cerradas: [] };
      }
    },
  };
}
