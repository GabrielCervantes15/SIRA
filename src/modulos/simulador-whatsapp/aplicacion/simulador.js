/**
 * HU4-4 (EQ-130) · Simulador de WhatsApp: SIRA visto desde el teléfono del aspirante.
 *
 * El simulador no tiene atajos propios: lo que hace el "aspirante" entra por el mismo camino
 * que un webhook real de Meta (`whatsapp.webhook.recibido`). Por eso cada prueba recorre la
 * cadena completa: conversación (EQ-131), solicitud humana (EQ-136), bot (EQ-137),
 * caja del colaborador (EQ-134), alertas (HU 5) y canal en vivo (EQ-139).
 *
 * - Mensaje entrante: payload `messages[]` con un id `sim-in-…` y la hora del reloj del sistema (BASE-17).
 * - Reentrega: el mismo payload con el mismo id, como cuando Meta reintenta (HU4-C06).
 * - Estado de un saliente: payload `statuses[]` (`crearPayloadEstadoMeta`, EQ-132).
 *
 * Solo está disponible con el proveedor simulado y fuera de producción: con Cloud API real,
 * las respuestas del bot saldrían a números de verdad.
 *
 * Acceso: el administrador simula a cualquier aspirante; un colaborador, solo a los de su cartera
 * (el mismo aislamiento que el resto de HU 4). Uno ajeno responde igual que uno inexistente (404).
 */
import { randomUUID } from "node:crypto";
import { crearPayloadEstadoMeta } from "../../whatsapp/estados-entrega.js";

export const LONGITUD_MAXIMA_TEXTO = 4_096; // límite de un mensaje de texto en WhatsApp Cloud API
export const ESTADOS_SIMULABLES = Object.freeze(["ENTREGADO", "LEIDO", "FALLIDO"]);
export const PREFIJO_ENTRANTE_SIMULADO = "sim-in-";
const LIMITE_LISTADO = 50;

export class ErrorSimulador extends Error {
  constructor(codigo, mensaje, status = 400) {
    super(mensaje);
    this.name = "ErrorSimulador";
    this.codigo = codigo;
    this.status = status;
  }
}

/** Sin tildes ni mayúsculas, para buscar «jose» y encontrar «José». */
function normalizar(texto) {
  return String(texto ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

/** "+52 644 123 4567" → "526441234567" (el formato de `from` en Meta). */
export function telefonoMeta(telefono) {
  return String(telefono ?? "").replace(/\D/g, "");
}

/**
 * Decide si el simulador puede usarse en este servidor.
 * @param {{ entorno?: string, proveedorSimulado: boolean }} datos
 * @returns {{ disponible: boolean, motivo: string|null }}
 */
export function evaluarDisponibilidad({ entorno, proveedorSimulado }) {
  if (entorno === "production") {
    return { disponible: false, motivo: "El simulador no está disponible en producción." };
  }
  if (!proveedorSimulado) {
    return { disponible: false, motivo: "WhatsApp está conectado a Meta (Cloud API): las respuestas llegarían a teléfonos reales. Usa WHATSAPP_MOCK_ENABLED=true para simular." };
  }
  return { disponible: true, motivo: null };
}

/**
 * @param {{
 *   repositorioMonitoreo: { aspirantes?: object[], listarAspirantes?: Function, obtenerAspirantePorId: Function, idInstitucionalDe: Function },
 *   repositorioMensajeria: { listarPorAspirante: Function, listarMensajes: Function, obtenerMensajePorWhatsappId: Function, obtenerConversacionPorId: Function },
 *   publicarWebhook: (payload: object) => Promise<void>,
 *   reloj?: () => Date,
 *   disponibilidad: { disponible: boolean, motivo: string|null },
 *   todosLosAspirantes: () => Promise<object[]>,
 *   generarId?: () => string,
 * }} dependencias
 */
export function crearSimuladorWhatsApp({
  repositorioMonitoreo, repositorioMensajeria, publicarWebhook, reloj = () => new Date(),
  disponibilidad, todosLosAspirantes, generarId = randomUUID,
}) {
  if (!repositorioMonitoreo || !repositorioMensajeria || typeof publicarWebhook !== "function" || typeof todosLosAspirantes !== "function") {
    throw new Error("crearSimuladorWhatsApp requiere Monitoreo, Mensajería, publicarWebhook y todosLosAspirantes.");
  }

  function exigirDisponible() {
    if (!disponibilidad.disponible) throw new ErrorSimulador("SIMULADOR_NO_DISPONIBLE", disponibilidad.motivo, 409);
  }

  function esAdministrador(usuario) {
    return usuario?.rol === "administrador";
  }

  function responsableDe(aspirante) {
    return aspirante.colaboradorId ? repositorioMonitoreo.idInstitucionalDe(aspirante.colaboradorId) ?? null : null;
  }

  function puedeSimular(usuario, aspirante) {
    if (esAdministrador(usuario)) return true;
    const responsable = responsableDe(aspirante);
    return Boolean(responsable) && String(responsable) === String(usuario?.idInstitucional);
  }

  async function aspiranteAccesible(usuario, aspiranteId) {
    const aspirante = typeof aspiranteId === "string" && aspiranteId
      ? await repositorioMonitoreo.obtenerAspirantePorId(aspiranteId)
      : null;
    if (!aspirante || !puedeSimular(usuario, aspirante)) {
      throw new ErrorSimulador("ASPIRANTE_NO_ENCONTRADO", "No se encontró el aspirante en tu cartera.", 404);
    }
    if (!telefonoMeta(aspirante.telefono)) {
      throw new ErrorSimulador("ASPIRANTE_SIN_TELEFONO", "El aspirante no tiene teléfono registrado: WhatsApp no podría identificarlo.", 409);
    }
    return aspirante;
  }

  function presentarAspirante(a) {
    return {
      id: a.id,
      nombre: a.nombreCompleto ?? a.nombre ?? "Sin nombre",
      telefono: a.telefono ?? null,
      carrera: a.carreraSolicitada ?? null,
      preparatoria: a.preparatoriaProcedencia ?? null,
      campus: a.campus ?? null,
      estadoSolicitud: a.estadoSolicitud ?? null,
      responsable: responsableDe(a),
    };
  }

  function presentarMensaje(m) {
    return {
      id: m.id,
      conversacionId: m.conversacionId,
      direccion: m.direccion,
      remitenteTipo: m.remitenteTipo,
      contenido: m.contenido,
      estadoEntrega: m.estadoEntrega,
      motivoFalla: m.motivoFalla ?? null,
      whatsappMessageId: m.whatsappMessageId ?? null,
      fechaEnvio: m.fechaEnvio,
      // El simulador solo puede avanzar estados de lo que SIRA envió por WhatsApp.
      estadoSimulable: m.direccion === "SALIENTE" && Boolean(m.whatsappMessageId),
      reentregable: m.direccion === "ENTRANTE" && String(m.whatsappMessageId ?? "").startsWith(PREFIJO_ENTRANTE_SIMULADO),
    };
  }

  function payloadEntrante({ telefono, whatsappMessageId, texto, fecha }) {
    return {
      object: "whatsapp_business_account",
      entry: [{
        id: "simulador",
        changes: [{
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "simulador", phone_number_id: "simulador" },
            messages: [{
              from: telefono, id: whatsappMessageId, timestamp: String(Math.floor(new Date(fecha).getTime() / 1000)),
              type: "text", text: { body: texto },
            }],
          },
        }],
      }],
    };
  }

  return {
    disponibilidad: () => ({ ...disponibilidad }),

    /** Aspirantes que el usuario puede simular, con búsqueda por nombre o teléfono. */
    async listarAspirantes({ usuario, busqueda = "", limite = LIMITE_LISTADO, aspiranteId = null }) {
      exigirDisponible();
      const termino = normalizar(busqueda);
      const digitos = termino.replace(/\D/g, "");
      const idSolicitado = aspiranteId == null ? null : String(aspiranteId).trim();
      const lista = (await todosLosAspirantes())
        .filter((a) => puedeSimular(usuario, a))
        .filter((a) => !idSolicitado || String(a.id) === idSolicitado)
        .filter((a) => !termino
          || normalizar(a.nombreCompleto ?? a.nombre).includes(termino)
          || (digitos.length >= 3 && telefonoMeta(a.telefono).includes(digitos)))
        .sort((x, y) => String(x.nombreCompleto ?? "").localeCompare(String(y.nombreCompleto ?? ""), "es"));
      return { total: lista.length, aspirantes: lista.slice(0, limite).map(presentarAspirante) };
    },

    /** Lo que vería el aspirante en su WhatsApp: todas sus conversaciones, en orden. */
    async obtenerChat({ usuario, aspiranteId }) {
      exigirDisponible();
      const aspirante = await aspiranteAccesible(usuario, aspiranteId);
      const conversaciones = await repositorioMensajeria.listarPorAspirante(aspirante.id);
      const mensajes = (await Promise.all(conversaciones.map((c) => repositorioMensajeria.listarMensajes(c.id)))).flat()
        .sort((a, b) => new Date(a.fechaEnvio) - new Date(b.fechaEnvio));
      const abierta = conversaciones.find((c) => c.estado !== "CERRADA") ?? null;
      return {
        aspirante: presentarAspirante(aspirante),
        conversacion: abierta ? { id: abierta.id, estado: abierta.estado } : null,
        mensajes: mensajes.map(presentarMensaje),
      };
    },

    /** El aspirante escribe por WhatsApp. */
    async enviarComoAspirante({ usuario, aspiranteId, texto }) {
      exigirDisponible();
      if (typeof texto !== "string" || !texto.trim()) throw new ErrorSimulador("TEXTO_REQUERIDO", "Escribe el mensaje del aspirante.");
      if (texto.length > LONGITUD_MAXIMA_TEXTO) {
        throw new ErrorSimulador("TEXTO_DEMASIADO_LARGO", `El mensaje no puede pasar de ${LONGITUD_MAXIMA_TEXTO} caracteres.`);
      }
      const aspirante = await aspiranteAccesible(usuario, aspiranteId);
      const whatsappMessageId = `${PREFIJO_ENTRANTE_SIMULADO}${generarId()}`;
      const fecha = reloj().toISOString();
      await publicarWebhook(payloadEntrante({ telefono: telefonoMeta(aspirante.telefono), whatsappMessageId, texto, fecha }));
      const guardado = await repositorioMensajeria.obtenerMensajePorWhatsappId(whatsappMessageId);
      return { whatsappMessageId, mensaje: guardado ? presentarMensaje(guardado) : null };
    },

    /** Meta vuelve a entregar un mensaje que ya mandó (mismo id): SIRA no debe duplicarlo. */
    async reentregar({ usuario, aspiranteId, whatsappMessageId }) {
      exigirDisponible();
      const aspirante = await aspiranteAccesible(usuario, aspiranteId);
      const original = typeof whatsappMessageId === "string" && whatsappMessageId
        ? await repositorioMensajeria.obtenerMensajePorWhatsappId(whatsappMessageId)
        : null;
      const conversacion = original ? await repositorioMensajeria.obtenerConversacionPorId(original.conversacionId) : null;
      if (!original || conversacion?.aspiranteId !== aspirante.id || !presentarMensaje(original).reentregable) {
        throw new ErrorSimulador("MENSAJE_NO_ENCONTRADO", "Solo se puede reentregar un mensaje que este aspirante envió desde el simulador.", 404);
      }
      await publicarWebhook(payloadEntrante({
        telefono: telefonoMeta(aspirante.telefono), whatsappMessageId, texto: original.contenido, fecha: original.fechaEnvio,
      }));
      return { whatsappMessageId, reentregado: true };
    },

    /** WhatsApp avisa que un mensaje de SIRA se entregó, se leyó o falló. */
    async cambiarEstado({ usuario, whatsappMessageId, estado, motivo }) {
      exigirDisponible();
      if (!ESTADOS_SIMULABLES.includes(estado)) {
        throw new ErrorSimulador("ESTADO_INVALIDO", `El estado debe ser ${ESTADOS_SIMULABLES.join(", ")}.`);
      }
      const mensaje = typeof whatsappMessageId === "string" && whatsappMessageId
        ? await repositorioMensajeria.obtenerMensajePorWhatsappId(whatsappMessageId)
        : null;
      const conversacion = mensaje ? await repositorioMensajeria.obtenerConversacionPorId(mensaje.conversacionId) : null;
      const aspirante = conversacion ? await repositorioMonitoreo.obtenerAspirantePorId(conversacion.aspiranteId) : null;
      if (!mensaje || !aspirante || !puedeSimular(usuario, aspirante) || !presentarMensaje(mensaje).estadoSimulable) {
        throw new ErrorSimulador("MENSAJE_NO_ENCONTRADO", "No se encontró ese mensaje enviado por SIRA.", 404);
      }
      const motivoFalla = typeof motivo === "string" && motivo.trim() ? motivo.trim().slice(0, 200) : "El número no pudo recibir el mensaje (simulado).";
      await publicarWebhook(crearPayloadEstadoMeta({
        whatsappMessageId, estadoEntrega: estado, telefono: telefonoMeta(aspirante.telefono), fecha: reloj(),
        error: estado === "FALLIDO" ? { code: 131026, title: "Message undeliverable", error_data: { details: motivoFalla } } : null,
      }));
      const actualizado = await repositorioMensajeria.obtenerMensajePorWhatsappId(whatsappMessageId);
      return { mensaje: presentarMensaje(actualizado), aplicado: actualizado.estadoEntrega === estado };
    },
  };
}
