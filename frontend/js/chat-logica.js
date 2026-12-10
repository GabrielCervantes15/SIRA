/**
 * HU4-15/16/17 (EQ-141, EQ-142, EQ-143) · Lógica sin DOM de la pantalla del chat (se prueba en Node).
 * Formatos en hora de Sonora (BASE-17), estados de conversación y de entrega, origen de cada mensaje,
 * fusión de páginas y eventos en vivo, y qué permite la caja de texto en cada estado.
 */
import { etiquetaDia, formatearHora, iniciales } from "./simulador-logica.js";

export { etiquetaDia, formatearHora, iniciales };
export const ZONA_HORARIA = "America/Hermosillo";
export const TAMANO_LISTA = 20;
export const TAMANO_HISTORIAL = 30;
export const LONGITUD_MAXIMA = 4096;

/**
 * Coordina cargas de la lista del chat. Si llega una búsqueda/filtro nuevo mientras
 * hay una petición en curso, conserva una única recarga para ejecutar los parámetros
 * más recientes al terminar la petición actual. Evita que el debounce pierda búsquedas.
 */
export function crearControlCargaLista() {
  let enCurso = false;
  let recargaPendiente = false;
  return {
    iniciar(reiniciar = false) {
      if (enCurso) {
        if (reiniciar) recargaPendiente = true;
        return false;
      }
      enCurso = true;
      return true;
    },
    terminar() {
      enCurso = false;
      const debeRecargar = recargaPendiente;
      recargaPendiente = false;
      return debeRecargar;
    },
  };
}

export const ESTADOS_CONVERSACION = Object.freeze({
  ACTIVA: { texto: "IA activa", tono: "activa" },
  PENDIENTE_ASESOR: { texto: "Pide un asesor", tono: "pendiente" },
  EN_ATENCION_HUMANA: { texto: "En atención humana", tono: "humana" },
  CERRADA: { texto: "Cerrada", tono: "cerrada" },
});

/** Filtros de la lista (EQ-133 acepta estado y soloNoLeidos). */
export const FILTROS = Object.freeze([
  { id: "todas", texto: "Todas", parametros: {} },
  { id: "no-leidas", texto: "No leídas", parametros: { soloNoLeidos: "true" } },
  { id: "pendientes", texto: "Piden asesor", parametros: { estado: "PENDIENTE_ASESOR" } },
  { id: "humana", texto: "En atención", parametros: { estado: "EN_ATENCION_HUMANA" } },
]);

/** Origen de cada mensaje: quién lo escribió y de qué lado va (el colaborador ve al aspirante a la izquierda). */
const ORIGENES = Object.freeze({
  ASPIRANTE: { texto: "Aspirante", lado: "aspirante", icono: null },
  BOT_IA: { texto: "Asistente IA", lado: "sira", icono: "bot" },
  COLABORADOR: { texto: "Asesor", lado: "sira", icono: "asesor" },
  SISTEMA: { texto: "Mensaje automático", lado: "sira", icono: "sistema" },
});

const ENTREGA = Object.freeze({
  PENDIENTE: { texto: "Enviando", icono: "🕓", orden: 0 },
  ENVIADO: { texto: "Enviado", icono: "✓", orden: 1 },
  ENTREGADO: { texto: "Entregado", icono: "✓✓", orden: 2 },
  LEIDO: { texto: "Leído", icono: "✓✓", orden: 3 },
  FALLIDO: { texto: "No se entregó", icono: "!", orden: 4 },
});

const formato = (opciones) => new Intl.DateTimeFormat("es-MX", { timeZone: ZONA_HORARIA, ...opciones });

/** Hora corta de la lista: hora si es hoy, «Ayer», el día de la semana o la fecha (como el Figma). */
export function horaLista(iso, ahoraIso = new Date().toISOString()) {
  if (!iso) return "";
  const dia = etiquetaDia(iso, ahoraIso);
  if (dia === "Hoy") return formatearHora(iso);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(dia)) return formato({ day: "2-digit", month: "2-digit" }).format(new Date(iso));
  return dia;
}

export function presentarConversacion(c, ahoraIso) {
  const ultimo = c.ultimoMensaje;
  let vistaPrevia = ultimo?.contenido ?? "Sin mensajes";
  if (ultimo && ultimo.direccion === "SALIENTE") vistaPrevia = `${ORIGENES[ultimo.remitenteTipo]?.texto ?? "SIRA"}: ${vistaPrevia}`;
  return {
    id: c.id,
    nombre: c.aspirante?.nombre ?? "Aspirante",
    iniciales: iniciales(c.aspirante?.nombre),
    detalle: [c.aspirante?.carrera, c.aspirante?.preparatoria].filter(Boolean).join(" · "),
    vistaPrevia,
    hora: horaLista(c.fechaUltimaActividad ?? ultimo?.fecha, ahoraIso),
    noLeidos: Number(c.noLeidos) > 0 ? (c.noLeidos > 99 ? "99+" : String(c.noLeidos)) : "",
    estado: ESTADOS_CONVERSACION[c.estado] ?? { texto: c.estado ?? "", tono: "" },
    semaforo: String(c.aspirante?.semaforo ?? "").toLowerCase(),
  };
}

export function presentarMensaje(m) {
  const origen = ORIGENES[m.remitenteTipo] ?? { texto: m.remitenteTipo ?? "SIRA", lado: m.direccion === "ENTRANTE" ? "aspirante" : "sira", icono: "sistema" };
  const entrega = m.direccion === "SALIENTE" ? { estado: m.estadoEntrega, ...(ENTREGA[m.estadoEntrega] ?? { texto: m.estadoEntrega ?? "", icono: "" }) } : null;
  return {
    lado: origen.lado,
    origen: origen.texto,
    icono: origen.icono,
    hora: formatearHora(m.fecha),
    entrega,
    leido: m.estadoEntrega === "LEIDO",
    fallido: m.estadoEntrega === "FALLIDO",
  };
}

/** Une páginas e historiales sin duplicar (por id) y en orden cronológico. */
export function fusionarMensajes(actuales, nuevos) {
  const porId = new Map(actuales.map((m) => [m.id, m]));
  for (const m of nuevos) porId.set(m.id, { ...porId.get(m.id), ...m });
  return [...porId.values()].sort((a, b) => new Date(a.fecha) - new Date(b.fecha) || String(a.id).localeCompare(String(b.id)));
}

/** Aplica un `estado.entrega` del SSE: WhatsApp no retrocede (EQ-132) y FALLIDO es final. */
export function aplicarEstadoEntrega(mensajes, { mensajeId, estadoNuevo, motivoFalla }) {
  return mensajes.map((m) => {
    if (m.id !== mensajeId) return m;
    if (m.estadoEntrega === "FALLIDO") return m;
    if (estadoNuevo !== "FALLIDO" && (ENTREGA[estadoNuevo]?.orden ?? -1) <= (ENTREGA[m.estadoEntrega]?.orden ?? -1)) return m;
    return { ...m, estadoEntrega: estadoNuevo, motivoFalla: motivoFalla ?? m.motivoFalla ?? null };
  });
}

/** Agrupa por día para los separadores (Hoy, Ayer…). */
export function agruparPorDia(mensajes, ahoraIso) {
  const grupos = [];
  for (const m of mensajes) {
    const etiqueta = etiquetaDia(m.fecha, ahoraIso);
    if (grupos.at(-1)?.etiqueta !== etiqueta) grupos.push({ etiqueta, mensajes: [] });
    grupos.at(-1).mensajes.push(m);
  }
  return grupos;
}

/**
 * Qué muestra la caja de texto (EQ-142) según la conversación y `GET …/caja` (EQ-134).
 * @returns {{ editable: boolean, aviso: string|null, banda: {tono: string, texto: string}|null, accion: "tomar"|"devolver"|null }}
 */
export function estadoCaja(conversacion, caja) {
  const estado = caja?.estadoConversacion ?? conversacion?.estado;
  const editable = Boolean(caja?.caja?.habilitada);
  let aviso = editable ? null : (caja?.caja?.mensaje ?? "Cargando el estado de la conversación…");
  if (!editable && caja?.ventanaAtencion && caja.ventanaAtencion.abierta === false && caja.caja?.motivo === "VENTANA_CERRADA") {
    aviso = caja.caja.mensaje;
  }
  if (estado === "EN_ATENCION_HUMANA") {
    return { editable, aviso, accion: "devolver", banda: { tono: "humana", texto: "IA pausada · Tú atiendes esta conversación. La IA no responderá hasta que la devuelvas." } };
  }
  if (estado === "PENDIENTE_ASESOR") {
    return { editable, aviso, accion: "tomar", banda: { tono: "pendiente", texto: "El aspirante pidió hablar con un asesor. Toma la conversación para pausar la IA." } };
  }
  if (estado === "CERRADA") return { editable: false, aviso: "Esta conversación está cerrada.", accion: null, banda: null };
  return { editable, aviso, accion: "tomar", banda: { tono: "activa", texto: "Respuestas automáticas activas · La IA puede responder fuera del horario de atención." } };
}

export function validarMensaje(texto) {
  const limpio = String(texto ?? "");
  if (!limpio.trim()) return "Escribe un mensaje.";
  if (limpio.length > LONGITUD_MAXIMA) return `El mensaje no puede pasar de ${LONGITUD_MAXIMA} caracteres.`;
  return null;
}

/** Errores del envío (EQ-134/135) en palabras del colaborador. */
export function mensajeErrorEnvio(error) {
  const textos = {
    VENTANA_CERRADA: "Pasaron más de 24 h desde el último mensaje del aspirante: WhatsApp solo permite enviar una plantilla aprobada.",
    CAJA_BLOQUEADA: "Otra persona tiene el control de esta conversación.",
    WHATSAPP_NO_DISPONIBLE: "WhatsApp no está disponible. El mensaje no se envió; inténtalo de nuevo.",
    TELEFONO_INVALIDO: "El aspirante no tiene un teléfono válido para WhatsApp.",
  };
  return textos[error?.codigo] ?? error?.message ?? "No se pudo enviar el mensaje.";
}

/** URL del chat para un aspirante (EQ-143) y del expediente desde el chat. */
export const urlChat = (aspiranteId) => `/app/chat.html${aspiranteId ? `?aspirante=${encodeURIComponent(aspiranteId)}` : ""}`;
export const urlExpediente = (aspiranteId) => `/app?aspirante=${encodeURIComponent(aspiranteId)}`;
