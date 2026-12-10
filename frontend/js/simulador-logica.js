/**
 * HU4-4 (EQ-130) · Lógica sin DOM del simulador de WhatsApp (se prueba en Node).
 * Las horas se muestran en la zona institucional (Sonora), como el resto de SIRA (BASE-17).
 */
export const ZONA_HORARIA = "America/Hermosillo";
export const LONGITUD_MAXIMA = 4096;

/** Mensajes de ejemplo para recorrer los escenarios de HU 4 (EQ-127 §6). */
export const ATAJOS = Object.freeze([
  { id: "solicitud", etiqueta: "Pedir una persona", texto: "Quiero hablar con una persona", ayuda: "Solicitud humana (CA-04): pasa a PENDIENTE_ASESOR y crea la alerta de HU 5." },
  { id: "ambigua", etiqueta: "Frase ambigua", texto: "Quiero hablar con alguien", ayuda: "El bot pide confirmar antes de registrar la solicitud (CA-11)." },
  { id: "negacion", etiqueta: "Negación", texto: "No quiero hablar con una persona", ayuda: "No es solicitud: la negación se respeta (CA-12)." },
  { id: "faq", etiqueta: "Pregunta frecuente", texto: "¿Qué documentos necesito?", ayuda: "El bot responde con el Centro de Conocimiento (HU 10)." },
  { id: "contingencia", etiqueta: "Pregunta sin respuesta", texto: "¿Tienen estacionamiento para bicicletas?", ayuda: "Sin coincidencia confiable: contingencia del bot (HU 5)." },
  { id: "html", etiqueta: "Texto con HTML", texto: "<b>hola</b> <img src=x onerror=alert(1)>", ayuda: "Debe verse como texto, sin ejecutar nada (EQ-145)." },
]);

export const ESTADOS_CONVERSACION = Object.freeze({
  ACTIVA: { texto: "Activa · responde la IA", tono: "activa" },
  PENDIENTE_ASESOR: { texto: "Esperando a un asesor", tono: "pendiente" },
  EN_ATENCION_HUMANA: { texto: "En atención humana", tono: "humana" },
  CERRADA: { texto: "Cerrada", tono: "cerrada" },
});

const ESTADOS_ENTREGA = Object.freeze({
  PENDIENTE: { texto: "Pendiente", icono: "🕓" },
  ENVIADO: { texto: "Enviado", icono: "✓" },
  ENTREGADO: { texto: "Entregado", icono: "✓✓" },
  LEIDO: { texto: "Leído", icono: "✓✓" },
  FALLIDO: { texto: "Falló", icono: "!" },
});
const ORDEN_ENTREGA = ["PENDIENTE", "ENVIADO", "ENTREGADO", "LEIDO"];

const fechaEnZona = (iso, opciones) => new Intl.DateTimeFormat("es-MX", { timeZone: ZONA_HORARIA, ...opciones }).format(new Date(iso));
const claveDia = (iso) => fechaEnZona(iso, { year: "numeric", month: "2-digit", day: "2-digit" });

export function formatearHora(iso) {
  return fechaEnZona(iso, { hour: "2-digit", minute: "2-digit", hour12: false });
}

/** «Hoy», «Ayer», el día de la semana (últimos 7 días) o la fecha, contra la hora del servidor. */
export function etiquetaDia(iso, ahoraIso) {
  const dia = claveDia(iso);
  if (dia === claveDia(ahoraIso)) return "Hoy";
  const ayer = new Date(new Date(ahoraIso).getTime() - 86_400_000).toISOString();
  if (dia === claveDia(ayer)) return "Ayer";
  const dias = (new Date(ahoraIso) - new Date(iso)) / 86_400_000;
  if (dias > 0 && dias < 7) {
    const nombre = fechaEnZona(iso, { weekday: "long" });
    return nombre.charAt(0).toUpperCase() + nombre.slice(1);
  }
  return fechaEnZona(iso, { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** Separa los mensajes por día, como en WhatsApp. */
export function agruparPorDia(mensajes, ahoraIso) {
  const grupos = [];
  for (const mensaje of mensajes) {
    const etiqueta = etiquetaDia(mensaje.fechaEnvio, ahoraIso);
    if (grupos.at(-1)?.etiqueta !== etiqueta) grupos.push({ etiqueta, mensajes: [] });
    grupos.at(-1).mensajes.push(mensaje);
  }
  return grupos;
}

/** En el teléfono del aspirante, lo suyo va a la derecha y lo de SIRA a la izquierda. */
export function presentarBurbuja(mensaje) {
  const propio = mensaje.direccion === "ENTRANTE";
  const autores = { BOT_IA: "Asistente virtual", COLABORADOR: "Asesor de admisiones", SISTEMA: "Admisiones" };
  return {
    lado: propio ? "propio" : "sira",
    autor: propio ? null : autores[mensaje.remitenteTipo] ?? "Admisiones",
    hora: formatearHora(mensaje.fechaEnvio),
    entrega: propio ? null : presentarEntrega(mensaje.estadoEntrega),
  };
}

export function presentarEntrega(estado) {
  const datos = ESTADOS_ENTREGA[estado] ?? { texto: estado ?? "Sin estado", icono: "" };
  return { estado, ...datos, leido: estado === "LEIDO", fallido: estado === "FALLIDO" };
}

/** ¿Tiene sentido ofrecer este estado? WhatsApp no retrocede (EQ-132) y FALLIDO es final. */
export function estadoDisponible(actual, siguiente) {
  if (actual === "FALLIDO" || actual === siguiente) return false;
  if (siguiente === "FALLIDO") return actual !== "LEIDO";
  return ORDEN_ENTREGA.indexOf(siguiente) > ORDEN_ENTREGA.indexOf(actual);
}

/** Salientes de SIRA a los que aún se les puede marcar «leído» (al abrir el chat en el teléfono). */
export function pendientesDeLeer(mensajes) {
  return mensajes.filter((m) => m.estadoSimulable && estadoDisponible(m.estadoEntrega, "LEIDO"));
}

export function validarTexto(texto) {
  const limpio = String(texto ?? "");
  if (!limpio.trim()) return "Escribe el mensaje del aspirante.";
  if (limpio.length > LONGITUD_MAXIMA) return `El mensaje no puede pasar de ${LONGITUD_MAXIMA} caracteres.`;
  return null;
}

export function iniciales(nombre) {
  const partes = String(nombre ?? "").trim().split(/\s+/).filter(Boolean);
  return `${partes[0]?.[0] ?? ""}${partes[1]?.[0] ?? ""}`.toUpperCase() || "?";
}

/** Hora del reloj del servidor para la tarjeta «Hora simulada». */
export function describirReloj(estado) {
  const ahora = estado?.ahora ?? new Date().toISOString();
  const fecha = fechaEnZona(ahora, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  let modo = "Hora real";
  if (estado?.simulado) modo = estado.avanza === false ? "Hora simulada · en pausa" : "Hora simulada · corriendo";
  return {
    hora: fechaEnZona(ahora, { hour: "2-digit", minute: "2-digit", hour12: false }),
    segundos: fechaEnZona(ahora, { second: "2-digit" }).padStart(2, "0"),
    fecha: fecha.charAt(0).toUpperCase() + fecha.slice(1),
    modo,
    pausado: estado?.avanza === false,
    simulado: Boolean(estado?.simulado),
  };
}

/** Avanza localmente la hora mostrada entre una consulta y otra (si el reloj corre). */
export function horaEstimada(estado, consultadoEnMs, ahoraMs = Date.now()) {
  if (!estado?.ahora) return estado;
  if (estado.avanza === false) return estado;
  return { ...estado, ahora: new Date(new Date(estado.ahora).getTime() + (ahoraMs - consultadoEnMs)).toISOString() };
}

/** «2026-12-10T14:30» (datetime-local en hora de Sonora, UTC−7 todo el año) → ISO UTC. */
export function instanteDesdeLocal(valor) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(valor ?? ""))) return null;
  const instante = new Date(`${valor}:00-07:00`);
  return Number.isNaN(instante.getTime()) ? null : instante.toISOString();
}

/** ISO → valor para el campo datetime-local, en hora de Sonora. */
export function localDesdeInstante(iso) {
  const partes = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_HORARIA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${partes.year}-${partes.month}-${partes.day}T${partes.hour === "24" ? "00" : partes.hour}:${partes.minute}`;
}

/** Firma del chat para no repintar si nada cambió entre consultas. */
export function firmaChat(chat) {
  return JSON.stringify([chat?.conversacion?.estado, (chat?.mensajes ?? []).map((m) => [m.id, m.estadoEntrega])]);
}
