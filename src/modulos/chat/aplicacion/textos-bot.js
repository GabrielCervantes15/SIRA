/**
 * HU4-11 / EQ-137 · Textos que el bot envía al aspirante y clasificadores de respuestas cortas.
 *
 * Textos APROBADOS por Nomar (EQ-127 §4.8 y §4.11): ACLARACION_SOLICITUD y CONFIRMACION_DENTRO_DE_HORARIO (texto A).
 * Los textos B y C (fuera de horario, con o sin siguiente apertura) dependen del cálculo de HU9 y son de EQ-138:
 * se enchufan con `textoConfirmacionSolicitud` en `crearModuloChat`.
 * Texto PROVISIONAL (nadie lo ha aprobado todavía; revisar con el PO, igual que el umbral de EQ-154):
 * CONTINGENCIA. No promete tiempos ni disponibilidad (EQ-127 §4.9: la IA no simula que hay colaboradores disponibles).
 */
import { normalizarTexto } from "../../mensajeria/dominio/detector-solicitud-humana.js";

export const TEXTOS_BOT = Object.freeze({
  ACLARACION_SOLICITUD: "¿Quieres que un colaborador continúe la conversación contigo?",
  CONFIRMACION_DENTRO_DE_HORARIO: "Claro, ya registré tu solicitud para que un colaborador continúe la conversación contigo. Mientras tanto, también puedo ayudarte con preguntas frecuentes.",
  CONTINGENCIA: "No encontré una respuesta confiable a tu pregunta, así que la dejé registrada para que un colaborador la revise y te dé seguimiento.",
});

export const ORIGENES_BOT = Object.freeze({
  ACLARACION_SOLICITUD: "ACLARACION_SOLICITUD",
  CONFIRMACION_SOLICITUD: "CONFIRMACION_SOLICITUD",
  FAQ: "FAQ",
  CONTINGENCIA: "CONTINGENCIA",
});

/** Marca que deja un mensaje de tipo no soportado (EQ-131): el bot no lo interpreta. */
export const PREFIJO_MENSAJE_NO_SOPORTADO = "[mensaje de tipo ";

const alternativas = (lista) => lista.map((x) => x.replace(/\s+/g, "\\s+")).join("|");
const solo = (lista) => new RegExp(`^(?:(?:${alternativas(lista)})\\s*)+$`);

/** Saludos, agradecimientos, despedidas y monosílabos («sí», «no»): no son una pregunta, no generan contingencia ni alerta. */
const CORTESIA = solo([
  "hola", "holi", "buenas", "buenos dias", "buen dia", "buenas tardes", "buenas noches", "saludos", "gracias", "muchas gracias",
  "mil gracias", "ok", "okay", "vale", "perfecto", "listo", "entendido", "enterado", "excelente", "genial", "adios", "hasta luego",
  "hasta pronto", "que tengas buen dia", "que tenga buen dia", "bye",
  // Monosílabos de conversación: sin una pregunta previa del bot no piden nada y no deben escalarse como «sin respuesta».
  "si", "no", "claro", "por favor", "de acuerdo", "correcto", "no gracias",
]);
const AFIRMATIVA = solo([
  "si", "claro", "por favor", "ok", "okay", "vale", "de acuerdo", "correcto", "afirmativo", "exacto", "quiero", "por supuesto",
  "adelante", "claro que si", "asi es",
]);
const NEGATIVA = solo(["no", "no gracias", "no quiero", "ahorita no", "negativo", "no por ahora", "no es necesario"]);

export const esMensajeDeCortesia = (texto) => CORTESIA.test(normalizarTexto(texto));

/** Respuesta a «¿Quieres que un colaborador continúe…?»: AFIRMATIVA, NEGATIVA u OTRA (cualquier otra cosa, que sigue el flujo normal). */
export function clasificarRespuestaAclaracion(texto) {
  const limpio = normalizarTexto(texto);
  if (!limpio) return "OTRA";
  if (AFIRMATIVA.test(limpio)) return "AFIRMATIVA";
  if (NEGATIVA.test(limpio)) return "NEGATIVA";
  return "OTRA";
}

export const esMensajeNoSoportado = (contenido) => String(contenido ?? "").startsWith(PREFIJO_MENSAJE_NO_SOPORTADO);
