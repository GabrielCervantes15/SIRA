/**
 * EQ-135 (HU4-9) · Envío del asesor: pausar IA, enviar por WhatsApp, registrar intervención, publicar evento
 * y devolver la conversación a la IA. Decisión: enviar TOMA la conversación automáticamente (misma transición
 * que el botón «Tomar conversación»); si otra persona tiene el control, la caja está bloqueada.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { RepositorioMonitoreoMemoria } from "../src/modulos/monitoreo/infraestructura/repositorio-monitoreo-memoria.js";
import { RepositorioMensajeriaMemoria, crearModuloMensajeria, evaluarCaja } from "../src/modulos/mensajeria/index.js";
import { crearModuloChat, ErrorChat, telefonoParaEnvio, EVENTO_MENSAJE_ENVIADO, EVENTO_CONVERSACION_TOMADA, EVENTO_CONVERSACION_DEVUELTA_IA } from "../src/modulos/chat/index.js";
import { crearProveedorWhatsAppSimulado, crearPayloadEstadoMeta, ErrorWhatsApp } from "../src/modulos/whatsapp/index.js";

const AHORA = new Date("2026-12-08T17:00:00Z");
const hace = (h) => new Date(AHORA.getTime() - h * 3_600_000).toISOString();
const rechaza = (promesa, status, codigo, motivo) => assert.rejects(promesa, (e) => {
  assert.ok(e instanceof ErrorChat, String(e));
  assert.equal(e.status, status);
  assert.equal(e.codigo, codigo);
  if (motivo) assert.equal(e.detalle.motivo, motivo);
  return true;
});

async function armar({ proveedor, telefono = "+526441234567", entranteHace = 1, respuestaBot = "ENVIADO" } = {}) {
  const monitoreo = new RepositorioMonitoreoMemoria({
    aspirantes: [
      { id: "a1", nombreCompleto: "Ana Uno", carreraSolicitada: "Derecho", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId: "col-A", telefono, fechaUltimaActividad: "2026-11-01T10:00:00Z" },
      { id: "b1", nombreCompleto: "Beto Otro", carreraSolicitada: "Derecho", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId: "col-B", telefono: "+526449990000" },
    ],
    estados: [], actividades: [],
  });
  const bus = crearBusEnMemoria();
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const mensajeria = crearModuloMensajeria({ bus, repositorioMonitoreo: monitoreo, rutaAspirantesJson: "/no/existe.json", reloj: () => AHORA, repositorio: repo });
  const whatsapp = proveedor ?? crearProveedorWhatsAppSimulado({ reloj: () => AHORA });
  const llamadas = [];
  const original = whatsapp.enviarTexto.bind(whatsapp);
  whatsapp.enviarTexto = async (s) => { llamadas.push(s); return original(s); };
  const chat = crearModuloChat({ repositorioMensajeria: repo, repositorioMonitoreo: monitoreo, bus, reloj: () => AHORA, proveedorWhatsApp: whatsapp, procesarEstadosEntrega: mensajeria.procesarEstadosEntrega });
  const conv = await repo.crearConversacion({ aspiranteId: "a1", colaboradorId: "col-A" });
  if (entranteHace !== null) await repo.agregarMensaje(conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola", fechaEnvio: hace(entranteHace) });
  if (respuestaBot) await repo.agregarMensaje(conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola, ¿en qué te ayudo?", estadoEntrega: respuestaBot, whatsappMessageId: "wamid.bot", fechaEnvio: hace(entranteHace - 0.01) });
  const eventos = {};
  for (const tipo of [EVENTO_MENSAJE_ENVIADO, EVENTO_CONVERSACION_TOMADA, EVENTO_CONVERSACION_DEVUELTA_IA]) {
    eventos[tipo] = [];
    bus.suscribir(tipo, (e) => eventos[tipo].push(e));
  }
  const enviar = (contenido = "Hola Ana, soy tu asesor", extra = {}) => chat.intervencion.enviar({ colaboradorId: "col-A", conversacionId: conv.id, contenido, ...extra });
  const estado = async () => (await repo.obtenerConversacionPorId(conv.id)).estado;
  const acciones = async () => (await repo.listarIntervenciones(conv.id)).map((i) => i.accion);
  return { chat, repo, bus, monitoreo, whatsapp, llamadas, conv, eventos, enviar, estado, acciones, mensajeria };
}

// ---------------------------------------------------------------------------
test("[EQ-135] enviar desde ACTIVA: pausa la IA, envía, guarda, registra TOMAR + ENVIAR y publica los eventos", async () => {
  const e = await armar();
  assert.equal(await e.estado(), "ACTIVA");
  await e.repo.agregarMensaje(e.conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "¿Me ayudan?", fechaEnvio: hace(0.5) });
  const r = await e.enviar("  Hola Ana, soy tu asesor  ");

  assert.equal(r.tomoConversacion, true);
  assert.equal(r.duplicado, false);
  assert.equal(await e.estado(), "EN_ATENCION_HUMANA", "IA pausada");
  assert.equal(r.conversacion.estado, "EN_ATENCION_HUMANA");
  assert.equal(r.conversacion.noLeidos, 0, "contestar implica haber leído");
  assert.deepEqual(r.caja, { habilitada: true, motivo: null }, "quien tiene el control puede seguir escribiendo");
  assert.equal(r.totalNoLeidos, 0);

  // Salió por WhatsApp con el teléfono del aspirante y la ventana abierta por su último mensaje.
  assert.equal(e.llamadas.length, 1);
  assert.equal(e.llamadas[0].telefono, "+526441234567");
  assert.equal(e.llamadas[0].texto, "Hola Ana, soy tu asesor");
  assert.equal(e.llamadas[0].ultimoEntranteEn, hace(0.5));

  const mensajes = await e.repo.listarMensajes(e.conv.id);
  const enviado = mensajes.at(-1);
  assert.deepEqual([enviado.direccion, enviado.remitenteTipo, enviado.remitenteId, enviado.contenido, enviado.estadoEntrega],
    ["SALIENTE", "COLABORADOR", "col-A", "Hola Ana, soy tu asesor", "ENVIADO"]);
  assert.match(enviado.whatsappMessageId, /^sim-wa-/);
  assert.equal(r.mensaje.id, enviado.id);
  assert.equal(JSON.stringify(r).includes(enviado.whatsappMessageId), false, "el id de WhatsApp no sale al navegador");

  assert.deepEqual(await e.acciones(), ["TOMAR", "ENVIAR"]);
  const [tomar] = await e.repo.listarIntervenciones(e.conv.id);
  assert.deepEqual([tomar.actorId, tomar.actorTipo], ["col-A", "COLABORADOR"]);

  // Eventos para SSE (HU4-13) y Alertas (HU5).
  assert.equal(e.eventos[EVENTO_CONVERSACION_TOMADA].length, 1);
  assert.deepEqual(
    { ...e.eventos[EVENTO_CONVERSACION_TOMADA][0].datos },
    { conversacionId: e.conv.id, aspiranteId: "a1", colaboradorId: "col-A", actorId: "col-A", estadoPrevio: "ACTIVA", estadoNuevo: "EN_ATENCION_HUMANA", origen: "ENVIO" },
  );
  const evento = e.eventos[EVENTO_MENSAJE_ENVIADO][0];
  assert.equal(evento.datos.mensaje.id, enviado.id);
  assert.equal(evento.datos.tomoConversacion, true);
  assert.equal(evento.datos.colaboradorId, "col-A");
});

test("[EQ-135] el envío queda en el historial del expediente y NO cuenta como actividad del aspirante", async () => {
  const e = await armar();
  const antes = (await e.monitoreo.obtenerAspirantePorId("a1")).fechaUltimaActividad;
  await e.enviar("Mensaje del asesor");
  const historial = await e.monitoreo.obtenerHistorialAspirante("a1");
  const evento = historial.find((h) => h.tipoEvento === "MENSAJE_ENVIADO");
  assert.ok(evento, "registrado en el historial de comunicación");
  assert.equal(evento.detalle, "Mensaje del asesor");
  assert.equal(evento.autorTipo, "COLABORADOR");
  assert.equal(evento.autorId, "col-A");
  assert.equal((await e.monitoreo.obtenerAspirantePorId("a1")).fechaUltimaActividad, antes, "EQ-77 §6.3");
});

test("[EQ-135] un fallo al escribir el historial del expediente no tumba el envío ya hecho", async () => {
  const e = await armar();
  e.monitoreo.registrarActividad = async () => { throw new Error("historial caído"); };
  const advertencia = console.warn; console.warn = () => {};
  try { assert.equal((await e.enviar()).mensaje.estadoEntrega, "ENVIADO"); } finally { console.warn = advertencia; }
});

test("[EQ-135] desde PENDIENTE_ASESOR también toma y avisa el estado previo (para HU5)", async () => {
  const e = await armar();
  await e.repo.cambiarEstado(e.conv.id, "PENDIENTE_ASESOR");
  await e.enviar();
  assert.equal(await e.estado(), "EN_ATENCION_HUMANA");
  assert.equal(e.eventos[EVENTO_CONVERSACION_TOMADA][0].datos.estadoPrevio, "PENDIENTE_ASESOR");
});

test("[EQ-135] un segundo mensaje del mismo asesor solo registra ENVIAR (no vuelve a tomar)", async () => {
  const e = await armar();
  await e.enviar("uno");
  const r = await e.enviar("dos");
  assert.equal(r.tomoConversacion, false);
  assert.deepEqual(await e.acciones(), ["TOMAR", "ENVIAR", "ENVIAR"]);
  assert.equal(e.eventos[EVENTO_CONVERSACION_TOMADA].length, 1);
  assert.equal(e.eventos[EVENTO_MENSAJE_ENVIADO].length, 2);
  assert.equal(e.llamadas.length, 2);
});

// ---------------------------------------------------------------------------
test("[EQ-135] caja bloqueada: no se envía, no se toma y no se registra nada", async () => {
  const casos = [
    ["sin respuesta del aspirante", { entranteHace: null, respuestaBot: null }, "SIN_RESPUESTA_DEL_ASPIRANTE"],
    ["respuesta de la IA solo aceptada por Meta", { respuestaBot: "PENDIENTE" }, "PRIMERA_RESPUESTA_PENDIENTE"],
    ["respuesta de la IA fallida", { respuestaBot: "FALLIDO" }, "PRIMERA_RESPUESTA_FALLIDA"],
  ];
  for (const [nombre, opciones, motivo] of casos) {
    const e = await armar(opciones);
    const antes = (await e.repo.listarMensajes(e.conv.id)).length;
    await rechaza(e.enviar(), 409, "CAJA_BLOQUEADA", motivo);
    assert.equal(e.llamadas.length, 0, nombre);
    assert.equal(await e.estado(), "ACTIVA", nombre);
    assert.equal((await e.repo.listarMensajes(e.conv.id)).length, antes, nombre);
    assert.deepEqual(await e.acciones(), [], nombre);
    assert.equal(e.eventos[EVENTO_MENSAJE_ENVIADO].length, 0, nombre);
  }
});

test("[EQ-135] si otra persona tiene el control, el asesor no puede enviar ni devolver a la IA (409)", async () => {
  const e = await armar();
  await e.repo.cambiarEstado(e.conv.id, "EN_ATENCION_HUMANA");
  await e.repo.registrarIntervencion({ conversacionId: e.conv.id, actorId: "admin-9", actorTipo: "ADMINISTRADOR", accion: "TOMAR" });
  await rechaza(e.enviar(), 409, "CAJA_BLOQUEADA", "OTRO_ACTOR_TIENE_EL_CONTROL");
  await rechaza(e.chat.intervencion.tomar({ colaboradorId: "col-A", conversacionId: e.conv.id }), 409, "CAJA_BLOQUEADA", "OTRO_ACTOR_TIENE_EL_CONTROL");
  await rechaza(e.chat.intervencion.devolverIA({ colaboradorId: "col-A", conversacionId: e.conv.id }), 409, "CAJA_BLOQUEADA", "OTRO_ACTOR_TIENE_EL_CONTROL");
  assert.equal(e.llamadas.length, 0);
  assert.equal(await e.estado(), "EN_ATENCION_HUMANA");
});

test("[EQ-135] conversación cerrada: no se envía", async () => {
  const e = await armar();
  await e.repo.cambiarEstado(e.conv.id, "CERRADA");
  await rechaza(e.enviar(), 409, "CAJA_BLOQUEADA", "CONVERSACION_CERRADA");
});

test("[EQ-135] fuera de la ventana de 24 h: 409 VENTANA_CERRADA, sin llamar a WhatsApp ni tomar la conversación", async () => {
  const e = await armar({ entranteHace: 30 });
  await assert.rejects(e.enviar(), (err) => {
    assert.equal(err.status, 409);
    assert.equal(err.codigo, "VENTANA_CERRADA");
    assert.equal(err.detalle.ventanaAtencion.abierta, false);
    return true;
  });
  assert.equal(e.llamadas.length, 0);
  assert.equal(await e.estado(), "ACTIVA");
  assert.deepEqual(await e.acciones(), []);
});

test("[EQ-135] si WhatsApp falla, no queda nada guardado y la conversación vuelve a su estado (IA otra vez activa)", async () => {
  for (const [preparar, status, codigo] of [
    [(p) => p.simularIndisponibilidad(true), 503, "WHATSAPP_NO_DISPONIBLE"],
    [(p) => p.simularRechazoSiguiente(), 502, "ENVIO_RECHAZADO"],
  ]) {
    const e = await armar();
    await e.repo.cambiarEstado(e.conv.id, "PENDIENTE_ASESOR");
    const antes = (await e.repo.listarMensajes(e.conv.id)).length;
    preparar(e.whatsapp);
    await rechaza(e.enviar(), status, codigo);
    assert.equal(await e.estado(), "PENDIENTE_ASESOR", "restaurado");
    assert.equal((await e.repo.listarMensajes(e.conv.id)).length, antes);
    assert.deepEqual(await e.acciones(), []);
    assert.equal(e.eventos[EVENTO_MENSAJE_ENVIADO].length, 0);
    assert.equal(e.eventos[EVENTO_CONVERSACION_TOMADA].length, 0);
    e.whatsapp.simularIndisponibilidad(false);
    assert.equal((await e.enviar("reintento")).mensaje.estadoEntrega, "ENVIADO", "se puede reintentar");
  }
});

test("[EQ-135] si el asesor ya tenía el control y el envío falla, conserva el control", async () => {
  const e = await armar();
  await e.enviar("primero");
  e.whatsapp.simularRechazoSiguiente();
  await rechaza(e.enviar("segundo"), 502, "ENVIO_RECHAZADO");
  assert.equal(await e.estado(), "EN_ATENCION_HUMANA");
  assert.deepEqual(await e.acciones(), ["TOMAR", "ENVIAR"]);
});

test("[EQ-135] un error de ventana que WhatsApp detecta por su cuenta también es 409 VENTANA_CERRADA", async () => {
  const proveedor = { enviarTexto: async () => { throw new ErrorWhatsApp("META_131047", "Re-engagement"); }, enviarPlantilla: async () => ({}), obtenerEstadoEntrega: async () => null };
  const e = await armar({ proveedor });
  await rechaza(e.enviar(), 409, "VENTANA_CERRADA");
  assert.equal(await e.estado(), "ACTIVA");
});

// ---------------------------------------------------------------------------
test("[EQ-135] valida el texto, la clave de idempotencia y el teléfono antes de tocar nada", async () => {
  const e = await armar();
  for (const contenido of ["", "   ", null, 5, {}]) await rechaza(e.enviar(contenido), 400, "MENSAJE_VACIO");
  await rechaza(e.chat.intervencion.enviar({ colaboradorId: "col-A", conversacionId: e.conv.id }), 400, "MENSAJE_VACIO");
  await rechaza(e.enviar("x".repeat(4097)), 400, "MENSAJE_DEMASIADO_LARGO");
  assert.equal((await e.enviar("x".repeat(4096))).mensaje.contenido.length, 4096);
  await rechaza(e.enviar("hola", { claveIdempotencia: "con espacios" }), 400, "PARAMETRO_INVALIDO");

  const sinTelefono = await armar({ telefono: "6441234567" });
  await rechaza(sinTelefono.enviar(), 422, "TELEFONO_INVALIDO");
  assert.equal(await sinTelefono.estado(), "ACTIVA");
  assert.equal(telefonoParaEnvio("+52 (644) 123-4567"), "+526441234567");
  assert.equal(telefonoParaEnvio("644 123 4567"), null, "no se adivina el país");
  assert.equal(telefonoParaEnvio(undefined), null);
});

test("[EQ-135] no se envía a conversaciones de otra cartera ni inexistentes", async () => {
  const e = await armar();
  const otra = await e.repo.crearConversacion({ aspiranteId: "b1", colaboradorId: "col-B" });
  await rechaza(e.chat.intervencion.enviar({ colaboradorId: "col-A", conversacionId: otra.id, contenido: "hola" }), 403, "SIN_PERMISO");
  await rechaza(e.chat.intervencion.enviar({ colaboradorId: "col-A", conversacionId: "nada", contenido: "hola" }), 404, "NO_ENCONTRADO");
  await rechaza(e.chat.intervencion.tomar({ colaboradorId: "col-A", conversacionId: otra.id }), 403, "SIN_PERMISO");
  await rechaza(e.chat.intervencion.devolverIA({ colaboradorId: "col-A", conversacionId: otra.id }), 403, "SIN_PERMISO");
  assert.equal(e.llamadas.length, 0);
});

test("[EQ-135] la misma claveIdempotencia no duplica el mensaje (doble clic o reintento de red)", async () => {
  const e = await armar();
  const a = await e.enviar("Hola", { claveIdempotencia: "k-1" });
  const b = await e.enviar("Hola", { claveIdempotencia: "k-1" });
  assert.equal(a.duplicado, false);
  assert.equal(b.duplicado, true);
  assert.equal(b.mensaje.id, a.mensaje.id);
  assert.equal(e.llamadas.length, 1, "WhatsApp recibió una sola vez");
  assert.equal((await e.repo.listarMensajes(e.conv.id)).filter((m) => m.remitenteTipo === "COLABORADOR").length, 1);
  assert.equal(e.eventos[EVENTO_MENSAJE_ENVIADO].length, 1);
  await e.enviar("Otro", { claveIdempotencia: "k-2" });
  assert.equal(e.llamadas.length, 2);
});

test("[EQ-135] envíos simultáneos se serializan: ambos salen y la conversación se toma una sola vez", async () => {
  const e = await armar();
  const [a, b, c] = await Promise.all([e.enviar("a"), e.enviar("b"), e.enviar("c")]);
  assert.equal([a, b, c].filter((r) => r.tomoConversacion).length, 1);
  assert.deepEqual((await e.acciones()).filter((x) => x === "TOMAR").length, 1);
  assert.equal(e.llamadas.length, 3);
  assert.deepEqual((await e.repo.listarMensajes(e.conv.id)).filter((m) => m.remitenteTipo === "COLABORADOR").map((m) => m.contenido), ["a", "b", "c"]);
  assert.equal(e.eventos[EVENTO_CONVERSACION_TOMADA].length, 1);
});

test("[EQ-135] dos envíos simultáneos con la misma clave salen una sola vez", async () => {
  const e = await armar();
  const [a, b] = await Promise.all([e.enviar("Hola", { claveIdempotencia: "k" }), e.enviar("Hola", { claveIdempotencia: "k" })]);
  assert.equal(e.llamadas.length, 1);
  assert.deepEqual([a.duplicado, b.duplicado].sort(), [false, true]);
});

test("[EQ-135] el webhook de estado que llega ANTES de guardar el mensaje se aplica al guardarlo (aplicarPendientes)", async () => {
  let bus;
  const proveedor = {
    async enviarTexto() {
      // Meta confirma «sent» antes de que SIRA haya guardado el mensaje.
      await bus.publicar("whatsapp.webhook.recibido", {
        eventId: "w1", tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(),
        datos: crearPayloadEstadoMeta({ whatsappMessageId: "wamid.rapido", estadoEntrega: "ENTREGADO", fecha: AHORA }),
      });
      return { whatsappMessageId: "wamid.rapido", estadoEntrega: "PENDIENTE", fechaActualizacion: AHORA.toISOString(), motivoFalla: null };
    },
    enviarPlantilla: async () => ({}), obtenerEstadoEntrega: async () => null,
  };
  const e = await armar({ proveedor });
  bus = e.bus;
  const r = await e.enviar();
  assert.equal(r.mensaje.estadoEntrega, "ENTREGADO");
  assert.equal((await e.repo.obtenerMensajePorWhatsappId("wamid.rapido")).estadoEntrega, "ENTREGADO");
});

test("[EQ-135] un mensaje del asesor PENDIENTE se confirma después por el webhook de estado", async () => {
  const proveedor = { enviarTexto: async () => ({ whatsappMessageId: "wamid.lento", estadoEntrega: "PENDIENTE", fechaActualizacion: AHORA.toISOString(), motivoFalla: null }), enviarPlantilla: async () => ({}), obtenerEstadoEntrega: async () => null };
  const e = await armar({ proveedor });
  assert.equal((await e.enviar()).mensaje.estadoEntrega, "PENDIENTE");
  await e.bus.publicar("whatsapp.webhook.recibido", { eventId: "w2", tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(), datos: crearPayloadEstadoMeta({ whatsappMessageId: "wamid.lento", estadoEntrega: "ENVIADO", fecha: AHORA }) });
  assert.equal((await e.repo.obtenerMensajePorWhatsappId("wamid.lento")).estadoEntrega, "ENVIADO");
});

// ---------------------------------------------------------------------------
test("[EQ-135] «Tomar conversación»: pausa la IA y registra TOMAR sin enviar nada; repetirlo es inocuo", async () => {
  const e = await armar();
  const r = await e.chat.intervencion.tomar({ colaboradorId: "col-A", conversacionId: e.conv.id });
  assert.deepEqual(r, { conversacion: { id: e.conv.id, estado: "EN_ATENCION_HUMANA" }, yaLaTenia: false });
  assert.equal(e.llamadas.length, 0);
  assert.deepEqual(await e.acciones(), ["TOMAR"]);
  assert.equal(e.eventos[EVENTO_CONVERSACION_TOMADA][0].datos.origen, "BOTON");
  const otra = await e.chat.intervencion.tomar({ colaboradorId: "col-A", conversacionId: e.conv.id });
  assert.equal(otra.yaLaTenia, true);
  assert.deepEqual(await e.acciones(), ["TOMAR"]);
  const enviado = await e.enviar();
  assert.equal(enviado.tomoConversacion, false, "ya la tenía por el botón");
});

test("[EQ-135] no se puede tomar con la caja bloqueada (la IA quedaría pausada sin nadie que escriba)", async () => {
  const e = await armar({ respuestaBot: "PENDIENTE" });
  await rechaza(e.chat.intervencion.tomar({ colaboradorId: "col-A", conversacionId: e.conv.id }), 409, "CAJA_BLOQUEADA", "PRIMERA_RESPUESTA_PENDIENTE");
  assert.equal(await e.estado(), "ACTIVA");
});

test("[EQ-135] devolver a la IA: EN_ATENCION_HUMANA → ACTIVA, registra DEVOLVER_IA, libera el control y publica el evento", async () => {
  const e = await armar();
  await e.enviar("uno");
  const r = await e.chat.intervencion.devolverIA({ colaboradorId: "col-A", conversacionId: e.conv.id });
  assert.deepEqual(r, { conversacion: { id: e.conv.id, estado: "ACTIVA" } });
  assert.equal(await e.estado(), "ACTIVA");
  assert.deepEqual(await e.acciones(), ["TOMAR", "ENVIAR", "DEVOLVER_IA"]);
  assert.equal(e.eventos[EVENTO_CONVERSACION_DEVUELTA_IA].length, 1);
  assert.equal(e.eventos[EVENTO_CONVERSACION_DEVUELTA_IA][0].datos.estadoNuevo, "ACTIVA");

  // Escribir de nuevo vuelve a tomar (nuevo ciclo).
  const otro = await e.enviar("dos");
  assert.equal(otro.tomoConversacion, true);
  assert.deepEqual(await e.acciones(), ["TOMAR", "ENVIAR", "DEVOLVER_IA", "TOMAR", "ENVIAR"]);
});

test("[EQ-135] devolver a la IA solo aplica si hay atención humana", async () => {
  const e = await armar();
  for (const estado of ["ACTIVA", "PENDIENTE_ASESOR"]) {
    await e.repo.cambiarEstado(e.conv.id, estado);
    await assert.rejects(e.chat.intervencion.devolverIA({ colaboradorId: "col-A", conversacionId: e.conv.id }), (err) => err.status === 409 && err.codigo === "SIN_CONTROL_HUMANO" && err.detalle.estado === estado);
  }
  assert.equal(e.eventos[EVENTO_CONVERSACION_DEVUELTA_IA].length, 0);
});

test("[EQ-135] el estado de la caja que ve el frontend coincide con lo que permite enviar", async () => {
  const e = await armar();
  const antes = await e.chat.obtenerCaja.ejecutar({ colaboradorId: "col-A", conversacionId: e.conv.id, rol: "colaborador" });
  assert.equal(antes.caja.habilitada, true);
  await e.enviar();
  const despues = await e.chat.obtenerCaja.ejecutar({ colaboradorId: "col-A", conversacionId: e.conv.id, rol: "colaborador" });
  assert.equal(despues.estadoConversacion, "EN_ATENCION_HUMANA");
  assert.equal(despues.caja.habilitada, true);
  assert.equal(evaluarCaja({ conversacion: { estado: "ACTIVA" }, mensajes: [], actor: { ids: [], rol: "colaborador", esDuenoCartera: true } }).habilitada, false);
});

test("[EQ-135] sin proveedor de WhatsApp con texto libre, el módulo responde 501 en vez de fallar al arrancar", async () => {
  const e = await armar();
  const modulo = crearModuloChat({ repositorioMensajeria: e.repo, repositorioMonitoreo: e.monitoreo, proveedorWhatsApp: { enviarPlantilla: async () => ({}) } });
  await rechaza(modulo.intervencion.enviar({ colaboradorId: "col-A", conversacionId: e.conv.id, contenido: "hola" }), 501, "NO_IMPLEMENTADO");
});

// ---------------------------------------------------------------------------
// HTTP real
// ---------------------------------------------------------------------------
async function conServidor(fn) {
  const monitoreo = new RepositorioMonitoreoMemoria({
    aspirantes: [{ id: "a1", nombreCompleto: "Ana Uno", carreraSolicitada: "Derecho", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId: "colab-001", telefono: "+526441234567" }],
    estados: [], actividades: [],
  });
  const moduloMonitoreo = { repositorio: monitoreo, cartera: {}, enrutador: async () => false };
  const bus = crearBusEnMemoria();
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const moduloMensajeria = crearModuloMensajeria({ bus, repositorioMonitoreo: monitoreo, rutaAspirantesJson: "/no/existe.json", reloj: () => AHORA, repositorio: repo });
  const proveedor = crearProveedorWhatsAppSimulado({ reloj: () => AHORA });
  const conv = await repo.crearConversacion({ aspiranteId: "a1", colaboradorId: "colab-001" });
  await repo.agregarMensaje(conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola", fechaEnvio: hace(2) });
  await repo.agregarMensaje(conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola", estadoEntrega: "ENVIADO", whatsappMessageId: "wamid.b", fechaEnvio: hace(1.9) });
  const servidor = crearServidor({ busEventos: bus, moduloMonitoreo, moduloMensajeria, proveedorWhatsApp: proveedor, reloj: () => AHORA.getTime() });
  await new Promise((resolve, reject) => { servidor.once("error", reject); servidor.listen(0, "127.0.0.1", resolve); });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const cliente = async (id, password = "Password123!") => {
    let cookie = "";
    const pedir = async (ruta, method = "GET", cuerpo, cabeceras = { "Content-Type": "application/json" }) => {
      const r = await fetch(base + ruta, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(cuerpo !== undefined ? cabeceras : {}) }, body: cuerpo === undefined ? undefined : (typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo)) });
      const nueva = r.headers.get("set-cookie"); if (nueva) cookie = nueva.split(";")[0];
      return { status: r.status, body: await r.json().catch(() => null), allow: r.headers.get("allow") };
    };
    if (id) assert.equal((await pedir("/api/v1/auth/login", "POST", { identificador: id, password })).status, 200);
    return pedir;
  };
  try { await fn({ cliente, conv, repo, proveedor }); }
  finally { await new Promise((resolve) => servidor.close(resolve)); }
}

test("[EQ-135] HTTP: enviar, tomar y devolver a la IA con sesión, rol y cartera", { timeout: 20000 }, async () => {
  await conServidor(async ({ cliente, conv, repo }) => {
    const ruta = `/api/v1/chat/conversaciones/${conv.id}`;
    assert.equal((await (await cliente())(`${ruta}/mensajes`, "POST", { contenido: "x" })).status, 401);
    assert.equal((await (await cliente("00000100001", "AdminPassword2026!"))(`${ruta}/mensajes`, "POST", { contenido: "x" })).status, 403);
    assert.equal((await (await cliente("00000233231"))(`${ruta}/mensajes`, "POST", { contenido: "x" })).status, 403, "otra cartera");

    const a = await cliente("00000252115"); // colab-001
    const r = await a(`${ruta}/mensajes`, "POST", { contenido: "Hola Ana, ¿en qué te ayudo?", claveIdempotencia: "web-1" });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.tomoConversacion, true);
    assert.equal(r.body.conversacion.estado, "EN_ATENCION_HUMANA");
    assert.equal(r.body.mensaje.remitenteTipo, "COLABORADOR");
    assert.equal(r.body.mensaje.remitenteId, "00000252115");
    assert.equal(r.body.mensaje.estadoEntrega, "ENVIADO");

    const repetido = await a(`${ruta}/mensajes`, "POST", { contenido: "Hola Ana, ¿en qué te ayudo?", claveIdempotencia: "web-1" });
    assert.equal(repetido.status, 200);
    assert.equal(repetido.body.duplicado, true);
    assert.equal(repetido.body.mensaje.id, r.body.mensaje.id);
    assert.equal((await repo.listarMensajes(conv.id)).filter((m) => m.remitenteTipo === "COLABORADOR").length, 1);

    const historial = await a(`${ruta}/mensajes`);
    assert.equal(historial.body.mensajes.at(-1).contenido, "Hola Ana, ¿en qué te ayudo?");
    assert.equal(historial.body.conversacion.estado, "EN_ATENCION_HUMANA");

    const devuelta = await a(`${ruta}/devolver-ia`, "POST", {});
    assert.equal(devuelta.status, 200);
    assert.equal(devuelta.body.conversacion.estado, "ACTIVA");
    assert.equal((await a(`${ruta}/devolver-ia`, "POST", {})).body.codigo, "SIN_CONTROL_HUMANO");
    const tomada = await a(`${ruta}/tomar`, "POST");
    assert.equal(tomada.status, 200);
    assert.equal(tomada.body.conversacion.estado, "EN_ATENCION_HUMANA");
  });
});

test("[EQ-135] HTTP: cuerpo inválido, tipo no JSON, mensaje vacío y métodos incorrectos", { timeout: 20000 }, async () => {
  await conServidor(async ({ cliente, conv }) => {
    const ruta = `/api/v1/chat/conversaciones/${conv.id}`;
    const a = await cliente("00000252115");
    assert.equal((await a(`${ruta}/mensajes`, "POST", "contenido=hola", { "Content-Type": "application/x-www-form-urlencoded" })).status, 415);
    assert.equal((await a(`${ruta}/mensajes`, "POST", "{no es json")).body.codigo, "CUERPO_INVALIDO");
    assert.equal((await a(`${ruta}/mensajes`, "POST", "[1,2]")).body.codigo, "CUERPO_INVALIDO");
    assert.equal((await a(`${ruta}/mensajes`, "POST", { contenido: "   " })).body.codigo, "MENSAJE_VACIO");
    assert.equal((await a(`${ruta}/mensajes`, "POST", { contenido: "x".repeat(40000) })).status, 413);
    const put = await a(`${ruta}/mensajes`, "PUT", {});
    assert.equal(put.status, 405);
    assert.equal(put.allow, "GET, POST");
    assert.equal((await a(`${ruta}/tomar`, "GET")).status, 405);
    assert.equal((await a(`${ruta}/devolver-ia`, "GET")).allow, "POST");
  });
});

test("[EQ-135] HTTP: caja bloqueada devuelve 409 con el motivo para que el frontend lo represente", { timeout: 20000 }, async () => {
  await conServidor(async ({ cliente, conv, repo }) => {
    await repo.cambiarEstado(conv.id, "CERRADA");
    const r = await (await cliente("00000252115"))(`/api/v1/chat/conversaciones/${conv.id}/mensajes`, "POST", { contenido: "hola" });
    assert.equal(r.status, 409);
    assert.deepEqual([r.body.codigo, r.body.motivo], ["CAJA_BLOQUEADA", "CONVERSACION_CERRADA"]);
    assert.ok(r.body.mensaje);
  });
});
