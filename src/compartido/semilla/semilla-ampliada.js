/**
 * EQ-125 / BASE-16 · Cargador, validador e inyector opt-in de datos semilla ampliados (Sprint 3).
 *
 * Permite cargar de forma idempotente y fuera de producción el escenario completo de Sprint 3:
 *   - Horarios y escenarios de reloj en America/Hermosillo (HU 9 / BASE-17)
 *   - Conversaciones, mensajes, intervenciones y solicitudes humanas (HU 4)
 *   - Casos de inactividad (>= 168 h), recientes (< 168 h), sin entrante, aceptados y rechazados (HU 5 / HU 2 / HU 1)
 *   - Alertas en los 3 motivos (incluyendo combinada) y los 4 estados (HU 5)
 *   - Documentos, trámites y preguntas FAQ ampliadas para HU 10 y el bot (HU 4-11 / EQ-154)
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ESTADOS_ABIERTOS,
  ESTADOS_CONVERSACION,
  ESTADOS_ENTREGA,
  DIRECCIONES_MENSAJE,
  REMITENTES,
  ACCIONES_INTERVENCION,
} from "../../modulos/mensajeria/dominio/repositorio-mensajeria.js";
import {
  crearAlerta,
  atenderAlerta,
  descartarAlerta,
  cerrarAlertaAutomaticamente,
  ESTADOS_ALERTA,
  MOTIVOS,
} from "../../modulos/alertas/dominio/alerta.js";
import {
  normalizarTextoBusqueda,
  validarDocumentoPreparatoria,
  validarPreguntaFaq,
  validarTramitePreparatoria,
} from "../../modulos/conocimiento/dominio/validaciones-conocimiento.js";
import { aInstante, ZONA_HORARIA_INSTITUCIONAL } from "../tiempo/reloj.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../..");
const RUTA_SEMILLA_AMPLIADA = path.join(ROOT, "datos-semilla/sprint3-semilla-ampliada.json");

function leerJson(ruta) {
  return JSON.parse(readFileSync(ruta, "utf8"));
}

/**
 * Indica si la carga de semilla ampliada está activa por entorno.
 * Nunca se activa en `NODE_ENV=production` (igual que `SIRA_RELOJ_CONTROLABLE` y `SIRA_ALERTAS_DEMO`).
 * @param {NodeJS.ProcessEnv|Record<string, string|undefined>} [env]
 * @returns {boolean}
 */
export function semillaAmpliadaActiva(env = process.env) {
  return (
    String(env?.SIRA_SEMILLA_AMPLIADA || "").toLowerCase() === "true" &&
    env?.NODE_ENV !== "production"
  );
}

/**
 * Lee y devuelve el JSON de datos semilla ampliados del Sprint 3.
 * @param {string} [ruta]
 * @returns {object}
 */
export function cargarSemillaAmpliada(ruta = RUTA_SEMILLA_AMPLIADA) {
  const datos = leerJson(ruta);
  if (!datos || typeof datos !== "object") {
    throw new Error("El archivo de semilla ampliada no contiene un objeto JSON válido.");
  }
  return datos;
}

/**
 * Construye una alerta de dominio completa (incluyendo transiciones finales si aplica)
 * validada con `crearAlerta()` y sus funciones de transición.
 * @param {object} registro
 * @returns {object}
 */
function construirAlertaDesdeSemilla(registro) {
  const base = crearAlerta({
    id: registro.id,
    motivo: registro.motivo,
    aspiranteId: registro.aspiranteId,
    colaboradorId: registro.colaboradorId ?? null,
    campus: registro.campus ?? null,
    conversacionId: registro.conversacionId ?? null,
    cicloId: registro.cicloId ?? null,
    mensajeId: registro.mensajeId ?? null,
    ultimoMensajeEntranteId: registro.ultimoMensajeEntranteId ?? null,
    eventoOrigenId: registro.eventoOrigenId ?? null,
    ocurrioEn: registro.ocurrioEn,
    creadaEn: registro.creadaEn,
    detalle: registro.detalle ?? {},
  });

  if (registro.estado === "ATENDIDA") {
    return atenderAlerta(base, {
      accion: registro.accionAtencion,
      por: registro.atendidaPor,
      en: registro.atendidaEn,
    });
  }
  if (registro.estado === "DESCARTADA") {
    return descartarAlerta(base, {
      por: registro.descartadaPor,
      en: registro.descartadaEn,
    });
  }
  if (registro.estado === "CERRADA_AUTOMATICAMENTE") {
    return cerrarAlertaAutomaticamente(base, {
      causa: registro.causaCierre,
      eventoId: registro.eventoCierreId ?? null,
      en: registro.cerradaEn,
    });
  }
  return base;
}

/**
 * Verifica integridad referencial cruzada entre la semilla ampliada y los catálogos base.
 * @param {Object} [entradas]
 * @param {object} [entradas.semillaAmpliada]
 * @param {object} [entradas.aspirantes]
 * @param {object} [entradas.conocimiento]
 * @param {object} [entradas.colaboradores]
 * @returns {{ valida: boolean, errores: string[], resumen: Record<string, number> }}
 */
export function validarIntegridadSemillaAmpliada({
  semillaAmpliada = cargarSemillaAmpliada(),
  aspirantes = leerJson(path.join(ROOT, "datos-semilla/aspirantes.json")),
  conocimiento = leerJson(path.join(ROOT, "datos-semilla/conocimiento.json")),
  colaboradores = leerJson(path.join(ROOT, "datos-semilla/colaboradores.json")),
} = {}) {
  const errores = [];

  const listaAspirantes = Array.isArray(aspirantes?.aspirantes) ? aspirantes.aspirantes : [];
  const mapaAspirantes = new Map(listaAspirantes.map((a) => [a.id, a]));
  const idsColaboradores = new Set(
    (Array.isArray(colaboradores?.colaboradores) ? colaboradores.colaboradores : [])
      .map((c) => c.idInstitucional)
      .filter(Boolean)
  );
  const idsPreparatorias = new Set(
    (Array.isArray(conocimiento?.preparatorias) ? conocimiento.preparatorias : []).map((p) => p.id)
  );
  const idsTiposDocumento = new Set(
    (Array.isArray(conocimiento?.tiposDocumento) ? conocimiento.tiposDocumento : []).map((t) => t.id)
  );
  const idsCategoriasBase = new Set(
    (Array.isArray(conocimiento?.categoriasFaq) ? conocimiento.categoriasFaq : []).map((c) => c.id)
  );

  // 1. Fecha de referencia y horarios
  try {
    aInstante(semillaAmpliada.fechaReferencia);
  } catch (err) {
    errores.push(`fechaReferencia inválida: ${err.message}`);
  }

  if (semillaAmpliada.horarios?.zonaHoraria !== ZONA_HORARIA_INSTITUCIONAL) {
    errores.push(`horarios.zonaHoraria debe ser ${ZONA_HORARIA_INSTITUCIONAL}.`);
  }

  for (const esc of semillaAmpliada.horarios?.escenariosReloj ?? []) {
    try {
      aInstante(esc.instante);
      if (esc.siguienteAperturaEsperada) aInstante(esc.siguienteAperturaEsperada);
      if (esc.ultimoEntrante) aInstante(esc.ultimoEntrante);
    } catch (err) {
      errores.push(`escenarioReloj ${esc.id}: ${err.message}`);
    }
  }

  // 2. Conversaciones (aspirante existente, colaborador válido, 1 abierta máx. por aspirante)
  const conversacionesPorId = new Map();
  const abiertasPorAspirante = new Set();

  for (const conv of semillaAmpliada.conversaciones ?? []) {
    if (conversacionesPorId.has(conv.id)) {
      errores.push(`Conversación duplicada: ${conv.id}`);
    }
    conversacionesPorId.set(conv.id, conv);

    if (!mapaAspirantes.has(conv.aspiranteId)) {
      errores.push(`Conversación ${conv.id} referencia aspirante inexistente: ${conv.aspiranteId}`);
    }
    if (conv.colaboradorId !== null && conv.colaboradorId !== undefined && !idsColaboradores.has(conv.colaboradorId)) {
      errores.push(`Conversación ${conv.id} referencia colaborador inexistente: ${conv.colaboradorId}`);
    }
    if (!ESTADOS_CONVERSACION.includes(conv.estado)) {
      errores.push(`Conversación ${conv.id} tiene estado inválido: ${conv.estado}`);
    }
    if (ESTADOS_ABIERTOS.includes(conv.estado)) {
      if (abiertasPorAspirante.has(conv.aspiranteId)) {
        errores.push(`Más de una conversación abierta para el aspirante ${conv.aspiranteId}`);
      }
      abiertasPorAspirante.add(conv.aspiranteId);
    }
  }

  // 3. Mensajes (conversación existente, direcciones/estados válidos, whatsappMessageId único)
  const mensajesPorId = new Map();
  const whatsappIds = new Set();

  for (const msg of semillaAmpliada.mensajes ?? []) {
    if (mensajesPorId.has(msg.id)) {
      errores.push(`Mensaje duplicado: ${msg.id}`);
    }
    mensajesPorId.set(msg.id, msg);

    if (!conversacionesPorId.has(msg.conversacionId)) {
      errores.push(`Mensaje ${msg.id} referencia conversación inexistente: ${msg.conversacionId}`);
    }
    if (!DIRECCIONES_MENSAJE.includes(msg.direccion)) {
      errores.push(`Mensaje ${msg.id} tiene dirección inválida: ${msg.direccion}`);
    }
    if (!REMITENTES.includes(msg.remitenteTipo)) {
      errores.push(`Mensaje ${msg.id} tiene remitenteTipo inválido: ${msg.remitenteTipo}`);
    }
    if (!ESTADOS_ENTREGA.includes(msg.estadoEntrega)) {
      errores.push(`Mensaje ${msg.id} tiene estadoEntrega inválido: ${msg.estadoEntrega}`);
    }
    if (msg.whatsappMessageId) {
      if (whatsappIds.has(msg.whatsappMessageId)) {
        errores.push(`whatsappMessageId duplicado: ${msg.whatsappMessageId}`);
      }
      whatsappIds.add(msg.whatsappMessageId);
    }
    try {
      aInstante(msg.fechaEnvio);
    } catch (err) {
      errores.push(`Mensaje ${msg.id} fechaEnvio inválida: ${err.message}`);
    }
  }

  // 4. Intervenciones y solicitudes humanas
  for (const intv of semillaAmpliada.intervenciones ?? []) {
    if (!conversacionesPorId.has(intv.conversacionId)) {
      errores.push(`Intervención ${intv.id} referencia conversación inexistente: ${intv.conversacionId}`);
    }
    if (!ACCIONES_INTERVENCION.includes(intv.accion)) {
      errores.push(`Intervención ${intv.id} tiene acción inválida: ${intv.accion}`);
    }
    if (!idsColaboradores.has(intv.actorId)) {
      errores.push(`Intervención ${intv.id} referencia actor inexistente: ${intv.actorId}`);
    }
  }

  const mensajesConSolicitud = new Set();
  for (const sol of semillaAmpliada.solicitudesHumanas ?? []) {
    if (!conversacionesPorId.has(sol.conversacionId)) {
      errores.push(`SolicitudHumana ${sol.id} referencia conversación inexistente: ${sol.conversacionId}`);
    }
    if (!mensajesPorId.has(sol.mensajeId)) {
      errores.push(`SolicitudHumana ${sol.id} referencia mensaje inexistente: ${sol.mensajeId}`);
    }
    if (!mapaAspirantes.has(sol.aspiranteId)) {
      errores.push(`SolicitudHumana ${sol.id} referencia aspirante inexistente: ${sol.aspiranteId}`);
    }
    if (mensajesConSolicitud.has(sol.mensajeId)) {
      errores.push(`SolicitudHumana duplicada para mensaje ${sol.mensajeId}`);
    }
    mensajesConSolicitud.add(sol.mensajeId);
  }

  // 5. Bloques inactivos y aceptados
  for (const item of semillaAmpliada.inactivos?.debenGenerarAlerta ?? []) {
    const asp = mapaAspirantes.get(item.aspiranteId);
    if (!asp) errores.push(`inactivos.debenGenerarAlerta aspirante inexistente: ${item.aspiranteId}`);
    else if (asp.estadoSolicitud === "ACEPTADA" || asp.estadoSolicitud === "RECHAZADA") {
      errores.push(`inactivos.debenGenerarAlerta ${item.aspiranteId} no debe estar en estado final.`);
    }
  }
  for (const item of semillaAmpliada.inactivos?.noDebenGenerarAlerta ?? []) {
    if (!mapaAspirantes.has(item.aspiranteId)) {
      errores.push(`inactivos.noDebenGenerarAlerta aspirante inexistente: ${item.aspiranteId}`);
    }
  }
  for (const item of semillaAmpliada.aceptados?.aspirantesAceptados ?? []) {
    const asp = mapaAspirantes.get(item.aspiranteId);
    if (!asp || asp.estadoSolicitud !== "ACEPTADA") {
      errores.push(`aceptados.aspirantesAceptados ${item.aspiranteId} no está en estado ACEPTADA.`);
    }
  }
  for (const item of semillaAmpliada.aceptados?.aspirantesRechazados ?? []) {
    const asp = mapaAspirantes.get(item.aspiranteId);
    if (!asp || asp.estadoSolicitud !== "RECHAZADA") {
      errores.push(`aceptados.aspirantesRechazados ${item.aspiranteId} no está en estado RECHAZADA.`);
    }
  }

  // 6. Alertas (validadas con crearAlerta + transiciones de dominio + llaves únicas)
  const llavesAlertaVistas = new Set();
  for (const item of semillaAmpliada.alertas ?? []) {
    if (!mapaAspirantes.has(item.aspiranteId)) {
      errores.push(`Alerta ${item.id} referencia aspirante inexistente: ${item.aspiranteId}`);
    }
    if (item.colaboradorId !== null && item.colaboradorId !== undefined && !idsColaboradores.has(item.colaboradorId)) {
      errores.push(`Alerta ${item.id} referencia colaborador inexistente: ${item.colaboradorId}`);
    }
    if (!ESTADOS_ALERTA.includes(item.estado)) {
      errores.push(`Alerta ${item.id} tiene estado inválido: ${item.estado}`);
    }
    for (const comp of item.motivosComplementarios ?? []) {
      if (!MOTIVOS[comp] || comp === item.motivo) {
        errores.push(`Alerta ${item.id} tiene motivo complementario inválido: ${comp}`);
      }
    }
    try {
      const validada = construirAlertaDesdeSemilla(item);
      for (const llave of validada.llaves) {
        if (llavesAlertaVistas.has(llave)) {
          errores.push(`Llave de alerta duplicada: ${llave}`);
        }
        llavesAlertaVistas.add(llave);
      }
    } catch (err) {
      errores.push(`Alerta ${item.id} inválida: ${err.message}`);
    }
  }

  // 7. Conocimiento ampliado (preparatorias, tipos documento, documentos, trámites, categorías y FAQ)
  const conoc = semillaAmpliada.conocimientoAmpliado ?? {};
  for (const prepId of conoc.preparatoriasIds ?? []) {
    if (!idsPreparatorias.has(prepId)) {
      errores.push(`conocimientoAmpliado.preparatoriasIds inexistente: ${prepId}`);
    }
  }
  for (const doc of conoc.documentos ?? []) {
    if (!idsPreparatorias.has(doc.preparatoriaId)) {
      errores.push(`Documento ${doc.id} referencia preparatoria inexistente: ${doc.preparatoriaId}`);
    }
    if (!idsTiposDocumento.has(doc.tipoDocumentoId)) {
      errores.push(`Documento ${doc.id} referencia tipoDocumento inexistente: ${doc.tipoDocumentoId}`);
    }
    try {
      validarDocumentoPreparatoria(doc);
    } catch (err) {
      errores.push(`Documento ${doc.id} inválido: ${err.message}`);
    }
  }
  for (const tram of conoc.tramites ?? []) {
    if (!idsPreparatorias.has(tram.preparatoriaId)) {
      errores.push(`Trámite ${tram.id} referencia preparatoria inexistente: ${tram.preparatoriaId}`);
    }
    try {
      validarTramitePreparatoria(tram);
    } catch (err) {
      errores.push(`Trámite ${tram.id} inválido: ${err.message}`);
    }
  }

  const idsCategoriasTotales = new Set(idsCategoriasBase);
  for (const cat of conoc.categoriasFaq ?? []) {
    idsCategoriasTotales.add(cat.id);
  }
  for (const preg of conoc.preguntasFaq ?? []) {
    if (!idsCategoriasTotales.has(preg.categoriaId)) {
      errores.push(`Pregunta FAQ ${preg.id} referencia categoría inexistente: ${preg.categoriaId}`);
    }
    try {
      validarPreguntaFaq(preg);
    } catch (err) {
      errores.push(`Pregunta FAQ ${preg.id} inválida: ${err.message}`);
    }
  }

  return {
    valida: errores.length === 0,
    errores,
    resumen: {
      escenariosReloj: (semillaAmpliada.horarios?.escenariosReloj ?? []).length,
      conversaciones: (semillaAmpliada.conversaciones ?? []).length,
      mensajes: (semillaAmpliada.mensajes ?? []).length,
      intervenciones: (semillaAmpliada.intervenciones ?? []).length,
      solicitudesHumanas: (semillaAmpliada.solicitudesHumanas ?? []).length,
      alertas: (semillaAmpliada.alertas ?? []).length,
      documentos: (conoc.documentos ?? []).length,
      tramites: (conoc.tramites ?? []).length,
      categoriasFaq: (conoc.categoriasFaq ?? []).length,
      preguntasFaq: (conoc.preguntasFaq ?? []).length,
    },
  };
}

/**
 * Aplica de forma idempotente el dataset ampliado de Sprint 3 a los repositorios en memoria.
 * @param {Object} dependencias
 * @param {object} [dependencias.repositorioMensajeria]
 * @param {object} [dependencias.repositorioAlertas]
 * @param {object} [dependencias.repositorioConocimiento]
 * @param {object} [dependencias.semillaAmpliada]
 */
export async function aplicarSemillaAmpliada({
  repositorioMensajeria = null,
  repositorioAlertas = null,
  repositorioConocimiento = null,
  semillaAmpliada = cargarSemillaAmpliada(),
} = {}) {
  const resumen = {
    conversaciones: 0,
    mensajes: 0,
    intervenciones: 0,
    solicitudesHumanas: 0,
    alertas: 0,
    documentos: 0,
    tramites: 0,
    categoriasFaq: 0,
    preguntasFaq: 0,
  };

  // 1. Mensajería (HU 4): inserción idempotente preservando UUID, estado y marcas de tiempo exactas.
  if (repositorioMensajeria?.conversaciones instanceof Map) {
    for (const conv of semillaAmpliada.conversaciones ?? []) {
      if (repositorioMensajeria.conversaciones.has(conv.id)) continue;
      if (ESTADOS_ABIERTOS.includes(conv.estado)) {
        const abierta = await repositorioMensajeria.obtenerConversacionAbierta(conv.aspiranteId);
        if (abierta) continue;
      }
      repositorioMensajeria.conversaciones.set(conv.id, {
        id: conv.id,
        aspiranteId: conv.aspiranteId,
        canal: conv.canal || "WHATSAPP",
        estado: conv.estado,
        colaboradorId: conv.colaboradorId ?? null,
        noLeidos: Number(conv.noLeidos ?? 0),
        fechaUltimaActividad: conv.fechaUltimaActividad,
        creadaEn: conv.creadaEn,
      });
      resumen.conversaciones += 1;
    }

    for (const msg of semillaAmpliada.mensajes ?? []) {
      if (!repositorioMensajeria.conversaciones.has(msg.conversacionId)) continue;
      const duplicado = repositorioMensajeria.mensajes.some(
        (m) => m.id === msg.id || (msg.whatsappMessageId && m.whatsappMessageId === msg.whatsappMessageId)
      );
      if (duplicado) continue;
      repositorioMensajeria.mensajes.push({
        id: msg.id,
        conversacionId: msg.conversacionId,
        direccion: msg.direccion,
        remitenteTipo: msg.remitenteTipo,
        remitenteId: msg.remitenteId ?? null,
        contenido: msg.contenido,
        estadoEntrega: msg.estadoEntrega || "ENTREGADO",
        ...(msg.motivoFalla ? { motivoFalla: msg.motivoFalla } : {}),
        whatsappMessageId: msg.whatsappMessageId ?? null,
        fechaEnvio: msg.fechaEnvio,
      });
      resumen.mensajes += 1;
    }

    for (const intv of semillaAmpliada.intervenciones ?? []) {
      if (!repositorioMensajeria.conversaciones.has(intv.conversacionId)) continue;
      if (repositorioMensajeria.intervenciones.some((i) => i.id === intv.id)) continue;
      repositorioMensajeria.intervenciones.push({ ...intv });
      resumen.intervenciones += 1;
    }

    for (const sol of semillaAmpliada.solicitudesHumanas ?? []) {
      if (!repositorioMensajeria.conversaciones.has(sol.conversacionId)) continue;
      if (
        repositorioMensajeria.solicitudesHumanas.some(
          (s) => s.id === sol.id || s.mensajeId === sol.mensajeId
        )
      ) {
        continue;
      }
      repositorioMensajeria.solicitudesHumanas.push({ ...sol });
      resumen.solicitudesHumanas += 1;
    }
  }

  // 2. Alertas (HU 5): usa las funciones de dominio reales (crearAlerta, combinar vía registrar y transiciones).
  if (repositorioAlertas?.registrar) {
    for (const item of semillaAmpliada.alertas ?? []) {
      const yaExiste = await repositorioAlertas.obtener?.(item.id);
      if (yaExiste) continue;

      const base = crearAlerta({
        id: item.id,
        motivo: item.motivo,
        aspiranteId: item.aspiranteId,
        colaboradorId: item.colaboradorId ?? null,
        campus: item.campus ?? null,
        conversacionId: item.conversacionId ?? null,
        cicloId: item.cicloId ?? null,
        mensajeId: item.mensajeId ?? null,
        ultimoMensajeEntranteId: item.ultimoMensajeEntranteId ?? null,
        eventoOrigenId: item.eventoOrigenId ?? null,
        ocurrioEn: item.ocurrioEn,
        creadaEn: item.creadaEn,
        detalle: item.detalle ?? {},
      });

      const { alerta: registrada, creada } = await repositorioAlertas.registrar(base);
      if (!creada) continue;
      resumen.alertas += 1;

      let actual = registrada;
      for (const comp of item.motivosComplementarios ?? []) {
        const complementaria = crearAlerta({
          id: `${item.id}-comp-${comp.toLowerCase()}`,
          motivo: comp,
          aspiranteId: item.aspiranteId,
          colaboradorId: item.colaboradorId ?? null,
          campus: item.campus ?? null,
          conversacionId: item.conversacionId ?? null,
          mensajeId: item.mensajeId ?? null,
          eventoOrigenId: `${item.eventoOrigenId || item.id}-${comp.toLowerCase()}`,
          ocurrioEn: item.ocurrioEn,
          creadaEn: item.creadaEn,
          detalle: item.detalle ?? {},
        });
        const combinada = await repositorioAlertas.registrar(complementaria);
        actual = combinada.alerta;
      }

      if (item.estado === "ATENDIDA") {
        const transicion = atenderAlerta(actual, {
          accion: item.accionAtencion,
          por: item.atendidaPor,
          en: item.atendidaEn,
        });
        await repositorioAlertas.guardarTransicion(transicion);
      } else if (item.estado === "DESCARTADA") {
        const transicion = descartarAlerta(actual, {
          por: item.descartadaPor,
          en: item.descartadaEn,
        });
        await repositorioAlertas.guardarTransicion(transicion);
      } else if (item.estado === "CERRADA_AUTOMATICAMENTE") {
        const transicion = cerrarAlertaAutomaticamente(actual, {
          causa: item.causaCierre,
          eventoId: item.eventoCierreId ?? null,
          en: item.cerradaEn,
        });
        await repositorioAlertas.guardarTransicion(transicion);
      }
    }
  }

  // 3. Conocimiento ampliado (HU 10): documentos, trámites, categorías y FAQ adicionales.
  if (repositorioConocimiento) {
    const conoc = semillaAmpliada.conocimientoAmpliado ?? {};

    for (const doc of conoc.documentos ?? []) {
      await repositorioConocimiento.guardarDocumentoDePreparatoria(doc.preparatoriaId, doc);
      resumen.documentos += 1;
    }

    for (const tram of conoc.tramites ?? []) {
      const existentes = await repositorioConocimiento.listarTramitesDePreparatoria(tram.preparatoriaId);
      const yaEsta = existentes.some(
        (t) =>
          t.id === tram.id ||
          normalizarTextoBusqueda(t.nombre) === normalizarTextoBusqueda(tram.nombre)
      );
      if (yaEsta) continue;
      await repositorioConocimiento.crearTramiteDePreparatoria(tram.preparatoriaId, tram);
      resumen.tramites += 1;
    }

    const preguntasPorCategoria = new Map();
    for (const preg of conoc.preguntasFaq ?? []) {
      const lista = preguntasPorCategoria.get(preg.categoriaId) ?? [];
      lista.push(preg);
      preguntasPorCategoria.set(preg.categoriaId, lista);
    }

    for (const cat of conoc.categoriasFaq ?? []) {
      const existente = await repositorioConocimiento.obtenerCategoriaFaqPorId(cat.id);
      if (existente) continue;
      const iniciales = preguntasPorCategoria.get(cat.id) ?? [];
      if (iniciales.length === 0) continue;
      await repositorioConocimiento.crearCategoriaFaq({
        id: cat.id,
        nombre: cat.nombre,
        orden: cat.orden,
        preguntas: iniciales,
      });
      resumen.categoriasFaq += 1;
      resumen.preguntasFaq += iniciales.length;
    }

    // Preguntas adicionales que apunten a categorías ya existentes previamente.
    for (const preg of conoc.preguntasFaq ?? []) {
      const yaEsta = await repositorioConocimiento.obtenerPreguntaFaqPorId(preg.id);
      if (yaEsta) continue;
      await repositorioConocimiento.crearPreguntaFaq(preg.categoriaId, preg);
      resumen.preguntasFaq += 1;
    }
  }

  return resumen;
}
