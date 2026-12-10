/**
 * HU5: correo al colaborador responsable cuando se crea una alerta.
 * Reutiliza el servicio SMTP/simulado y la cola de reintentos de Notificaciones.
 */
import { correoNuevaAlertaColaborador } from "./plantillas.js";
import { enviarConReintentos } from "./cola-envio.js";

export const PATRON_ALERTA_CREADA = "alertas.alerta.creada";

export function crearConsumidorAlertaCreada({
  bus, servicioCorreo, resolverColaborador = async () => null, obtenerAspirante = async () => null,
  intentos = 3, esperaBaseMs = 200,
  urlSira = process.env.SIRA_URL_PUBLICA || "http://localhost:3000",
  registrar = (mensaje, error) => console.error(`[notificaciones] ${mensaje}`, error ?? ""),
}) {
  const procesados = new Map();
  const fallidos = [];
  const enCurso = new Set();

  async function manejar(evento) {
    const datos = evento?.datos;
    const eventId = evento?.eventId;
    if (!eventId || !datos?.alertaId || !datos?.aspiranteId || !datos?.motivo) {
      fallidos.push({ eventId: eventId ?? null, motivo: "EVENTO_INCOMPLETO" });
      registrar("evento de alerta incompleto; no se envió correo", evento);
      return { ok: false, motivo: "EVENTO_INCOMPLETO" };
    }
    if (procesados.has(eventId)) return { ok: true, duplicado: true, correoId: procesados.get(eventId).correoId };
    if (!datos.colaboradorId) {
      fallidos.push({ eventId, alertaId: datos.alertaId, motivo: "SIN_COLABORADOR_ASIGNADO" });
      return { ok: false, motivo: "SIN_COLABORADOR_ASIGNADO" };
    }

    // Reserva antes del primer await para evitar duplicados concurrentes.
    procesados.set(eventId, { correoId: null, pendiente: true });
    let colaborador;
    try {
      colaborador = await resolverColaborador(String(datos.colaboradorId));
    } catch (error) {
      procesados.delete(eventId);
      fallidos.push({ eventId, alertaId: datos.alertaId, colaboradorId: datos.colaboradorId, motivo: error?.codigo || "DIRECTORIO_NO_DISPONIBLE" });
      registrar(`no se pudo consultar el correo del colaborador ${datos.colaboradorId}`, error);
      return { ok: false, motivo: "DIRECTORIO_NO_DISPONIBLE" };
    }
    if (!colaborador?.correoInstitucional) {
      procesados.delete(eventId);
      fallidos.push({ eventId, alertaId: datos.alertaId, colaboradorId: datos.colaboradorId, motivo: "SIN_CORREO" });
      registrar(`el colaborador ${datos.colaboradorId} no tiene correo institucional disponible`);
      return { ok: false, motivo: "SIN_CORREO" };
    }

    let aspirante = null;
    try { aspirante = await obtenerAspirante(String(datos.aspiranteId)); } catch { /* se envía con el ID si falla el detalle */ }
    const alerta = { ...datos, creadaEn: datos.creadaEn || evento.publicadoEn };
    const correo = correoNuevaAlertaColaborador(alerta, colaborador, aspirante, { urlSira });
    const resultado = await enviarConReintentos({ servicioCorreo, correo, intentos, esperaBaseMs });
    if (resultado.ok) {
      procesados.set(eventId, { correoId: resultado.id, pendiente: false });
      return { ok: true, correoId: resultado.id, intentos: resultado.intentos };
    }
    procesados.delete(eventId);
    fallidos.push({ eventId, alertaId: datos.alertaId, colaboradorId: datos.colaboradorId, motivo: resultado.error?.codigo || "ERROR_ENVIO", intentos: resultado.intentos });
    registrar(`no se pudo enviar el correo de la alerta ${datos.alertaId}`, resultado.error);
    return { ok: false, motivo: resultado.error?.codigo || "ERROR_ENVIO" };
  }

  const cancelar = bus.suscribir(PATRON_ALERTA_CREADA, (evento) => {
    const tarea = manejar(evento).catch((error) => registrar("falló el consumidor de alertas", error));
    enCurso.add(tarea);
    tarea.finally(() => enCurso.delete(tarea));
  });

  return {
    manejar, detener: cancelar,
    esperarPendientes: () => Promise.all([...enCurso]),
    procesados: () => [...procesados].map(([eventId, datos]) => ({ eventId, ...datos })),
    fallidos: () => fallidos.map((f) => ({ ...f })),
  };
}
