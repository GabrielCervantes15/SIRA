/**
 * HU5-4 (EQ-164) · Consumidor de los eventos de HU 4 que crean y atienden alertas.
 * Mismo patrón que el consumidor de resultados de HU 1 (EQ-87): escucha el bus, nunca lo deja
 * caer y es idempotente (aquí, por las llaves de deduplicación de EQ-163).
 *
 * Crea alertas (EQ-161 §3 y §10):
 * - `mensajeria.solicitud_humana_registrada` (EQ-136) → SOLICITUD_HUMANA, una por ciclo.
 * - `mensajeria.contingencia_bot_registrada` (contrato propuesto para EQ-137; ver el catálogo de
 *   eventos) → CONTINGENCIA_BOT, una por mensaje entrante. Si el mismo mensaje también pidió atención
 *   humana, queda una sola alerta con ambos motivos.
 *
 * Las marca como atendidas (EQ-161 §6, RN-HU5-14 y RN-HU5-15):
 * - `chat.conversacion.tomada` (EQ-135) → las de SOLICITUD_HUMANA de esa conversación.
 * - `mensajeria.estado_entrega_actualizado` (EQ-132) a ENVIADO o posterior de un mensaje del
 *   COLABORADOR → las de CONTINGENCIA_BOT e INACTIVIDAD del aspirante cuyo origen sea anterior a la
 *   respuesta. Un envío fallido no cuenta.
 */
import { randomUUID } from "node:crypto";
import { atenderAlerta, crearAlerta, ErrorAlerta } from "../dominio/alerta.js";

export const TIPO_SOLICITUD_HUMANA = "mensajeria.solicitud_humana_registrada";
export const TIPO_CONTINGENCIA_BOT = "mensajeria.contingencia_bot_registrada";
export const TIPO_CONVERSACION_TOMADA = "chat.conversacion.tomada";
export const TIPO_ESTADO_ENTREGA = "mensajeria.estado_entrega_actualizado";
export const TIPOS_CONSUMIDOS = Object.freeze([TIPO_SOLICITUD_HUMANA, TIPO_CONTINGENCIA_BOT, TIPO_CONVERSACION_TOMADA, TIPO_ESTADO_ENTREGA]);

const ESTADOS_CONFIRMADOS = new Set(["ENVIADO", "ENTREGADO", "LEIDO"]);

const omitido = (motivo) => ({ resultado: "OMITIDO", motivo });

/**
 * @param {{
 *   repositorio: object,
 *   reloj?: () => Date,
 *   generarId?: () => string,
 *   resolverDestino?: (aspiranteId: string, colaboradorIdEvento: string|null) => Promise<{ colaboradorId: string|null, campus: string|null } | null>,
 *   obtenerMensaje?: (conversacionId: string, mensajeId: string) => Promise<object|null>,
 *   alCrearAlerta?: (alerta: object) => Promise<void> | void,
 *   registrarError?: (mensaje: string, detalle?: any) => void,
 * }} dependencias
 *   `resolverDestino` devuelve el colaborador vigente (ID institucional) y el campus del aspirante;
 *   `obtenerMensaje` busca un mensaje de Mensajería para saber quién lo envió.
 */
export function crearConsumidorEventosHU4({
  repositorio,
  reloj = () => new Date(),
  generarId = randomUUID,
  resolverDestino = async (_aspiranteId, colaboradorId) => (colaboradorId ? { colaboradorId, campus: null } : null),
  obtenerMensaje = async () => null,
  alCrearAlerta = async () => {},
  registrarError = () => {},
}) {
  if (!repositorio?.registrar || !repositorio?.guardarTransicion) {
    throw new Error("crearConsumidorEventosHU4 requiere el repositorio de alertas.");
  }

  /** `ocurrioEn` no puede ser posterior al registro (un reloj desfasado no debe perder la alerta). */
  function momentos(ocurrioEnEvento) {
    const creadaEn = reloj();
    const ocurrio = new Date(ocurrioEnEvento ?? creadaEn);
    const ocurrioEn = Number.isNaN(ocurrio.getTime()) || ocurrio > creadaEn ? creadaEn : ocurrio;
    return { creadaEn, ocurrioEn };
  }

  async function crear(motivo, evento, extra) {
    const datos = evento?.datos;
    if (!datos?.aspiranteId || !datos?.mensajeId || !datos?.conversacionId) return omitido("evento sin aspirante, conversación o mensaje");
    const destino = await resolverDestino(String(datos.aspiranteId), datos.colaboradorId ?? null);
    if (!destino || (!destino.colaboradorId && !destino.campus)) return omitido("aspirante sin colaborador ni campus");
    let alerta;
    try {
      alerta = crearAlerta({
        id: generarId(), motivo, aspiranteId: datos.aspiranteId,
        colaboradorId: destino.colaboradorId, campus: destino.campus,
        conversacionId: datos.conversacionId, mensajeId: datos.mensajeId, eventoOrigenId: evento.eventId ?? null,
        ...momentos(datos.ocurrioEn), ...extra(datos),
      });
    } catch (error) {
      if (error instanceof ErrorAlerta) return omitido(error.message);
      throw error;
    }
    const { alerta: guardada, creada, combinada } = await repositorio.registrar(alerta);
    if (creada) {
      try { await alCrearAlerta(guardada); }
      catch (error) { registrarError(`[alertas] no se pudo notificar por correo la alerta ${guardada.id}`, error); }
    }
    return { resultado: creada ? "CREADA" : combinada ? "COMBINADA" : "DUPLICADA", alertaId: guardada.id };
  }

  /** Atiende las pendientes del aspirante que cumplan `aplica`; respeta lo que otro ya cambió. */
  async function atender(aspiranteId, aplica, { accion, por }) {
    const atendidas = [];
    for (const alerta of await repositorio.pendientesDeAspirante(String(aspiranteId))) {
      if (!aplica(alerta)) continue;
      try {
        await repositorio.guardarTransicion(atenderAlerta(alerta, { accion, por, en: reloj() }));
        atendidas.push(alerta.id);
      } catch (error) {
        if (error instanceof ErrorAlerta && error.codigo === "ALERTA_NO_PENDIENTE") continue;
        throw error;
      }
    }
    return { resultado: atendidas.length ? "ATENDIDAS" : "SIN_CAMBIOS", atendidas };
  }

  const manejadores = {
    [TIPO_SOLICITUD_HUMANA]: (evento) => crear("SOLICITUD_HUMANA", evento, (d) => {
      if (!d.cicloId) throw new ErrorAlerta("DATOS_INVALIDOS", "Falta cicloId.");
      return { cicloId: d.cicloId, detalle: { expresion: d.expresion ?? null, origen: d.origen ?? null } };
    }),

    [TIPO_CONTINGENCIA_BOT]: (evento) => crear("CONTINGENCIA_BOT", evento, (d) => ({
      detalle: { puntuacion: typeof d.puntuacion === "number" ? d.puntuacion : null, pregunta: typeof d.texto === "string" ? d.texto.slice(0, 500) : null },
    })),

    async [TIPO_CONVERSACION_TOMADA](evento) {
      const d = evento?.datos;
      if (!d?.aspiranteId || !d?.actorId) return omitido("evento sin aspirante o colaborador");
      return atender(d.aspiranteId,
        (a) => a.motivo === "SOLICITUD_HUMANA" && (!a.conversacionId || a.conversacionId === d.conversacionId),
        { accion: "TOMAR_CONVERSACION", por: String(d.actorId) });
    },

    async [TIPO_ESTADO_ENTREGA](evento) {
      const d = evento?.datos;
      if (!d?.aspiranteId || !ESTADOS_CONFIRMADOS.has(d.estadoNuevo)) return omitido("no es un envío confirmado");
      if (ESTADOS_CONFIRMADOS.has(d.estadoAnterior)) return omitido("el envío ya estaba confirmado");
      const mensaje = await obtenerMensaje(d.conversacionId, d.mensajeId);
      if (!mensaje || mensaje.remitenteTipo !== "COLABORADOR") return omitido("no es una respuesta del colaborador");
      const enviadoEn = Date.parse(mensaje.fechaEnvio ?? d.fecha ?? "");
      return atender(d.aspiranteId,
        (a) => (a.motivo === "CONTINGENCIA_BOT" || a.motivo === "INACTIVIDAD") && !(enviadoEn < Date.parse(a.ocurrioEn)),
        { accion: "RESPUESTA_ENVIADA", por: String(mensaje.remitenteId ?? d.colaboradorId ?? "COLABORADOR") });
    },
  };

  return {
    /** Procesa un evento y devuelve qué hizo (útil en pruebas). Lanza si el almacenamiento falla. */
    async procesar(tipo, evento) {
      const manejador = manejadores[tipo];
      return manejador ? manejador(evento) : omitido(`tipo no consumido: ${tipo}`);
    },
    /** Para `bus.suscribir`: nunca deja caer el bus. */
    manejadorPara(tipo) {
      return async (evento) => {
        try {
          return await manejadores[tipo](evento);
        } catch (error) {
          registrarError(`[alertas] no se pudo procesar ${tipo} (${evento?.eventId ?? "sin eventId"}): ${error.message}`, error);
          return { resultado: "ERROR", motivo: error.message };
        }
      };
    },
  };
}
