/**
 * EQ-136 (HU4-10) · Detección de solicitud de contacto humano: lista blanca de nueve expresiones, normalización,
 * negación/contexto, solicitud única por ciclo y evento para HU5 (EQ-127 §4.8, §5, CA-04, CA-12, CA-13, CA-22).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { RepositorioMonitoreoMemoria } from "../src/modulos/monitoreo/infraestructura/repositorio-monitoreo-memoria.js";
import {
  RepositorioMensajeriaMemoria, crearModuloMensajeria, detectarSolicitudHumana, normalizarTexto, EXPRESIONES_APROBADAS,
  EVENTO_SOLICITUD_HUMANA_REGISTRADA, EVENTO_SOLICITUD_HUMANA_AMBIGUA,
} from "../src/modulos/mensajeria/index.js";
import { crearModuloChat } from "../src/modulos/chat/index.js";
import { crearProveedorWhatsAppSimulado } from "../src/modulos/whatsapp/index.js";

const AHORA = new Date("2026-12-08T17:00:00Z");
const detectar = (t) => detectarSolicitudHumana(t).resultado;

// ---------------------------------------------------------------------------
// Detector puro
// ---------------------------------------------------------------------------
test("[EQ-136] las nueve expresiones aprobadas se reconocen tal cual", () => {
  assert.equal(EXPRESIONES_APROBADAS.length, 9);
  for (const frase of EXPRESIONES_APROBADAS) {
    const r = detectarSolicitudHumana(frase);
    assert.equal(r.resultado, "SOLICITUD", frase);
    assert.equal(r.expresion, frase);
  }
});

test("[EQ-136] CA-13 normalización: mayúsculas, acentos, signos y espacios no importan; el original no se toca", () => {
  const variantes = [
    "QUIERO HABLAR CON UNA PERSONA", "quiero   hablar con una   persona", "  Quiero hablar con una persona.  ", "Quiero hablar con una persona!!!",
    "pasame con una persona", "PÁSAME CON UNA PERSONA", "Pásame, con una persona", "necesito atencion humana", "necesito atención humana.",
    "me puede atender una persona", "¿¿Me puede atender una persona??", "puedo hablar con una persona en lugar del asistente automatico",
    "No quiero hablar con el asistente automatico", "no quiero hablar con el asistente automático!", "quiero comunicarme con un colaborador",
    "necesito que me atienda alguien", "Quiero\nhablar con un asesor",
  ];
  for (const v of variantes) assert.equal(detectar(v), "SOLICITUD", v);
  assert.equal(normalizarTexto("  ¿Pásame  CON una Persona? "), "pasame con una persona");
});

test("[EQ-136] la expresión puede ir dentro de un mensaje más largo, también junto a una pregunta frecuente (§4.10)", () => {
  assert.equal(detectar("Hola buenas tardes, quiero hablar con una persona por favor"), "SOLICITUD");
  assert.equal(detectar("Quiero hablar con un asesor. Además, ¿cuándo cierran las inscripciones?"), "SOLICITUD");
  assert.equal(detectar("¿Qué documentos necesito? Necesito atención humana"), "SOLICITUD");
});

test("[EQ-136] CA-12 negación: «No necesito hablar con un asesor» NO es solicitud; la expresión 7 sí", () => {
  for (const t of ["No necesito hablar con un asesor", "ya no quiero hablar con una persona", "no quiero hablar con un asesor", "nunca quiero hablar con una persona",
    "No necesito atención humana", "tampoco necesito atención humana", "No, gracias, no necesito que me atienda alguien"]) {
    assert.notEqual(detectar(t), "SOLICITUD", t);
  }
  assert.equal(detectar("No necesito hablar con un asesor"), "NINGUNA");
  assert.equal(detectar("No quiero hablar con el asistente automático"), "SOLICITUD");
  assert.equal(detectar("ya no quiero hablar con el asistente automático"), "SOLICITUD");
});

test("[EQ-136] la negación de una oración no contamina a la siguiente ni a palabras lejanas", () => {
  assert.equal(detectar("No tengo tiempo, quiero hablar con una persona"), "SOLICITUD");
  assert.equal(detectar("No tengo tiempo quiero hablar con una persona"), "SOLICITUD");
  assert.equal(detectar("No necesito eso. Quiero hablar con un asesor"), "SOLICITUD");
});

test("[EQ-136] frases ambiguas piden confirmación y no son solicitud (§4.8)", () => {
  for (const t of ["¿El asesor está disponible?", "Mi hermano habló con un asesor", "¿Alguien me puede ayudar a contactar a un colaborador?", "¿Puedo platicar con un asesor?"]) {
    assert.equal(detectar(t), "AMBIGUA", t);
  }
});

test("[EQ-136] una palabra aislada o un texto sin intención de contacto no es nada", () => {
  for (const t of ["persona", "asesor", "colaborador", "humano", "Mi nombre es Persona", "¿Qué documentos debe llevar una persona extranjera?", "Hola", "Gracias por la información", "El asesor me dio la fecha", "", "   ", null, undefined, 42, {}]) {
    assert.equal(detectar(t), "NINGUNA", String(t));
  }
});

test("[EQ-136] sin sinónimos nuevos: solo la lista aprobada dispara la solicitud automática", () => {
  for (const t of ["Quiero hablar con alguien", "Quiero hablar con un humano", "Necesito un agente", "Quiero hablar con un ejecutivo", "Comuníqueme con una persona"]) {
    assert.notEqual(detectar(t), "SOLICITUD", t);
  }
});

test("[EQ-136] textos enormes no bloquean el análisis", () => {
  const largo = `${"a ".repeat(50_000)} quiero hablar con una persona`;
  assert.equal(detectar(largo), "NINGUNA", "solo se analizan los primeros 2000 caracteres");
  assert.equal(detectar(`quiero hablar con una persona ${"a ".repeat(50_000)}`), "SOLICITUD");
});

// ---------------------------------------------------------------------------
// Registro de la solicitud y evento para HU5 (flujo real por el webhook)
// ---------------------------------------------------------------------------
const payloadTexto = ({ id, body, from = "526441234567", timestamp = "1796750000" }) => ({
  entry: [{ changes: [{ value: { messages: [{ from, id, timestamp, type: "text", text: { body } }] } }] }],
});

async function armar({ colaboradorId = "col-A" } = {}) {
  const monitoreo = new RepositorioMonitoreoMemoria({
    aspirantes: [{ id: "a1", nombreCompleto: "Ana Uno", carreraSolicitada: "Derecho", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId, telefono: "+526441234567" }],
    estados: [], actividades: [],
  });
  const bus = crearBusEnMemoria();
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const modulo = crearModuloMensajeria({ bus, repositorioMonitoreo: monitoreo, rutaAspirantesJson: "/no/existe.json", reloj: () => AHORA, repositorio: repo });
  const eventos = { registrada: [], ambigua: [] };
  bus.suscribir(EVENTO_SOLICITUD_HUMANA_REGISTRADA, (e) => eventos.registrada.push(e));
  bus.suscribir(EVENTO_SOLICITUD_HUMANA_AMBIGUA, (e) => eventos.ambigua.push(e));
  let n = 0;
  const escribir = (body, id = `wamid.in${++n}`) => bus.publicar("whatsapp.webhook.recibido", {
    eventId: `w-${id}`, tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(), datos: payloadTexto({ id, body }),
  });
  const conversacion = async () => repo.obtenerConversacionAbierta("a1");
  return { monitoreo, bus, repo, modulo, eventos, escribir, conversacion };
}

test("[EQ-136] CA-04: la solicitud pasa a PENDIENTE_ASESOR, guarda una solicitud y publica UN evento para HU5", async () => {
  const e = await armar();
  await e.escribir("Hola, quiero hablar con una persona");
  const conv = await e.conversacion();
  assert.equal(conv.estado, "PENDIENTE_ASESOR");

  const [solicitud] = await e.repo.listarSolicitudesHumanas(conv.id);
  assert.equal(solicitud.expresion, "Quiero hablar con una persona");
  assert.equal(solicitud.origen, "EXPRESION");
  const mensajes = await e.repo.listarMensajes(conv.id);
  assert.equal(solicitud.mensajeId, mensajes[0].id);
  assert.equal(mensajes[0].contenido, "Hola, quiero hablar con una persona", "el original queda intacto");

  assert.equal(e.eventos.registrada.length, 1);
  const evento = e.eventos.registrada[0];
  assert.equal(evento.eventId, `solicitud_humana:${solicitud.id}`);
  assert.deepEqual(evento.datos, {
    conversacionId: conv.id, aspiranteId: "a1", colaboradorId: "col-A", cicloId: solicitud.id, mensajeId: mensajes[0].id,
    expresion: "Quiero hablar con una persona", origen: "EXPRESION", ocurrioEn: solicitud.fecha, registradaEn: solicitud.registradaEn,
  });
  assert.equal(evento.datos.ocurrioEn, new Date(1796750000 * 1000).toISOString(), "la hora es la del mensaje, no la del registro");
  assert.equal(e.eventos.ambigua.length, 0);
});

test("[EQ-136] repetir la solicitud mientras sigue pendiente no duplica solicitud ni alerta", async () => {
  const e = await armar();
  await e.escribir("Quiero hablar con una persona");
  await e.escribir("Necesito atención humana");
  await e.escribir("Pásame con una persona");
  const conv = await e.conversacion();
  assert.equal(conv.estado, "PENDIENTE_ASESOR");
  assert.equal((await e.repo.listarSolicitudesHumanas(conv.id)).length, 1);
  assert.equal(e.eventos.registrada.length, 1);
});

test("[EQ-136] un webhook reenviado por Meta no abre otro ciclo, aunque la conversación ya volviera a ACTIVA", async () => {
  const e = await armar();
  await e.escribir("Quiero hablar con una persona", "wamid.fijo");
  const conv = await e.conversacion();
  await e.repo.cambiarEstado(conv.id, "ACTIVA"); // como si un colaborador la hubiera devuelto a la IA
  await e.escribir("Quiero hablar con una persona", "wamid.fijo");
  assert.equal((await e.repo.listarSolicitudesHumanas(conv.id)).length, 1);
  assert.equal(e.eventos.registrada.length, 1);
  assert.equal((await e.conversacion()).estado, "ACTIVA", "no se vuelve a pasar a PENDIENTE por el reenvío");
});

test("[EQ-136] con un colaborador atendiendo no se registra otra solicitud", async () => {
  const e = await armar();
  await e.escribir("Hola");
  const conv = await e.conversacion();
  await e.repo.cambiarEstado(conv.id, "EN_ATENCION_HUMANA");
  await e.escribir("Quiero hablar con una persona");
  assert.equal((await e.conversacion()).estado, "EN_ATENCION_HUMANA");
  assert.equal(e.eventos.registrada.length, 0);
  assert.equal((await e.repo.listarSolicitudesHumanas(conv.id)).length, 0);
});

test("[EQ-136] tras «Devolver a la IA» una nueva solicitud abre un ciclo nuevo con su propio cicloId y alerta", async () => {
  const e = await armar();
  await e.escribir("Quiero hablar con una persona");
  const conv = await e.conversacion();
  await e.repo.cambiarEstado(conv.id, "ACTIVA");
  await e.escribir("Necesito atención humana");
  const solicitudes = await e.repo.listarSolicitudesHumanas(conv.id);
  assert.equal(solicitudes.length, 2);
  assert.notEqual(solicitudes[0].id, solicitudes[1].id);
  assert.deepEqual(e.eventos.registrada.map((x) => x.datos.cicloId), solicitudes.map((s) => s.id));
  assert.equal((await e.conversacion()).estado, "PENDIENTE_ASESOR");
});

test("[EQ-136] CA-12: la negación no registra nada y no cambia el estado", async () => {
  const e = await armar();
  await e.escribir("No necesito hablar con un asesor");
  const conv = await e.conversacion();
  assert.equal(conv.estado, "ACTIVA");
  assert.equal(e.eventos.registrada.length, 0);
  assert.equal(e.eventos.ambigua.length, 0);
});

test("[EQ-136] frase ambigua: no cambia el estado, avisa al bot una sola vez y NO crea solicitud", async () => {
  const e = await armar();
  await e.escribir("¿El asesor está disponible?", "wamid.amb");
  await e.escribir("¿El asesor está disponible?", "wamid.amb"); // reenvío
  const conv = await e.conversacion();
  assert.equal(conv.estado, "ACTIVA");
  assert.equal(e.eventos.registrada.length, 0);
  assert.equal((await e.repo.listarSolicitudesHumanas(conv.id)).length, 0);
  assert.equal(e.eventos.ambigua.length, 1);
  assert.deepEqual(Object.keys(e.eventos.ambigua[0].datos).sort(), ["aspiranteId", "conversacionId", "mensajeId", "ocurrioEn"]);
});

test("[EQ-136] la confirmación del aspirante (que gestiona el bot) registra la solicitud con origen CONFIRMACION", async () => {
  const e = await armar();
  await e.escribir("¿El asesor está disponible?");
  await e.escribir("Sí, por favor");
  const conv = await e.conversacion();
  const confirmacion = (await e.repo.listarMensajes(conv.id)).at(-1);
  const r = await e.modulo.registrarSolicitudHumana.registrar({ conversacionId: conv.id, mensajeId: confirmacion.id, origen: "CONFIRMACION" });
  assert.equal(r.registrada, true);
  assert.equal((await e.conversacion()).estado, "PENDIENTE_ASESOR");
  assert.equal(e.eventos.registrada[0].datos.origen, "CONFIRMACION");
  assert.equal(e.eventos.registrada[0].datos.expresion, null);
  assert.deepEqual(await e.modulo.registrarSolicitudHumana.registrar({ conversacionId: conv.id, mensajeId: confirmacion.id, origen: "CONFIRMACION" }), { registrada: false, motivo: "YA_REGISTRADA", solicitudId: r.solicitudId });
});

test("[EQ-136] CA-22: sin colaborador asignado queda PENDIENTE_ASESOR sin asignar y el evento lo indica", async () => {
  const e = await armar({ colaboradorId: null });
  await e.escribir("Quiero hablar con un asesor");
  const conv = await e.conversacion();
  assert.equal(conv.estado, "PENDIENTE_ASESOR");
  assert.equal(conv.colaboradorId, null, "no se asigna automáticamente a nadie");
  assert.equal(e.eventos.registrada[0].datos.colaboradorId, null);
});

test("[EQ-136] el evento usa la cartera vigente del aspirante aunque la conversación tenga una copia vieja", async () => {
  const e = await armar({ colaboradorId: "col-NUEVO" });
  await e.escribir("Hola");
  const conv = await e.conversacion();
  await e.repo.asignarColaborador(conv.id, "col-VIEJO");
  await e.escribir("Quiero hablar con una persona");
  assert.equal(e.eventos.registrada[0].datos.colaboradorId, "col-NUEVO");
});

test("[EQ-136] solo analiza mensajes del aspirante: un saliente del bot con la misma frase no dispara nada", async () => {
  const e = await armar();
  await e.escribir("Hola");
  const conv = await e.conversacion();
  const saliente = await e.repo.agregarMensaje(conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Puedes pedir: quiero hablar con una persona", estadoEntrega: "ENVIADO" });
  const r = await e.modulo.registrarSolicitudHumana.procesarRespuesta({ conversacionId: conv.id, mensajeId: saliente.id });
  assert.deepEqual(r, { resultado: "NINGUNA", registrada: false, motivo: "NO_ES_MENSAJE_DEL_ASPIRANTE" });
  assert.equal((await e.conversacion()).estado, "ACTIVA");
  assert.deepEqual(await e.modulo.registrarSolicitudHumana.procesarRespuesta({ conversacionId: conv.id, mensajeId: "no-existe" }), { resultado: "NINGUNA", registrada: false, motivo: "NO_ES_MENSAJE_DEL_ASPIRANTE" });
});

test("[EQ-136] mensajes que no son texto (imagen, audio) no se analizan", async () => {
  const e = await armar();
  await e.bus.publicar("whatsapp.webhook.recibido", {
    eventId: "w-img", tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(),
    datos: { entry: [{ changes: [{ value: { messages: [{ from: "526441234567", id: "wamid.img", timestamp: "1796750000", type: "image", image: { id: "x" } }] } }] }] },
  });
  assert.equal((await e.conversacion()).estado, "ACTIVA");
  assert.equal(e.eventos.registrada.length, 0);
});

test("[EQ-136] un error al publicar el evento no deshace el registro ni rompe el procesamiento del webhook", async () => {
  const e = await armar();
  e.bus.suscribir(EVENTO_SOLICITUD_HUMANA_REGISTRADA, () => { throw new Error("consumidor de HU5 caído"); });
  await e.escribir("Quiero hablar con una persona");
  assert.equal((await e.conversacion()).estado, "PENDIENTE_ASESOR");
  assert.equal((await e.repo.listarSolicitudesHumanas((await e.conversacion()).id)).length, 1);
});

test("[EQ-136] repositorio: registrarSolicitudHumana es idempotente por mensaje y valida lo mínimo", async () => {
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const conv = await repo.crearConversacion({ aspiranteId: "a1", colaboradorId: "c" });
  const a = await repo.registrarSolicitudHumana({ conversacionId: conv.id, aspiranteId: "a1", mensajeId: "m1", expresion: "x" });
  const b = await repo.registrarSolicitudHumana({ conversacionId: conv.id, aspiranteId: "a1", mensajeId: "m1", expresion: "y" });
  assert.equal(a.id, b.id);
  assert.equal(b.expresion, "x");
  assert.equal((await repo.obtenerSolicitudHumanaPorMensaje("m1")).id, a.id);
  assert.equal(await repo.obtenerSolicitudHumanaPorMensaje("nada"), null);
  await assert.rejects(repo.registrarSolicitudHumana({ conversacionId: conv.id, aspiranteId: "a1" }), /mensajeId/);
  await assert.rejects(repo.registrarSolicitudHumana({ conversacionId: "nada", aspiranteId: "a1", mensajeId: "m2" }), /No existe la conversación/);
});

// ---------------------------------------------------------------------------
// Integración con las demás piezas de HU4
// ---------------------------------------------------------------------------
test("[EQ-136] con la solicitud pendiente el asesor puede tomar la conversación (la caja ya estaba desbloqueada) y el ciclo se cierra", async () => {
  const e = await armar();
  await e.escribir("Quiero hablar con una persona");
  const conv = await e.conversacion();
  await e.repo.agregarMensaje(conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Claro, ya registré tu solicitud", estadoEntrega: "ENVIADO", whatsappMessageId: "wamid.conf", fechaEnvio: new Date(1796750000 * 1000 + 30_000).toISOString() });
  const chat = crearModuloChat({
    repositorioMensajeria: e.repo, repositorioMonitoreo: e.monitoreo, bus: e.bus, reloj: () => AHORA,
    proveedorWhatsApp: crearProveedorWhatsAppSimulado({ reloj: () => new Date(1796750000 * 1000 + 60_000) }), procesarEstadosEntrega: e.modulo.procesarEstadosEntrega,
  });
  const tomada = await chat.intervencion.tomar({ colaboradorId: "col-A", conversacionId: conv.id });
  assert.equal(tomada.conversacion.estado, "EN_ATENCION_HUMANA");
  await chat.intervencion.devolverIA({ colaboradorId: "col-A", conversacionId: conv.id });
  await e.escribir("Necesito atención humana");
  assert.equal(e.eventos.registrada.length, 2, "ciclo nuevo tras devolver a la IA");
  assert.equal((await e.conversacion()).estado, "PENDIENTE_ASESOR");
});
