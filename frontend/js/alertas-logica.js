/**
 * HU5-9 (EQ-169) · Lógica pura del panel de alertas (sin DOM), para poder probarla con node --test.
 * Textos y orden del prototipo EQ-162 y de docs/EQ-161_HU5-1_definicion_funcional.md.
 */

export const TEXTO_SIN_ALERTAS = "No tienes alertas pendientes.";
export const TEXTO_ERROR_ALERTAS = "No pudimos cargar las alertas.";
export const TEXTO_AYUDA_ALERTAS = "Pulsa una alerta para quitarla de pendientes y abrir el chat. Se guardará como descartada en el historial; esto no significa que la conversación ya esté atendida.";

/**
 * Acción principal de una tarjeta: descarta la alerta de la bandeja y abre el chat.
 * El descarte se registra en el historial, pero no toma la conversación ni pausa la IA.
 * Si otro flujo ya la atendió o descartó (409), solo refresca la bandeja y continúa.
 */
export async function ejecutarAccionPrincipalAlerta(alerta, { descartar, quitarLocalmente = () => {}, refrescar, abrirConversacion }) {
  const alertaId = alerta?.id;
  const aspiranteId = alerta?.aspirante?.id;
  if (!alertaId) throw new Error("La alerta no contiene un identificador válido.");
  if (!aspiranteId) throw new Error("La alerta no contiene un aspirante válido.");
  if (typeof descartar !== "function") throw new Error("No está disponible la acción para quitar la alerta.");
  if (typeof refrescar !== "function" || typeof abrirConversacion !== "function") {
    throw new Error("No están disponibles las acciones para actualizar la bandeja y abrir el chat.");
  }

  try {
    await descartar(alertaId);
    quitarLocalmente(alertaId);
  } catch (error) {
    // Puede haberse atendido o descartado por otra vía mientras la tarjeta estaba abierta.
    if (error?.estado !== 409) throw error;
    quitarLocalmente(alertaId);
  }
  await refrescar();
  return abrirConversacion(aspiranteId);
}

/** Cada cuánto se consulta el servidor mientras no exista el canal SSE (BASE-15: sondeo de respaldo). */
export const INTERVALO_SONDEO_MS = 20_000;
/** Cada cuánto se recalcula «Hace …» sin pedir nada al servidor. */
export const INTERVALO_TIEMPO_MS = 60_000;

const FRASES = {
  SOLICITUD_HUMANA: "solicitó comunicarse con un colaborador.",
  CONTINGENCIA_BOT: "realizó una consulta que el asistente no pudo responder.",
  INACTIVIDAD: "lleva siete días sin enviar mensajes.",
};
const FRASES_COMPLEMENTARIAS = {
  SOLICITUD_HUMANA: "También pidió hablar con un colaborador.",
  CONTINGENCIA_BOT: "El asistente tampoco pudo responder su consulta.",
  INACTIVIDAD: "Además lleva siete días sin escribir.",
};

/** «4 pendientes», «1 pendiente», «Sin pendientes». */
export function textoContador(pendientes) {
  const n = Number.isInteger(pendientes) && pendientes > 0 ? pendientes : 0;
  if (n === 0) return "Sin pendientes";
  return `${n} ${n === 1 ? "pendiente" : "pendientes"}`;
}

/**
 * Partes del texto de una tarjeta: el nombre (en negritas) y la frase según el motivo.
 * @returns {{ nombre: string, frase: string, complementos: string[] }}
 */
export function textoAlerta(alerta) {
  const nombre = alerta?.aspirante?.nombreCompleto?.trim() || "Aspirante";
  const frase = FRASES[alerta?.motivo] ?? (alerta?.motivoTexto ? `— ${alerta.motivoTexto}` : "requiere atención.");
  const complementos = (alerta?.motivosComplementarios ?? [])
    .map((m) => FRASES_COMPLEMENTARIAS[m?.motivo])
    .filter(Boolean);
  return { nombre, frase, complementos };
}

/** Igual que el servidor (EQ-167): «Hace un momento», «Hace 5 minutos», «Hace 1 hora», «Hace 3 días». */
export function tiempoRelativo(desde, ahora = new Date()) {
  const ms = Math.max(0, new Date(ahora).getTime() - new Date(desde).getTime());
  if (!Number.isFinite(ms)) return "";
  const minutos = Math.floor(ms / 60_000);
  if (minutos < 1) return "Hace un momento";
  if (minutos < 60) return `Hace ${minutos} ${minutos === 1 ? "minuto" : "minutos"}`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `Hace ${horas} ${horas === 1 ? "hora" : "horas"}`;
  const dias = Math.floor(horas / 24);
  return `Hace ${dias} ${dias === 1 ? "día" : "días"}`;
}

/** Ids que aparecen en `nuevas` y no estaban en `anteriores` (para resaltarlas un momento). */
export function idsNuevos(anteriores, nuevas) {
  if (!anteriores) return new Set();
  const antes = new Set(anteriores.map((a) => a.id));
  return new Set(nuevas.filter((a) => !antes.has(a.id)).map((a) => a.id));
}

/** Nota bajo la lista cuando hay más pendientes de las que se muestran. */
export function textoMasPendientes(mostradas, total) {
  return total > mostradas ? `Mostrando ${mostradas} de ${total} alertas.` : "";
}

/** EQ-170: opciones del menú de cada alerta, en este orden. */
export const OPCIONES_MENU_ALERTA = Object.freeze([
  Object.freeze({ accion: "conversacion", texto: "Abrir conversación" }),
  Object.freeze({ accion: "expediente", texto: "Ver expediente" }),
  Object.freeze({ accion: "descartar", texto: "Descartar alerta", peligro: true }),
]);

/** Texto del diálogo de confirmación (RN-HU5-16: descartar es definitivo y explícito). */
export function textoConfirmacionDescarte(nombre) {
  return `¿Descartar la alerta de ${nombre || "este aspirante"}? No volverá a aparecer, aunque siga sin responder, y quedará registrada en su historial.`;
}

/** Mensaje cuando el servidor no permite descartar. */
export function mensajeErrorDescarte(error) {
  if (error?.estado === 403) return "No tienes permiso para quitar esta alerta.";
  if (error?.estado === 409) return "Esta alerta ya fue atendida o descartada.";
  if (error?.estado === 404) return "La alerta ya no está en tu cartera.";
  return "No se pudo descartar la alerta. Inténtalo de nuevo.";
}
