/**
 * EQ-132 (HU4-6) · Estados de entrega que Meta informa por webhook.
 *
 * Meta manda `entry[].changes[].value.statuses[]` con `status` = sent | delivered | read | failed
 * (https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status).
 * Aquí solo se traduce ese formato al del proyecto; guardar el estado y publicar eventos es
 * trabajo del módulo de Mensajería. Así el conocimiento del formato de Meta queda en este módulo.
 */
import { ESTADOS_ENTREGA_WHATSAPP as E } from "./interfaz.js";

const ESTADO_POR_STATUS_META = Object.freeze({
  sent: E.ENVIADO,
  delivered: E.ENTREGADO,
  read: E.LEIDO,
  failed: E.FALLIDO,
});

const MOTIVO_FALLA_GENERICO = "WhatsApp no pudo entregar el mensaje.";

/** `sent|delivered|read|failed` (Meta) → estado del proyecto; null si no se reconoce (p. ej. `deleted`). */
export function estadoEntregaDesdeMeta(status) {
  return ESTADO_POR_STATUS_META[String(status ?? "").toLowerCase()] ?? null;
}

/** Motivo legible de un `failed`: usa el primer error del status; nunca queda vacío (FALLIDO exige motivo). */
function motivoDeFalla(status) {
  const error = Array.isArray(status.errors) ? status.errors[0] : null;
  const texto = error?.error_data?.details || error?.message || error?.title;
  const codigo = Number.isFinite(Number(error?.code)) ? ` (código ${Number(error.code)})` : "";
  return typeof texto === "string" && texto.trim() ? `${texto.trim()}${codigo}` : `${MOTIVO_FALLA_GENERICO}${codigo}`;
}

/**
 * Extrae los estados de entrega de un payload ya verificado (firma y estructura) por EQ-115.
 * Ignora lo que no sea un estado reconocible; no lanza por datos malformados.
 *
 * @param {Object} payload Cuerpo completo del webhook de Meta.
 * @returns {Array<{ whatsappMessageId: string, estadoEntrega: string, fechaActualizacion: string|null,
 *                   motivoFalla: string|null, destinatario: string|null }>}
 */
export function extraerEstadosEntrega(payload) {
  const estados = [];
  for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      for (const status of Array.isArray(change?.value?.statuses) ? change.value.statuses : []) {
        const estadoEntrega = estadoEntregaDesdeMeta(status?.status);
        const whatsappMessageId = typeof status?.id === "string" ? status.id.trim() : "";
        if (!estadoEntrega || !whatsappMessageId) continue;
        const segundos = Number(status.timestamp);
        estados.push({
          whatsappMessageId,
          estadoEntrega,
          fechaActualizacion: Number.isFinite(segundos) && segundos > 0 ? new Date(segundos * 1000).toISOString() : null,
          motivoFalla: estadoEntrega === E.FALLIDO ? motivoDeFalla(status) : null,
          destinatario: typeof status.recipient_id === "string" ? status.recipient_id : null,
        });
      }
    }
  }
  return estados;
}

/**
 * Arma un payload de estado con la forma de Meta. Lo usan las pruebas y el simulador de
 * WhatsApp para pasar por el mismo camino que un webhook real (sin red ni firma).
 */
export function crearPayloadEstadoMeta({ whatsappMessageId, estadoEntrega, telefono = "", fecha = new Date(), error = null }) {
  const status = Object.keys(ESTADO_POR_STATUS_META).find((clave) => ESTADO_POR_STATUS_META[clave] === estadoEntrega);
  if (!status) throw new TypeError(`estadoEntrega no soportado: ${estadoEntrega}`);
  const instante = fecha instanceof Date ? fecha : new Date(fecha);
  return {
    object: "whatsapp_business_account",
    entry: [{
      id: "simulado",
      changes: [{
        field: "messages",
        value: {
          messaging_product: "whatsapp",
          statuses: [{
            id: whatsappMessageId, status, timestamp: String(Math.floor(instante.getTime() / 1000)),
            recipient_id: String(telefono).replace(/^\+/, ""),
            ...(status === "failed" && error ? { errors: [error] } : {}),
          }],
        },
      }],
    }],
  };
}
