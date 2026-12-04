/**
 * HU4-3 / EQ-129 · Migra las conversaciones de HU1/HU3 (guardadas sueltas en
 * cada aspirante, datos-semilla/aspirantes.json) al modelo de Conversación +
 * Mensaje de HU4. No borra ni toca el archivo original: solo lo lee.
 *
 * Regla de agrupación: todos los mensajes del arreglo "conversaciones" de un
 * mismo aspirante son UNA sola conversación en ACTIVA (así era antes de HU4:
 * no existía el concepto de conversación cerrada). Queda igual que pide
 * EQ-127 §4.3 para el caso "ya había mensajes antes de que existiera HU4".
 */
import { randomUUID } from "node:crypto";

/**
 * @param {{ aspirantes: any[], conversaciones: any[] }} datosAspirantes  Forma de
 *   datos-semilla/aspirantes.json: "conversaciones" es un arreglo PLANO al
 *   nivel raíz del archivo, con un "aspiranteId" en cada mensaje (no vive
 *   anidado dentro de cada aspirante).
 * @returns {{ conversaciones: any[], mensajes: any[] }} Listas listas para RepositorioMensajeriaMemoria.
 */
export function migrarLegacyAMensajeria(datosAspirantes) {
  const conversaciones = [];
  const mensajes = [];

  const legadoPorAspirante = new Map();
  for (const m of datosAspirantes.conversaciones || []) {
    if (!legadoPorAspirante.has(m.aspiranteId)) legadoPorAspirante.set(m.aspiranteId, []);
    legadoPorAspirante.get(m.aspiranteId).push(m);
  }

  for (const aspirante of datosAspirantes.aspirantes || []) {
    const legado = legadoPorAspirante.get(aspirante.id) || [];
    if (legado.length === 0) continue;

    const ordenados = [...legado].sort((a, b) => new Date(a.fechaEnvio) - new Date(b.fechaEnvio));
    const conversacionId = randomUUID();

    conversaciones.push({
      id: conversacionId,
      aspiranteId: aspirante.id,
      canal: "WHATSAPP",
      estado: "ACTIVA",
      colaboradorId: aspirante.colaboradorId ?? null,
      noLeidos: ordenados.filter((m) => m.direccion === "ENTRANTE").length,
      fechaUltimaActividad: ordenados[ordenados.length - 1].fechaEnvio,
      creadaEn: ordenados[0].fechaEnvio,
    });

    for (const m of ordenados) {
      mensajes.push({
        id: m.id || randomUUID(),
        conversacionId,
        direccion: m.direccion,
        remitenteTipo: m.remitenteTipo,
        remitenteId: m.remitenteId ?? null,
        contenido: m.contenido,
        estadoEntrega: m.estadoEntrega || "ENTREGADO",
        whatsappMessageId: m.whatsappMessageId ?? null,
        fechaEnvio: m.fechaEnvio,
      });
    }
  }

  return { conversaciones, mensajes };
}
