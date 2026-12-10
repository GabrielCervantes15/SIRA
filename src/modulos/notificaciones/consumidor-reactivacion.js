/**
 * Consumidor del bus: avisa por correo al colaborador cuando su cuenta es reactivada (HU7).
 * Escucha `colaboradores.reactivacion.confirmada`.
 *
 * Idempotente por eventId, reintenta fallos temporales con la cola compartida y no revierte
 * la reactivación si el correo falla.
 */
import { correoReactivacionColaborador } from "./plantillas.js";
import { enviarConReintentos } from "./cola-envio.js";

export const PATRON_REACTIVACION_CONFIRMADA = "colaboradores.reactivacion.confirmada";

export function crearConsumidorReactivacionConfirmada({
  bus,
  servicioCorreo,
  intentos = 3,
  esperaBaseMs = 200,
  urlSira = process.env.SIRA_URL_PUBLICA || "http://localhost:3000",
  registrar = (mensaje, error) => console.error(`[notificaciones] ${mensaje}`, error ?? ""),
}) {
  const procesados = new Map(); // eventId → { correoId }
  const fallidos = [];

  async function manejar(evento) {
    if (!evento?.eventId || !evento.colaboradorId) {
      fallidos.push({ eventId: evento?.eventId ?? null, motivo: "EVENTO_INCOMPLETO" });
      registrar("evento de reactivación incompleto, se descarta", evento);
      return;
    }
    if (procesados.has(evento.eventId)) return;
    if (!evento.correoInstitucional) {
      fallidos.push({ eventId: evento.eventId, colaboradorId: evento.colaboradorId, motivo: "SIN_CORREO" });
      registrar(`el colaborador ${evento.colaboradorId} no tiene correo; no se le avisó de la reactivación`);
      return;
    }
    procesados.set(evento.eventId, { correoId: null });
    const correo = correoReactivacionColaborador(evento, { urlSira });
    const resultado = await enviarConReintentos({ servicioCorreo, correo, intentos, esperaBaseMs });
    if (resultado.ok) {
      procesados.set(evento.eventId, { correoId: resultado.id });
      return;
    }
    procesados.delete(evento.eventId);
    fallidos.push({
      eventId: evento.eventId,
      colaboradorId: evento.colaboradorId,
      motivo: resultado.error?.codigo ?? "ERROR_ENVIO",
      intentos: resultado.intentos,
    });
    registrar(`no se pudo avisar de la reactivación a ${evento.colaboradorId}`, resultado.error);
  }

  const enCurso = new Set();
  const cancelar = bus.suscribir(PATRON_REACTIVACION_CONFIRMADA, (evento) => {
    const tarea = manejar(evento).catch((e) => registrar("falló el consumidor de reactivación", e));
    enCurso.add(tarea);
    tarea.finally(() => enCurso.delete(tarea));
  });

  return {
    manejar,
    detener: cancelar,
    esperarPendientes: () => Promise.all([...enCurso]),
    procesados: () => [...procesados].map(([eventId, datos]) => ({ eventId, ...datos })),
    fallidos: () => fallidos.map((f) => ({ ...f })),
  };
}
