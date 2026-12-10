/**
 * EQ-137 (HU4-11) · El bot responde con el conocimiento de HU10 (EQ-154), aplica la contingencia y escala a HU5.
 * Reglas: EQ-127 §4.8–§4.11 (CA-05, CA-06, CA-09, CA-11), docs/decisiones/EQ-154_consulta_faq_bot.md y EQ-161 §3.2.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { RepositorioMonitoreoMemoria } from "../src/modulos/monitoreo/infraestructura/repositorio-monitoreo-memoria.js";
import { RepositorioMensajeriaMemoria, crearModuloMensajeria, RegistrarSolicitudHumanaCasoUso, EVENTO_SOLICITUD_HUMANA_REGISTRADA } from "../src/modulos/mensajeria/index.js";
import { crearModuloConocimiento } from "../src/modulos/conocimiento/index.js";
import {
  crearModuloChat, ResponderComoBotCasoUso, TEXTOS_BOT, EVENTO_CONTINGENCIA_BOT, EVENTO_MENSAJE_ENVIADO, clasificarRespuestaAclaracion, esMensajeDeCortesia,
} from "../src/modulos/chat/index.js";
import { crearProveedorWhatsAppSimulado, ErrorWhatsApp } from "../src/modulos/whatsapp/index.js";
import { crearConsumidorEventosHU4, RepositorioAlertasMemoria, TIPO_CONTINGENCIA_BOT, TIPO_SOLICITUD_HUMANA } from "../src/modulos/alertas/index.js";

const AHORA = new Date("2026-12-09T17:00:00Z");
const FAQ = "¿Dónde entrego mi certificado?";
const FAQ_SIN_RESPUESTA = "¿Cuánto cuesta el estacionamiento del campus?";

async function armar({ telefono = "+526441234567", colaboradorId = "col-A", consultaFaq, proveedor, esperar = async () => {}, textoConfirmacionSolicitud, conBot = true } = {}) {
  const monitoreo = new RepositorioMonitoreoMemoria({
    aspirantes: [{ id: "a1", nombreCompleto: "Ana Uno", carreraSolicitada: "Ingeniería en Software", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId, telefono }],
    estados: [], actividades: [],
  });
  const bus = crearBusEnMemoria();
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const mensajeria = crearModuloMensajeria({ bus, repositorioMonitoreo: monitoreo, rutaAspirantesJson: "/no/existe.json", reloj: () => AHORA, repositorio: repo });
  const conocimiento = crearModuloConocimiento();
  const whatsapp = proveedor ?? crearProveedorWhatsAppSimulado({ reloj: () => AHORA });
  const envios = [];
  const original = whatsapp.enviarTexto.bind(whatsapp);
  whatsapp.enviarTexto = async (s) => { envios.push(s); return original(s); };
  const chat = crearModuloChat({
    repositorioMensajeria: repo, repositorioMonitoreo: monitoreo, bus, reloj: () => AHORA, proveedorWhatsApp: whatsapp,
    procesarEstadosEntrega: mensajeria.procesarEstadosEntrega, esperarBot: esperar, textoConfirmacionSolicitud,
    ...(conBot ? { consultaFaq: consultaFaq ?? conocimiento.consultaBot, registrarSolicitudHumana: mensajeria.registrarSolicitudHumana } : {}),
  });
  const eventos = { contingencia: [], solicitud: [], enviado: [] };
  bus.suscribir(EVENTO_CONTINGENCIA_BOT, (e) => eventos.contingencia.push(e));
  bus.suscribir(EVENTO_SOLICITUD_HUMANA_REGISTRADA, (e) => eventos.solicitud.push(e));
  bus.suscribir(EVENTO_MENSAJE_ENVIADO, (e) => eventos.enviado.push(e));
  let n = 0;
  const escribir = (body, id = `wamid.in${++n}`) => bus.publicar("whatsapp.webhook.recibido", {
    eventId: `w-${id}`, tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(),
    datos: { entry: [{ changes: [{ value: { messages: [{ from: "526441234567", id, timestamp: String(Math.floor(AHORA.getTime() / 1000)), type: "text", text: { body } }] } }] }] },
  });
  const conversacion = () => repo.obtenerConversacionAbierta("a1");
  const mensajes = async () => repo.listarMensajes((await conversacion()).id);
  const salientes = async () => (await mensajes()).filter((m) => m.direccion === "SALIENTE");
  return { monitoreo, bus, repo, mensajeria, conocimiento, whatsapp, envios, chat, eventos, escribir, conversacion, mensajes, salientes };
}

// ---------------------------------------------------------------------------
test("[EQ-137] una pregunta con respuesta en HU10 se contesta con esa respuesta, como BOT_IA, sin inventar nada", async () => {
  const e = await armar();
  await e.escribir(FAQ);
  const [respuesta] = await e.salientes();
  const [entrante] = await e.mensajes();
  assert.equal(respuesta.remitenteTipo, "BOT_IA");
  assert.match(respuesta.contenido, /Registro Escolar/);
  assert.equal(respuesta.enRespuestaA, entrante.id);
  assert.equal(respuesta.origenBot, "FAQ");
  assert.equal(respuesta.estadoEntrega, "ENVIADO");
  assert.equal(e.envios.length, 1);
  assert.equal(e.envios[0].telefono, "+526441234567");
  assert.equal(e.envios[0].ultimoEntranteEn, entrante.fechaEnvio);
  assert.equal((await e.conversacion()).estado, "ACTIVA");
  assert.equal(e.eventos.contingencia.length, 0);
  assert.equal(e.eventos.enviado.length, 1, "avisa al canal en tiempo real");
  assert.equal(e.eventos.enviado[0].datos.actorId, "BOT_IA");
  assert.equal(e.eventos.enviado[0].datos.mensaje.id, respuesta.id);
  assert.equal(e.eventos.enviado[0].datos.tomoConversacion, false);
});

test("[EQ-137] sin respuesta confiable: contingencia honesta al aspirante y evento para HU5 (una vez por mensaje)", async () => {
  const e = await armar();
  await e.escribir(FAQ_SIN_RESPUESTA, "wamid.sin");
  const [respuesta] = await e.salientes();
  assert.equal(respuesta.contenido, TEXTOS_BOT.CONTINGENCIA);
  assert.equal(respuesta.origenBot, "CONTINGENCIA");
  assert.equal((await e.conversacion()).estado, "ACTIVA", "la contingencia no cambia el estado");

  assert.equal(e.eventos.contingencia.length, 1);
  const [entrante] = await e.mensajes();
  const evento = e.eventos.contingencia[0];
  assert.equal(evento.eventId, `contingencia:${entrante.id}`);
  assert.equal(evento.datos.conversacionId, entrante.conversacionId);
  assert.equal(evento.datos.aspiranteId, "a1");
  assert.equal(evento.datos.colaboradorId, "col-A");
  assert.equal(evento.datos.mensajeId, entrante.id);
  assert.equal(evento.datos.ocurrioEn, entrante.fechaEnvio);
  assert.equal(evento.datos.texto, FAQ_SIN_RESPUESTA);
  assert.ok(["UMBRAL_NO_ALCANZADO", "SIN_COINCIDENCIA_APLICABLE"].includes(evento.datos.motivoFaq));
  if ("puntuacion" in evento.datos) assert.equal(typeof evento.datos.puntuacion, "number");
});

test("[EQ-137] un webhook reenviado no hace que el bot conteste ni escale dos veces", async () => {
  const e = await armar();
  await e.escribir(FAQ_SIN_RESPUESTA, "wamid.dup");
  await e.escribir(FAQ_SIN_RESPUESTA, "wamid.dup");
  assert.equal((await e.salientes()).length, 1);
  assert.equal(e.envios.length, 1);
  assert.equal(e.eventos.contingencia.length, 1);
  const [entrante] = await e.mensajes();
  assert.deepEqual(await e.chat.bot.responder({ conversacionId: entrante.conversacionId, mensajeId: entrante.id }), { accion: "OMITIDO", motivo: "YA_RESPONDIDO" });
});

test("[EQ-137] CA-09: con un colaborador atendiendo el bot calla y no escala; en PENDIENTE_ASESOR sigue con las FAQ (§4.9)", async () => {
  const e = await armar();
  await e.escribir("Hola");
  const conv = await e.conversacion();
  await e.repo.cambiarEstado(conv.id, "EN_ATENCION_HUMANA");
  await e.escribir(FAQ);
  await e.escribir(FAQ_SIN_RESPUESTA);
  assert.equal((await e.salientes()).length, 0);
  assert.equal(e.envios.length, 0);
  assert.equal(e.eventos.contingencia.length, 0);

  await e.repo.cambiarEstado(conv.id, "PENDIENTE_ASESOR");
  await e.escribir(FAQ);
  assert.match((await e.salientes())[0].contenido, /Registro Escolar/);
  assert.equal((await e.conversacion()).estado, "PENDIENTE_ASESOR");
});

test("[EQ-137] conversación cerrada u otros remitentes: el bot no actúa", async () => {
  const e = await armar();
  await e.escribir("Hola");
  const conv = await e.conversacion();
  const saliente = await e.repo.agregarMensaje(conv.id, { direccion: "SALIENTE", remitenteTipo: "COLABORADOR", contenido: FAQ, estadoEntrega: "ENVIADO" });
  assert.deepEqual(await e.chat.bot.responder({ conversacionId: conv.id, mensajeId: saliente.id }), { accion: "OMITIDO", motivo: "NO_ES_MENSAJE_DEL_ASPIRANTE" });
  assert.deepEqual(await e.chat.bot.responder({ conversacionId: "no-existe", mensajeId: "x" }), { accion: "OMITIDO", motivo: "CONVERSACION_INEXISTENTE" });
  assert.deepEqual(await e.chat.bot.responder({}), { accion: "OMITIDO", motivo: "EVENTO_INCOMPLETO" });
  await e.repo.cambiarEstado(conv.id, "CERRADA");
  const entrante = await e.repo.agregarMensaje(conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: FAQ });
  assert.deepEqual(await e.chat.bot.responder({ conversacionId: conv.id, mensajeId: entrante.id }), { accion: "OMITIDO", motivo: "ESTADO_CERRADA" });
});

// ---------------------------------------------------------------------------
// Solicitud de una persona (§4.10)
// ---------------------------------------------------------------------------
test("[EQ-137] solicitud sola: un único mensaje con el texto A aprobado; pasa a PENDIENTE_ASESOR y avisa a HU5", async () => {
  const e = await armar();
  await e.escribir("Quiero hablar con una persona");
  const salientes = await e.salientes();
  assert.equal(salientes.length, 1);
  assert.equal(salientes[0].contenido, "Claro, ya registré tu solicitud para que un colaborador continúe la conversación contigo. Mientras tanto, también puedo ayudarte con preguntas frecuentes.");
  assert.equal(salientes[0].origenBot, "CONFIRMACION_SOLICITUD");
  assert.equal((await e.conversacion()).estado, "PENDIENTE_ASESOR");
  assert.equal(e.eventos.solicitud.length, 1);
  assert.equal(e.eventos.contingencia.length, 0, "no preguntó nada: no hay contingencia");
});

test("[EQ-137] §4.10: solicitud + pregunta con respuesta = UN solo mensaje combinado", async () => {
  const e = await armar();
  await e.escribir(`Quiero hablar con una persona. ${FAQ}`);
  const salientes = await e.salientes();
  assert.equal(salientes.length, 1, "no se mandan dos mensajes");
  assert.ok(salientes[0].contenido.startsWith(TEXTOS_BOT.CONFIRMACION_DENTRO_DE_HORARIO));
  assert.match(salientes[0].contenido, /Registro Escolar/);
  assert.equal(e.eventos.solicitud.length, 1);
  assert.equal(e.eventos.contingencia.length, 0);
  assert.equal((await e.conversacion()).estado, "PENDIENTE_ASESOR");
});

test("[EQ-137] §4.10.5: solicitud + pregunta sin respuesta confiable = confirmación + contingencia en un mensaje, con evento de contingencia", async () => {
  const e = await armar();
  await e.escribir(`Necesito atención humana, ${FAQ_SIN_RESPUESTA}`);
  const salientes = await e.salientes();
  assert.equal(salientes.length, 1);
  assert.equal(salientes[0].contenido, `${TEXTOS_BOT.CONFIRMACION_DENTRO_DE_HORARIO}\n\n${TEXTOS_BOT.CONTINGENCIA}`);
  assert.equal(e.eventos.solicitud.length, 1);
  assert.equal(e.eventos.contingencia.length, 1);
  assert.equal(e.eventos.contingencia[0].datos.texto.includes("estacionamiento"), true);
  assert.equal(e.eventos.contingencia[0].datos.texto.includes("atencion humana"), false, "la expresión de solicitud no cuenta como pregunta");
});

test("[EQ-137] CA-06: repetir la solicitud mientras sigue pendiente no genera otra confirmación (sí responde la FAQ)", async () => {
  const e = await armar();
  await e.escribir("Quiero hablar con una persona");
  await e.escribir("Necesito atención humana");
  assert.equal((await e.salientes()).length, 1, "solo la primera confirmación");
  await e.escribir(`Pásame con una persona. ${FAQ}`);
  const salientes = await e.salientes();
  assert.equal(salientes.length, 2);
  assert.equal(salientes[1].contenido.includes(TEXTOS_BOT.CONFIRMACION_DENTRO_DE_HORARIO), false);
  assert.match(salientes[1].contenido, /Registro Escolar/);
  assert.equal(e.eventos.solicitud.length, 1);
});

test("[EQ-137] la confirmación y el registro funcionan aunque EQ-136 no estuviera suscrito antes (idempotente, sin orden entre suscriptores)", async () => {
  const monitoreo = new RepositorioMonitoreoMemoria({ aspirantes: [{ id: "a1", nombreCompleto: "Ana", carreraSolicitada: "Derecho", colaboradorId: "col-A", telefono: "+526441234567" }], estados: [], actividades: [] });
  const bus = crearBusEnMemoria();
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const mensajeria = crearModuloMensajeria({ repositorioMonitoreo: monitoreo, rutaAspirantesJson: "/no/existe.json", reloj: () => AHORA, repositorio: repo, bus: crearBusEnMemoria() }); // bus aparte: su 136 no escucha este bus
  const solicitudes = new RegistrarSolicitudHumanaCasoUso({ repositorioMensajeria: repo, repositorioMonitoreo: monitoreo, bus, reloj: () => AHORA });
  const chat = crearModuloChat({
    repositorioMensajeria: repo, repositorioMonitoreo: monitoreo, bus, reloj: () => AHORA, proveedorWhatsApp: crearProveedorWhatsAppSimulado({ reloj: () => AHORA }),
    consultaFaq: crearModuloConocimiento().consultaBot, registrarSolicitudHumana: solicitudes,
  });
  const conv = await repo.crearConversacion({ aspiranteId: "a1", colaboradorId: "col-A" });
  const m = await repo.agregarMensaje(conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Quiero hablar con un asesor", fechaEnvio: AHORA.toISOString() });
  await bus.publicar("mensajeria.respuesta_recibida", { eventId: "x", conversacionId: conv.id, aspiranteId: "a1", mensajeId: m.id });
  assert.equal((await repo.obtenerConversacionPorId(conv.id)).estado, "PENDIENTE_ASESOR");
  assert.equal((await repo.listarSolicitudesHumanas(conv.id)).length, 1);
  assert.equal((await repo.listarMensajes(conv.id)).filter((x) => x.remitenteTipo === "BOT_IA").length, 1);
  void mensajeria; void chat;
});

// ---------------------------------------------------------------------------
// Frase ambigua (CA-11)
// ---------------------------------------------------------------------------
test("[EQ-137] CA-11: frase ambigua → pide confirmación sin cambiar el estado; «sí» registra la solicitud (CONFIRMACION) y confirma", async () => {
  const e = await armar();
  await e.escribir("¿El asesor está disponible?");
  let salientes = await e.salientes();
  assert.equal(salientes[0].contenido, "¿Quieres que un colaborador continúe la conversación contigo?");
  assert.equal(salientes[0].origenBot, "ACLARACION_SOLICITUD");
  assert.equal((await e.conversacion()).estado, "ACTIVA");
  assert.equal(e.eventos.solicitud.length, 0);

  await e.escribir("Sí, por favor");
  salientes = await e.salientes();
  assert.equal(salientes.length, 2);
  assert.equal(salientes[1].contenido, TEXTOS_BOT.CONFIRMACION_DENTRO_DE_HORARIO);
  assert.equal((await e.conversacion()).estado, "PENDIENTE_ASESOR");
  assert.equal(e.eventos.solicitud.length, 1);
  assert.equal(e.eventos.solicitud[0].datos.origen, "CONFIRMACION");
  assert.equal(e.eventos.contingencia.length, 0);
});

test("[EQ-137] frase ambigua → «no» no registra nada y no se insiste; otra pregunta sigue el flujo normal y anula la aclaración", async () => {
  const e = await armar();
  await e.escribir("Mi hermano habló con un asesor");
  await e.escribir("No gracias");
  assert.equal((await e.salientes()).length, 1);
  assert.equal(e.eventos.solicitud.length, 0);
  assert.equal((await e.conversacion()).estado, "ACTIVA");

  const e2 = await armar();
  await e2.escribir("¿El asesor está disponible?");
  await e2.escribir(FAQ);
  const salientes = await e2.salientes();
  assert.match(salientes[1].contenido, /Registro Escolar/);
  await e2.escribir("sí");  // la aclaración ya no está pendiente: ya hubo otra respuesta del bot
  assert.equal(e2.eventos.solicitud.length, 0);
  assert.equal((await e2.conversacion()).estado, "ACTIVA");
});

test("[EQ-137] un «sí» sin aclaración previa no registra nada", async () => {
  const e = await armar();
  await e.escribir("sí");
  assert.equal(e.eventos.solicitud.length, 0);
  assert.equal((await e.salientes()).length, 0, "es una cortesía, no una pregunta");
});

test("[EQ-137] clasificador de la respuesta a la aclaración y de cortesías", () => {
  for (const t of ["Sí", "si por favor", "Claro", "Claro que sí!", "de acuerdo", "OK"]) assert.equal(clasificarRespuestaAclaracion(t), "AFIRMATIVA", t);
  for (const t of ["No", "no gracias", "Ahorita no", "no, gracias"]) assert.equal(clasificarRespuestaAclaracion(t), "NEGATIVA", t);
  for (const t of ["", "sí pero antes dime dónde entrego el certificado", "no sé", "¿Dónde entrego?"]) assert.equal(clasificarRespuestaAclaracion(t), "OTRA", t);
  for (const t of ["Hola", "Buenos días", "hola, buenas tardes", "Gracias!", "ok gracias", "Hasta luego", "Que tengas buen día", "sí", "No", "claro"]) assert.equal(esMensajeDeCortesia(t), true, t);
  for (const t of ["Hola, ¿dónde entrego mi certificado?", "gracias pero tengo otra duda", "información", "¿Qué día?", ""]) assert.equal(esMensajeDeCortesia(t), false, t);
});

// ---------------------------------------------------------------------------
// Qué NO responde el bot
// ---------------------------------------------------------------------------
test("[EQ-137] saludos y agradecimientos no se responden ni generan contingencia; una palabra suelta sí (CONSULTA_INSUFICIENTE)", async () => {
  const e = await armar();
  for (const t of ["Hola", "Buenos días", "Gracias", "ok"]) await e.escribir(t);
  assert.equal((await e.salientes()).length, 0);
  assert.equal(e.eventos.contingencia.length, 0);
  await e.escribir("Información");
  assert.equal((await e.salientes())[0].origenBot, "CONTINGENCIA");
  assert.equal(e.eventos.contingencia.length, 1);
});

test("[EQ-137] imágenes, audios y otros tipos no soportados no se interpretan", async () => {
  const e = await armar();
  await e.bus.publicar("whatsapp.webhook.recibido", { eventId: "wi", tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(), datos: { entry: [{ changes: [{ value: { messages: [{ from: "526441234567", id: "wamid.img", timestamp: "1796750000", type: "image", image: { id: "x" } }] } }] }] } });
  assert.equal((await e.salientes()).length, 0);
  assert.equal(e.eventos.contingencia.length, 0);
});

// ---------------------------------------------------------------------------
// Contrato con EQ-154 y robustez
// ---------------------------------------------------------------------------
test("[EQ-137] consulta a HU10 con la carrera del aspirante como contexto y pregunta acotada; sin la expresión de solicitud", async () => {
  const llamadas = [];
  const consultaFaq = { async consultar(entrada) { llamadas.push(entrada); return { respuestaUtilizable: true, coincidencia: { respuesta: "R" }, motivo: null }; } };
  const e = await armar({ consultaFaq });
  await e.escribir(`Quiero hablar con una persona ${FAQ}`);
  await e.escribir(`${"x".repeat(600)}`);
  assert.deepEqual(llamadas[0], { pregunta: "donde entrego mi certificado", programaOProceso: "Ingeniería en Software" });
  assert.equal(llamadas[1].pregunta.length, 500);
});

test("[EQ-137] si el servicio de conocimiento falla NO se inventa una respuesta: contingencia y escalamiento", async () => {
  const consultaFaq = { async consultar() { throw new Error("catálogo caído"); } };
  const e = await armar({ consultaFaq });
  const error = console.error; console.error = () => {};
  try { await e.escribir(FAQ); } finally { console.error = error; }
  assert.equal((await e.salientes())[0].contenido, TEXTOS_BOT.CONTINGENCIA);
  assert.equal(e.eventos.contingencia[0].datos.motivoFaq, "ERROR_CONOCIMIENTO");
  assert.equal("puntuacion" in e.eventos.contingencia[0].datos, false);
});

test("[EQ-137] WhatsApp con falla transitoria: reintenta con espera y la respuesta sale; los datos quedan una sola vez", async () => {
  const proveedor = crearProveedorWhatsAppSimulado({ reloj: () => AHORA });
  let intentos = 0;
  const enviar = proveedor.enviarTexto.bind(proveedor);
  proveedor.enviarTexto = async (s) => { if (++intentos < 3) throw new ErrorWhatsApp("RED_NO_DISPONIBLE", "sin red", { reintentable: true }); return enviar(s); };
  const esperas = [];
  const e = await armar({ proveedor, esperar: async (ms) => { esperas.push(ms); } });
  await e.escribir(FAQ);
  assert.equal(intentos, 3);
  assert.deepEqual(esperas, [300, 1000]);
  assert.equal((await e.salientes()).length, 1);
});

test("[EQ-137] si WhatsApp sigue fallando no se guarda ningún mensaje, no se rompe nada y la contingencia igual se escala", async () => {
  const proveedor = crearProveedorWhatsAppSimulado({ reloj: () => AHORA });
  proveedor.simularIndisponibilidad(true);
  const e = await armar({ proveedor });
  const error = console.error; console.error = () => {};
  try { await e.escribir(FAQ_SIN_RESPUESTA); } finally { console.error = error; }
  assert.equal((await e.salientes()).length, 0);
  assert.equal(e.eventos.contingencia.length, 1, "HU5 se entera aunque el aspirante no recibiera el aviso");
  assert.equal(e.eventos.enviado.length, 0);
});

test("[EQ-137] un rechazo definitivo (no reintentable) no se reintenta", async () => {
  const proveedor = crearProveedorWhatsAppSimulado({ reloj: () => AHORA });
  proveedor.simularRechazoSiguiente();
  const e = await armar({ proveedor });
  const error = console.error; console.error = () => {};
  try { await e.escribir(FAQ); } finally { console.error = error; }
  assert.equal(e.envios.length, 1);
  assert.equal((await e.salientes()).length, 0);
});

test("[EQ-137] aspirante sin teléfono válido: no revienta, no envía y la contingencia se escala", async () => {
  const e = await armar({ telefono: "6441234567" });
  const aviso = console.warn; console.warn = () => {};
  try { await e.escribir(FAQ_SIN_RESPUESTA); } finally { console.warn = aviso; }
  assert.equal(e.envios.length, 0);
  assert.equal(e.eventos.contingencia.length, 1);
});

test("[EQ-137] EQ-138 podrá cambiar el texto de confirmación (fuera de horario) sin tocar al bot", async () => {
  const e = await armar({ textoConfirmacionSolicitud: (mensaje) => `Texto de prueba para ${mensaje.id.length > 0 ? "fuera de horario" : ""}` });
  await e.escribir("Quiero hablar con una persona");
  assert.equal((await e.salientes())[0].contenido, "Texto de prueba para fuera de horario");
});

test("[EQ-137] sin consulta de FAQ, sin proveedor con texto o sin bus no hay bot, pero el chat sigue funcionando", async () => {
  const e = await armar({ conBot: false });
  assert.equal(e.chat.bot, null);
  await e.escribir(FAQ);
  assert.equal((await e.salientes()).length, 0);
  assert.throws(() => new ResponderComoBotCasoUso({ repositorioMensajeria: e.repo, repositorioMonitoreo: e.monitoreo, proveedorWhatsApp: {}, consultaFaq: {}, registrarSolicitudHumana: {} }), /enviarTexto/);
});

// ---------------------------------------------------------------------------
// Integración con HU5, la caja (EQ-134) y el servidor
// ---------------------------------------------------------------------------
test("[EQ-137] el consumidor REAL de alertas de HU5 acepta el evento: una alerta CONTINGENCIA_BOT por mensaje, combinada con la solicitud humana", async () => {
  const e = await armar();
  const repositorio = new RepositorioAlertasMemoria();
  const consumidor = crearConsumidorEventosHU4({
    repositorio, reloj: () => AHORA, resolverDestino: async (_aspirante, alias) => ({ colaboradorId: alias === "col-A" ? "00000252115" : alias, campus: "Campus Obregón Náinari" }),
    obtenerMensaje: async () => null, registrarError: (m) => assert.fail(m),
  });
  e.bus.suscribir(TIPO_CONTINGENCIA_BOT, consumidor.manejadorPara(TIPO_CONTINGENCIA_BOT));
  e.bus.suscribir(TIPO_SOLICITUD_HUMANA, consumidor.manejadorPara(TIPO_SOLICITUD_HUMANA));

  await e.escribir(FAQ_SIN_RESPUESTA, "wamid.h5a");
  await e.escribir(FAQ_SIN_RESPUESTA, "wamid.h5a"); // reentrega: sigue siendo una
  let { alertas } = await repositorio.listarPendientes({ colaboradorId: "00000252115" });
  assert.equal(alertas.length, 1);
  assert.equal(alertas[0].motivo, "CONTINGENCIA_BOT");
  assert.equal(alertas[0].detalle.pregunta, FAQ_SIN_RESPUESTA);

  await e.escribir(`Quiero hablar con un asesor, ${FAQ_SIN_RESPUESTA}`, "wamid.h5b"); // mismo mensaje: solicitud + contingencia
  ({ alertas } = await repositorio.listarPendientes({ colaboradorId: "00000252115" }));
  assert.equal(alertas.length, 2, "una por mensaje; la del mensaje combinado es una sola");
  assert.ok(alertas.some((a) => a.motivo === "SOLICITUD_HUMANA"));
});

test("[EQ-137] la respuesta del bot confirmada ENVIADO desbloquea la caja del asesor (EQ-134) y aparece en el historial REST", { timeout: 20000 }, async () => {
  const monitoreo = new RepositorioMonitoreoMemoria({
    aspirantes: [{ id: "a1", nombreCompleto: "Ana Uno", carreraSolicitada: "Derecho", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId: "colab-001", telefono: "+526441234567" }],
    estados: [], actividades: [],
  });
  const bus = crearBusEnMemoria();
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const moduloMensajeria = crearModuloMensajeria({ bus, repositorioMonitoreo: monitoreo, rutaAspirantesJson: "/no/existe.json", reloj: () => AHORA, repositorio: repo });
  const servidor = crearServidor({
    busEventos: bus, moduloMonitoreo: { repositorio: monitoreo, cartera: {}, enrutador: async () => false }, moduloMensajeria,
    proveedorWhatsApp: crearProveedorWhatsAppSimulado({ reloj: () => AHORA }), reloj: () => AHORA.getTime(),
  });
  await new Promise((resolve, reject) => { servidor.once("error", reject); servidor.listen(0, "127.0.0.1", resolve); });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    const login = await fetch(`${base}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: "00000252115", password: "Password123!" }) });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const pedir = async (ruta) => (await fetch(base + ruta, { headers: { Cookie: cookie } })).json();
    const conv = await repo.crearConversacion({ aspiranteId: "a1", colaboradorId: "colab-001" });
    const m = await repo.agregarMensaje(conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: FAQ, fechaEnvio: AHORA.toISOString() });

    assert.equal((await pedir(`/api/v1/chat/conversaciones/${conv.id}/caja`)).caja.habilitada, false);
    await bus.publicar("mensajeria.respuesta_recibida", { eventId: "r1", conversacionId: conv.id, aspiranteId: "a1", mensajeId: m.id });

    const historial = await pedir(`/api/v1/chat/conversaciones/${conv.id}/mensajes`);
    const bot = historial.mensajes.at(-1);
    assert.deepEqual([bot.remitenteTipo, bot.direccion, bot.estadoEntrega], ["BOT_IA", "SALIENTE", "ENVIADO"]);
    assert.match(bot.contenido, /Registro Escolar/);
    assert.equal(JSON.stringify(historial).includes("enRespuestaA"), false, "campos internos del bot no salen al navegador");
    assert.equal((await pedir(`/api/v1/chat/conversaciones/${conv.id}/caja`)).caja.habilitada, true);
  } finally { await new Promise((resolve) => servidor.close(resolve)); }
});
