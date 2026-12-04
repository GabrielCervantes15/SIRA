/**
 * HU5-3 (EQ-163) · Modelo de una alerta de HU 5.
 *
 * Reglas de docs/EQ-161_HU5-1_definicion_funcional.md (EQ-161):
 * - Tres motivos con prioridad fija: solicitud humana (1), contingencia del bot (2), inactividad (3).
 * - Cuatro estados: PENDIENTE → ATENDIDA | DESCARTADA | CERRADA_AUTOMATICAMENTE (finales, no se reabren).
 * - Se guardan por separado el momento de origen (`ocurrioEn`) y el de registro (`creadaEn`).
 * - Deduplicación por llaves funcionales: ciclo de solicitud humana, mensaje entrante (contingencia)
 *   y episodio de inactividad. Si dos orígenes comparten la llave del mismo mensaje entrante, se
 *   combinan en una sola alerta (solicitud humana + contingencia, RN-HU5-06).
 *
 * Todo es puro: las funciones devuelven una alerta nueva y nunca modifican la recibida.
 */

export const MOTIVOS = Object.freeze({
  SOLICITUD_HUMANA: Object.freeze({ prioridad: 1, texto: "Solicitud de atención humana", accionAtencion: "TOMAR_CONVERSACION" }),
  CONTINGENCIA_BOT: Object.freeze({ prioridad: 2, texto: "El asistente no encontró una respuesta confiable", accionAtencion: "RESPUESTA_ENVIADA" }),
  INACTIVIDAD: Object.freeze({ prioridad: 3, texto: "Sin mensajes del aspirante en 7 días", accionAtencion: "RESPUESTA_ENVIADA" }),
});

export const ESTADOS_ALERTA = Object.freeze(["PENDIENTE", "ATENDIDA", "DESCARTADA", "CERRADA_AUTOMATICAMENTE"]);
export const ACCIONES_ATENCION = Object.freeze(["TOMAR_CONVERSACION", "RESPUESTA_ENVIADA"]);
export const CAUSAS_CIERRE = Object.freeze({ ACEPTADA: "SOLICITUD_ACEPTADA", RECHAZADA: "SOLICITUD_RECHAZADA" });
/** RN-HU5-07: siete días naturales = 168 horas desde el último mensaje entrante. */
export const UMBRAL_INACTIVIDAD_MS = 7 * 24 * 60 * 60 * 1000;

export class ErrorAlerta extends Error {
  constructor(codigo, mensaje, status = 400) {
    super(mensaje);
    this.name = "ErrorAlerta";
    this.codigo = codigo;
    this.status = status;
  }
}

const texto = (valor) => (typeof valor === "string" ? valor.trim() : "");
const requerido = (valor, campo) => {
  const limpio = texto(valor);
  if (!limpio) throw new ErrorAlerta("DATOS_INVALIDOS", `Falta ${campo}.`);
  if (limpio.length > 200) throw new ErrorAlerta("DATOS_INVALIDOS", `${campo} es demasiado largo.`);
  return limpio;
};
const opcional = (valor, campo) => (valor === undefined || valor === null || valor === "" ? null : requerido(valor, campo));
function instante(valor, campo) {
  const fecha = valor instanceof Date ? valor : new Date(valor);
  if (valor === undefined || valor === null || valor === "" || Number.isNaN(fecha.getTime())) {
    throw new ErrorAlerta("DATOS_INVALIDOS", `${campo} no es una fecha válida.`);
  }
  return fecha.toISOString();
}

/** Llave del mensaje entrante: la comparten solicitud humana y contingencia del mismo mensaje. */
export const llaveMensaje = (mensajeId) => `MENSAJE:${requerido(mensajeId, "mensajeId")}`;

/**
 * Llaves de deduplicación según el motivo (EQ-161 §10).
 * - SOLICITUD_HUMANA: una por ciclo de la conversación (+ la del mensaje, para combinar con contingencia).
 * - CONTINGENCIA_BOT: una por mensaje entrante.
 * - INACTIVIDAD: una por episodio, identificado por el último mensaje entrante del aspirante.
 */
export function llavesDeduplicacion({ motivo, aspiranteId, conversacionId, cicloId, mensajeId, ultimoMensajeEntranteId }) {
  switch (motivo) {
    case "SOLICITUD_HUMANA": {
      const llaves = [`SOLICITUD_HUMANA:${requerido(conversacionId, "conversacionId")}:${requerido(cicloId, "cicloId")}`];
      if (mensajeId) llaves.push(llaveMensaje(mensajeId));
      return llaves;
    }
    case "CONTINGENCIA_BOT":
      return [llaveMensaje(mensajeId)];
    case "INACTIVIDAD":
      return [`INACTIVIDAD:${requerido(aspiranteId, "aspiranteId")}:${requerido(ultimoMensajeEntranteId, "ultimoMensajeEntranteId")}`];
    default:
      throw new ErrorAlerta("MOTIVO_INVALIDO", `Motivo de alerta no válido: ${motivo}.`);
  }
}

const entradaHistorial = (accion, en, extra = {}) => ({ accion, en, ...extra });

/**
 * Crea una alerta PENDIENTE validada.
 * @param {{ id: string, motivo: string, aspiranteId: string, colaboradorId?: string|null, campus?: string|null,
 *   conversacionId?: string|null, cicloId?: string|null, mensajeId?: string|null, ultimoMensajeEntranteId?: string|null,
 *   eventoOrigenId?: string|null, ocurrioEn: Date|string, creadaEn: Date|string, detalle?: object }} datos
 */
export function crearAlerta(datos = {}) {
  const motivo = datos.motivo;
  if (!MOTIVOS[motivo]) throw new ErrorAlerta("MOTIVO_INVALIDO", `Motivo de alerta no válido: ${motivo}.`);
  const colaboradorId = opcional(datos.colaboradorId, "colaboradorId");
  const campus = opcional(datos.campus, "campus");
  if (!colaboradorId && !campus) {
    throw new ErrorAlerta("DATOS_INVALIDOS", "Una alerta sin colaborador asignado necesita el campus de su bandeja (EQ-127).");
  }
  const detalle = datos.detalle ?? {};
  if (typeof detalle !== "object" || Array.isArray(detalle)) throw new ErrorAlerta("DATOS_INVALIDOS", "detalle debe ser un objeto.");
  const ocurrioEn = instante(datos.ocurrioEn, "ocurrioEn");
  const creadaEn = instante(datos.creadaEn, "creadaEn");
  if (Date.parse(ocurrioEn) > Date.parse(creadaEn)) {
    throw new ErrorAlerta("DATOS_INVALIDOS", "ocurrioEn no puede ser posterior a creadaEn.");
  }
  const referencias = {
    conversacionId: opcional(datos.conversacionId, "conversacionId"),
    cicloId: opcional(datos.cicloId, "cicloId"),
    mensajeId: opcional(datos.mensajeId, "mensajeId"),
    ultimoMensajeEntranteId: opcional(datos.ultimoMensajeEntranteId, "ultimoMensajeEntranteId"),
  };
  const aspiranteId = requerido(datos.aspiranteId, "aspiranteId");
  return {
    id: requerido(datos.id, "id"),
    motivo,
    motivosComplementarios: [],
    prioridad: MOTIVOS[motivo].prioridad,
    aspiranteId,
    colaboradorId,
    campus,
    ...referencias,
    llaves: llavesDeduplicacion({ motivo, aspiranteId, ...referencias }).sort(),
    eventoOrigenId: opcional(datos.eventoOrigenId, "eventoOrigenId"),
    ocurrioEn,
    creadaEn,
    estado: "PENDIENTE",
    atendidaEn: null, atendidaPor: null, accionAtencion: null,
    descartadaEn: null, descartadaPor: null,
    cerradaEn: null, causaCierre: null, eventoCierreId: null,
    detalle: { ...detalle },
    actualizadaEn: creadaEn,
    historial: [entradaHistorial("CREADA", creadaEn, { colaboradorId })],
  };
}

function exigirPendiente(alerta) {
  if (alerta.estado !== "PENDIENTE") {
    throw new ErrorAlerta("ALERTA_NO_PENDIENTE", `La alerta ya está ${alerta.estado.toLowerCase().replaceAll("_", " ")}.`, 409);
  }
}

/**
 * Une un nuevo origen a una alerta que ya comparte alguna llave (RN-HU5-06 y RN-HU5-19).
 * - Si la alerta ya no está pendiente, no cambia: la misma ocurrencia no reaparece.
 * - Un motivo nuevo de mayor prioridad pasa a principal; el anterior queda como complementario.
 * Devuelve `{ alerta, cambio }`; `cambio` es falso si el origen ya estaba registrado.
 */
export function combinarAlerta(existente, nueva, en) {
  if (existente.estado !== "PENDIENTE") return { alerta: existente, cambio: false };
  const motivos = new Set([existente.motivo, ...existente.motivosComplementarios, nueva.motivo]);
  const principal = [...motivos].sort((a, b) => MOTIVOS[a].prioridad - MOTIVOS[b].prioridad)[0];
  const llaves = [...new Set([...existente.llaves, ...nueva.llaves])].sort();
  const motivosComplementarios = [...motivos].filter((m) => m !== principal).sort((a, b) => MOTIVOS[a].prioridad - MOTIVOS[b].prioridad);
  const igual = principal === existente.motivo
    && motivosComplementarios.join() === existente.motivosComplementarios.join()
    && llaves.length === existente.llaves.length;
  if (igual) return { alerta: existente, cambio: false };
  const cuando = instante(en, "en");
  return {
    cambio: true,
    alerta: {
      ...existente,
      motivo: principal,
      prioridad: MOTIVOS[principal].prioridad,
      motivosComplementarios,
      llaves,
      conversacionId: existente.conversacionId ?? nueva.conversacionId,
      cicloId: existente.cicloId ?? nueva.cicloId,
      mensajeId: existente.mensajeId ?? nueva.mensajeId,
      detalle: { ...nueva.detalle, ...existente.detalle },
      actualizadaEn: cuando,
      historial: [...existente.historial, entradaHistorial("COMBINADA", cuando, { motivo: nueva.motivo, eventoOrigenId: nueva.eventoOrigenId })],
    },
  };
}

/** RN-HU5-14/15: solicitud humana se atiende al tomar la conversación; las demás, con la primera respuesta ENVIADA. */
export function atenderAlerta(alerta, { accion, por, en }) {
  exigirPendiente(alerta);
  if (!ACCIONES_ATENCION.includes(accion)) throw new ErrorAlerta("ACCION_NO_VALIDA", `Acción de atención no válida: ${accion}.`);
  const esperada = MOTIVOS[alerta.motivo].accionAtencion;
  if (accion !== esperada) {
    throw new ErrorAlerta("ACCION_NO_VALIDA", `Una alerta de «${MOTIVOS[alerta.motivo].texto}» se atiende con ${esperada}, no con ${accion}.`);
  }
  const cuando = instante(en, "en");
  const quien = requerido(por, "por");
  return {
    ...alerta, estado: "ATENDIDA", atendidaEn: cuando, atendidaPor: quien, accionAtencion: accion, actualizadaEn: cuando,
    historial: [...alerta.historial, entradaHistorial("ATENDIDA", cuando, { por: quien, accionAtencion: accion })],
  };
}

/** RN-HU5-16: descartar es explícito y distinto de atender. */
export function descartarAlerta(alerta, { por, en }) {
  exigirPendiente(alerta);
  const cuando = instante(en, "en");
  const quien = requerido(por, "por");
  return {
    ...alerta, estado: "DESCARTADA", descartadaEn: cuando, descartadaPor: quien, actualizadaEn: cuando,
    historial: [...alerta.historial, entradaHistorial("DESCARTADA", cuando, { por: quien })],
  };
}

/** RN-HU5-17: ACEPTADA o RECHAZADA cierran las pendientes; otros estados no. */
export function causaCierrePorEstado(estadoSolicitud) {
  return CAUSAS_CIERRE[estadoSolicitud] ?? null;
}

export function cerrarAlertaAutomaticamente(alerta, { causa, eventoId, en }) {
  exigirPendiente(alerta);
  if (!Object.values(CAUSAS_CIERRE).includes(causa)) throw new ErrorAlerta("DATOS_INVALIDOS", `Causa de cierre no válida: ${causa}.`);
  const cuando = instante(en, "en");
  const evento = opcional(eventoId, "eventoId");
  return {
    ...alerta, estado: "CERRADA_AUTOMATICAMENTE", cerradaEn: cuando, causaCierre: causa, eventoCierreId: evento, actualizadaEn: cuando,
    historial: [...alerta.historial, entradaHistorial("CERRADA_AUTOMATICAMENTE", cuando, { causa, eventoId: evento })],
  };
}

/** RN-HU5-18: la reasignación de HU 6 mueve la misma alerta pendiente al nuevo colaborador. */
export function transferirAlerta(alerta, { colaboradorNuevo, en, operacionId = null }) {
  exigirPendiente(alerta);
  const nuevo = requerido(colaboradorNuevo, "colaboradorNuevo");
  if (nuevo === alerta.colaboradorId) return alerta;
  const cuando = instante(en, "en");
  return {
    ...alerta, colaboradorId: nuevo, actualizadaEn: cuando,
    historial: [...alerta.historial, entradaHistorial("TRANSFERIDA", cuando, {
      colaboradorAnterior: alerta.colaboradorId, colaboradorNuevo: nuevo, operacionId: opcional(operacionId, "operacionId"),
    })],
  };
}

/** RN-HU5-11: prioridad (1 primero) y, dentro de cada prioridad, la más antigua primero. */
export function compararAlertas(a, b) {
  return a.prioridad - b.prioridad
    || Date.parse(a.creadaEn) - Date.parse(b.creadaEn)
    || String(a.id).localeCompare(String(b.id));
}

/** RN-HU5-07: ¿ya pasaron 168 h desde el último mensaje entrante? */
export function superaUmbralInactividad(ultimoMensajeEntranteEn, ahora) {
  if (!ultimoMensajeEntranteEn) return false;
  return Date.parse(instante(ahora, "ahora")) - Date.parse(instante(ultimoMensajeEntranteEn, "ultimoMensajeEntranteEn")) >= UMBRAL_INACTIVIDAD_MS;
}
