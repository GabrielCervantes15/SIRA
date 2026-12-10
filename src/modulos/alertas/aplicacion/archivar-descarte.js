/**
 * HU5-8 (EQ-168) · Archivado del descarte en la línea de tiempo del expediente (HU 3).
 *
 * Reglas (EQ-161 §7 y BASE-12 HU5-C04):
 * - Descartar es definitivo: la alerta queda DESCARTADA y su llave impide que la misma ocurrencia
 *   reaparezca (reentrega del bus u otra ejecución de la tarea de inactividad), aunque el aspirante
 *   siga sin escribir. Solo un episodio nuevo (otro mensaje entrante y 7 días más) genera otra.
 * - El descarte se registra en el historial del aspirante como ALERTA_DESCARTADA, con quién,
 *   cuándo, el motivo y la alerta. La alerta no se borra.
 * - Si el registro en el historial falla, el descarte ya quedó guardado: se informa el error y no
 *   se deshace (el historial es un reflejo; la alerta es la fuente).
 */
import { MOTIVOS } from "../dominio/alerta.js";

export const TIPO_EVENTO_HISTORIAL_DESCARTE = "ALERTA_DESCARTADA";
export const TIPO_ALERTA_DESCARTADA = "alertas.alerta.descartada";

/** Evento de la línea de tiempo para una alerta ya descartada. */
export function actividadDescarte(alerta) {
  const motivos = [alerta.motivo, ...(alerta.motivosComplementarios ?? [])].map((m) => MOTIVOS[m]?.texto ?? m);
  return {
    aspiranteId: alerta.aspiranteId,
    tipoEvento: TIPO_EVENTO_HISTORIAL_DESCARTE,
    titulo: "Alerta descartada",
    detalle: `${motivos.join(" y ")}. No volverá a aparecer.`,
    autorTipo: "COLABORADOR",
    autorId: alerta.descartadaPor,
    fechaEvento: alerta.descartadaEn,
    metadatos: {
      alertaId: alerta.id,
      motivo: alerta.motivo,
      motivosComplementarios: [...(alerta.motivosComplementarios ?? [])],
      creadaEn: alerta.creadaEn,
      ocurrioEn: alerta.ocurrioEn,
      conversacionId: alerta.conversacionId ?? null,
    },
  };
}

/**
 * @param {{ registrarActividad: (evento: object) => Promise<unknown>, bus?: { publicar: Function },
 *   registrarError?: (mensaje: string, detalle?: any) => void }} dependencias
 * @returns {(alerta: object) => Promise<{ archivado: boolean }>}
 */
export function crearArchivadoDescarte({ registrarActividad, bus, registrarError = () => {} }) {
  if (typeof registrarActividad !== "function") throw new Error("crearArchivadoDescarte requiere registrarActividad.");
  return async function archivar(alerta) {
    if (alerta?.estado !== "DESCARTADA") return { archivado: false };
    let archivado = true;
    try {
      await registrarActividad(actividadDescarte(alerta));
    } catch (error) {
      archivado = false;
      registrarError(`[alertas] el descarte de ${alerta.id} no quedó en el historial de ${alerta.aspiranteId}: ${error.message}`, error);
    }
    // Para el canal en tiempo real (EQ-139) y otras pestañas del colaborador.
    try {
      await bus?.publicar?.(TIPO_ALERTA_DESCARTADA, {
        eventId: `${alerta.id}:descartada`, tipo: TIPO_ALERTA_DESCARTADA, version: 1, publicadoEn: alerta.descartadaEn,
        datos: {
          alertaId: alerta.id, aspiranteId: alerta.aspiranteId, colaboradorId: alerta.colaboradorId,
          motivo: alerta.motivo, descartadaPor: alerta.descartadaPor, descartadaEn: alerta.descartadaEn,
        },
      });
    } catch (error) {
      registrarError(`[alertas] no se publicó ${TIPO_ALERTA_DESCARTADA}: ${error.message}`, error);
    }
    return { archivado };
  };
}
