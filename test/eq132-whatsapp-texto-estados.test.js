/**
 * EQ-132 (HU4-6) · Módulo WhatsApp ampliado: texto libre, ventana de 24 h y estados de entrega.
 * Regla de compatibilidad: enviarPlantilla y la cola del lote de HU1 no cambian.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  crearProveedorWhatsAppCloudApi, crearProveedorWhatsAppSimulado, ErrorWhatsApp, implementaProveedorWhatsApp,
  evaluarVentanaAtencion, validarSolicitudTexto, extraerEstadosEntrega, crearPayloadEstadoMeta, estadoEntregaDesdeMeta,
  VENTANA_ATENCION_MS, LONGITUD_MAXIMA_TEXTO_WHATSAPP, cuerpoMensajeTexto,
} from "../src/modulos/whatsapp/index.js";
import { errorDesdeRespuestaMeta } from "../src/modulos/whatsapp/adaptador-cloud-api.js";
import {
  RepositorioMensajeriaMemoria, ProcesarEstadosEntregaCasoUso, EVENTO_ESTADO_ENTREGA_ACTUALIZADO, crearModuloMensajeria,
} from "../src/modulos/mensajeria/index.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { crearColaEnvioWhatsApp } from "../src/modulos/disparo-automatico/aplicacion/cola-envio-whatsapp.js";

const AHORA = new Date("2026-11-25T18:00:00.000Z");
const HORA = 3_600_000;
const hace = (ms) => new Date(AHORA.getTime() - ms).toISOString();
const TEL = "+526441234567";
const codigo = (esperado, reintentable = false) => (e) => e instanceof ErrorWhatsApp && e.codigo === esperado && e.reintentable === reintentable;

function simulado() {
  let n = 0;
  return crearProveedorWhatsAppSimulado({ generarId: () => ++n, reloj: () => AHORA });
}

function fetchFalso(respuestas) {
  const llamadas = [];
  const fn = async (url, opciones) => {
    llamadas.push({ url, ...opciones, cuerpo: JSON.parse(opciones.body) });
    const r = respuestas.shift();
    if (r instanceof Error) throw r;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.json };
  };
  fn.llamadas = llamadas;
  return fn;
}
const cloud = (fetch) => crearProveedorWhatsAppCloudApi({ token: "tkn", phoneNumberId: "123", fetch, reloj: () => AHORA });

// ---------------------------------------------------------------------------
// Ventana de atención de 24 h
// ---------------------------------------------------------------------------
test("[EQ-132] la ventana está abierta menos de 24 h después del último entrante y cierra exactamente a las 24 h", () => {
  assert.equal(evaluarVentanaAtencion(hace(1), AHORA).abierta, true);
  assert.equal(evaluarVentanaAtencion(hace(VENTANA_ATENCION_MS - 1), AHORA).abierta, true);
  assert.equal(evaluarVentanaAtencion(hace(VENTANA_ATENCION_MS), AHORA).abierta, false);
  assert.equal(evaluarVentanaAtencion(hace(VENTANA_ATENCION_MS + HORA), AHORA).abierta, false);
});

test("[EQ-132] sin entrante previo o con fecha inválida la ventana está cerrada; informa cuándo cierra", () => {
  for (const valor of [null, undefined, "no es fecha", NaN]) {
    assert.deepEqual(evaluarVentanaAtencion(valor, AHORA), { abierta: false, ultimoEntranteEn: null, cierraEn: null });
  }
  const v = evaluarVentanaAtencion(new Date(AHORA.getTime() - 2 * HORA), AHORA);
  assert.equal(v.cierraEn, new Date(AHORA.getTime() + 22 * HORA).toISOString());
});

test("[EQ-132] valida teléfono, texto (no vacío, ≤ 4096) y fecha del último entrante", () => {
  const ok = { telefono: TEL, texto: "Hola", ultimoEntranteEn: hace(HORA) };
  assert.deepEqual(validarSolicitudTexto(ok), ok);
  assert.equal(validarSolicitudTexto({ telefono: TEL, texto: "x".repeat(LONGITUD_MAXIMA_TEXTO_WHATSAPP) }).ultimoEntranteEn, null);
  for (const invalida of [
    null, [], {}, { ...ok, telefono: "6441234567" }, { ...ok, texto: "" }, { ...ok, texto: "   " }, { ...ok, texto: 5 },
    { ...ok, texto: "x".repeat(LONGITUD_MAXIMA_TEXTO_WHATSAPP + 1) }, { ...ok, ultimoEntranteEn: "ayer" },
  ]) {
    assert.throws(() => validarSolicitudTexto(invalida), codigo("SOLICITUD_INVALIDA"));
  }
});

// ---------------------------------------------------------------------------
// Simulador
// ---------------------------------------------------------------------------
test("[EQ-132] simulador: el puerto ahora exige enviarTexto", () => {
  assert.equal(implementaProveedorWhatsApp(simulado()), true);
  assert.equal(implementaProveedorWhatsApp({ enviarPlantilla() {}, obtenerEstadoEntrega() {} }), false);
});

test("[EQ-132] simulador: envía texto dentro de la ventana y queda consultable", async () => {
  const p = simulado();
  const r = await p.enviarTexto({ telefono: TEL, texto: "Con gusto te ayudo", ultimoEntranteEn: hace(3 * HORA) });
  assert.deepEqual(r, { whatsappMessageId: "sim-wa-1", estadoEntrega: "ENVIADO", fechaActualizacion: AHORA.toISOString(), motivoFalla: null });
  assert.deepEqual(await p.obtenerEstadoEntrega("sim-wa-1"), r);
  assert.equal(p.simularEstadoEntrega("sim-wa-1", "LEIDO").estadoEntrega, "LEIDO");
});

test("[EQ-132] simulador: fuera de la ventana o sin entrante rechaza con VENTANA_CERRADA (no reintentable)", async () => {
  const p = simulado();
  for (const ultimoEntranteEn of [null, hace(VENTANA_ATENCION_MS), hace(30 * HORA)]) {
    await assert.rejects(p.enviarTexto({ telefono: TEL, texto: "hola", ultimoEntranteEn }), codigo("VENTANA_CERRADA"));
  }
  assert.equal(await p.obtenerEstadoEntrega("sim-wa-1"), null, "no se aceptó ningún envío");
});

test("[EQ-132] simulador: indisponibilidad es reintentable y el rechazo simulado aplica también al texto", async () => {
  const p = simulado();
  const s = { telefono: TEL, texto: "hola", ultimoEntranteEn: hace(HORA) };
  p.simularIndisponibilidad(true);
  await assert.rejects(p.enviarTexto(s), codigo("SERVICIO_NO_DISPONIBLE", true));
  p.simularIndisponibilidad(false);
  p.simularRechazoSiguiente();
  await assert.rejects(p.enviarTexto(s), codigo("ENVIO_RECHAZADO"));
  assert.equal((await p.enviarTexto(s)).estadoEntrega, "ENVIADO");
});

test("[EQ-132] compatibilidad: la plantilla sigue enviándose sin ventana y sin ultimoEntranteEn (lote de HU1)", async () => {
  const p = simulado();
  const r = await p.enviarPlantilla({ telefono: TEL, plantilla: "reactivacion_hu1", idioma: "es_MX", parametros: ["Ana"] });
  assert.equal(r.estadoEntrega, "ENVIADO");
});

test("[EQ-132] compatibilidad: la cola del lote envía por plantilla con un proveedor que también tiene texto", async () => {
  const proveedor = simulado();
  const bus = crearBusEnMemoria();
  const cola = crearColaEnvioWhatsApp({ proveedor, bus, reloj: () => AHORA, dormir: async () => {} });
  cola.encolar({
    publicadoEn: AHORA.toISOString(),
    datos: { envioId: "e1", loteId: "l1", aspiranteId: "a1", colaboradorId: "c1", canal: "WHATSAPP", destino: TEL, parametros: ["Ana"], texto: "Hola Ana" },
  });
  await cola.esperarInactiva();
  const enviado = bus.publicados().find((p) => p.routingKey === "disparo.envio.enviado.whatsapp");
  assert.equal(enviado.evento.datos.whatsappMessageId, "sim-wa-1");
  assert.equal((await proveedor.obtenerEstadoEntrega("sim-wa-1")).estadoEntrega, "ENVIADO");
});

// ---------------------------------------------------------------------------
// Cloud API
// ---------------------------------------------------------------------------
test("[EQ-132] Cloud API: arma el mensaje de texto y lo deja PENDIENTE hasta el webhook", async () => {
  const fetch = fetchFalso([{ status: 200, json: { messages: [{ id: "wamid.T1" }] } }]);
  const p = cloud(fetch);
  assert.equal(implementaProveedorWhatsApp(p), true);
  const r = await p.enviarTexto({ telefono: TEL, texto: "Hola desde SIRA", ultimoEntranteEn: hace(HORA) });
  assert.deepEqual(r, { whatsappMessageId: "wamid.T1", estadoEntrega: "PENDIENTE", fechaActualizacion: AHORA.toISOString(), motivoFalla: null });
  const [llamada] = fetch.llamadas;
  assert.equal(llamada.url, "https://graph.facebook.com/v26.0/123/messages");
  assert.equal(llamada.headers.Authorization, "Bearer tkn");
  assert.deepEqual(llamada.cuerpo, {
    messaging_product: "whatsapp", recipient_type: "individual", to: "526441234567", type: "text",
    text: { preview_url: false, body: "Hola desde SIRA" },
  });
  assert.deepEqual(cuerpoMensajeTexto({ telefono: TEL, texto: "x" }).text, { preview_url: false, body: "x" });
});

test("[EQ-132] Cloud API: fuera de la ventana no llama a Meta; si Meta responde 131047 también es VENTANA_CERRADA", async () => {
  const fetch = fetchFalso([{ status: 400, json: { error: { code: 131047, message: "Re-engagement message" } } }]);
  const p = cloud(fetch);
  await assert.rejects(p.enviarTexto({ telefono: TEL, texto: "hola", ultimoEntranteEn: null }), codigo("VENTANA_CERRADA"));
  assert.equal(fetch.llamadas.length, 0, "la validación local evita la petición");

  const error = errorDesdeRespuestaMeta(400, { error: { code: 131047, message: "Re-engagement message" } });
  assert.equal(error.codigo, "META_131047");
  assert.equal(error.reintentable, false);
  assert.match(error.message, /ventana de atención de 24 h/);
  await assert.rejects(p.enviarTexto({ telefono: TEL, texto: "hola", ultimoEntranteEn: hace(HORA) }), codigo("META_131047"));
});

test("[EQ-132] Cloud API: los errores de red del texto son reintentables, igual que en la plantilla", async () => {
  const p = cloud(fetchFalso([new Error("ECONNRESET")]));
  await assert.rejects(p.enviarTexto({ telefono: TEL, texto: "hola", ultimoEntranteEn: hace(HORA) }), codigo("RED_NO_DISPONIBLE", true));
});

test("[EQ-132] Cloud API: registrarEstadoEntrega avanza sin retroceder y FALLIDO guarda motivo", async () => {
  const p = cloud(fetchFalso([
    { status: 200, json: { messages: [{ id: "wamid.A" }] } }, { status: 200, json: { messages: [{ id: "wamid.B" }] } },
  ]));
  await p.enviarTexto({ telefono: TEL, texto: "a", ultimoEntranteEn: hace(HORA) });
  assert.equal(p.registrarEstadoEntrega("wamid.A", "ENTREGADO").estadoEntrega, "ENTREGADO");
  assert.equal(p.registrarEstadoEntrega("wamid.A", "ENVIADO").estadoEntrega, "ENTREGADO", "no retrocede");
  assert.equal((await p.obtenerEstadoEntrega("wamid.A")).estadoEntrega, "ENTREGADO");
  assert.equal(p.registrarEstadoEntrega("desconocido", "LEIDO"), null);

  await p.enviarTexto({ telefono: TEL, texto: "b", ultimoEntranteEn: hace(HORA) });
  const fallido = p.registrarEstadoEntrega("wamid.B", "FALLIDO", { motivoFalla: "Número sin WhatsApp" });
  assert.equal(fallido.motivoFalla, "Número sin WhatsApp");
  assert.equal(p.registrarEstadoEntrega("wamid.B", "LEIDO").estadoEntrega, "FALLIDO", "FALLIDO es definitivo");
});

// ---------------------------------------------------------------------------
// Parseo de estados de Meta
// ---------------------------------------------------------------------------
test("[EQ-132] traduce sent/delivered/read/failed de Meta y descarta lo desconocido", () => {
  assert.equal(estadoEntregaDesdeMeta("sent"), "ENVIADO");
  assert.equal(estadoEntregaDesdeMeta("DELIVERED"), "ENTREGADO");
  assert.equal(estadoEntregaDesdeMeta("read"), "LEIDO");
  assert.equal(estadoEntregaDesdeMeta("failed"), "FALLIDO");
  assert.equal(estadoEntregaDesdeMeta("deleted"), null);
  assert.equal(estadoEntregaDesdeMeta(undefined), null);
});

test("[EQ-132] extrae varios estados de un payload, con fecha, destinatario y motivo de falla", () => {
  const payload = {
    object: "whatsapp_business_account",
    entry: [{ changes: [{ value: { statuses: [
      { id: "wamid.1", status: "sent", timestamp: "1764093600", recipient_id: "526441234567" },
      { id: "wamid.2", status: "failed", timestamp: "1764093601", recipient_id: "526449999999", errors: [{ code: 131026, title: "Undeliverable", error_data: { details: "Número sin WhatsApp" } }] },
      { id: "wamid.3", status: "failed", timestamp: "1764093602" },
      { id: "wamid.4", status: "deleted", timestamp: "1764093603" },
      { status: "read" },
    ] } }] }],
  };
  const r = extraerEstadosEntrega(payload);
  assert.equal(r.length, 3);
  assert.deepEqual(r[0], { whatsappMessageId: "wamid.1", estadoEntrega: "ENVIADO", fechaActualizacion: "2025-11-25T18:00:00.000Z", motivoFalla: null, destinatario: "526441234567" });
  assert.equal(r[1].motivoFalla, "Número sin WhatsApp (código 131026)");
  assert.match(r[2].motivoFalla, /no pudo entregar/, "FALLIDO nunca queda sin motivo");
});

test("[EQ-132] payloads sin estados o malformados no lanzan", () => {
  for (const basura of [null, undefined, {}, { entry: "x" }, { entry: [null] }, { entry: [{ changes: [{ value: { statuses: "x" } }] }] }, { entry: [{ changes: [{ value: { messages: [{ id: "m" }] } }] }] }]) {
    assert.deepEqual(extraerEstadosEntrega(basura), []);
  }
});

test("[EQ-132] crearPayloadEstadoMeta produce lo mismo que extrae el parser", () => {
  for (const estadoEntrega of ["ENVIADO", "ENTREGADO", "LEIDO", "FALLIDO"]) {
    const [e] = extraerEstadosEntrega(crearPayloadEstadoMeta({ whatsappMessageId: "wamid.X", estadoEntrega, telefono: TEL, fecha: AHORA }));
    assert.equal(e.estadoEntrega, estadoEntrega);
    assert.equal(e.fechaActualizacion, AHORA.toISOString());
    assert.equal(e.destinatario, "526441234567");
  }
  assert.throws(() => crearPayloadEstadoMeta({ whatsappMessageId: "x", estadoEntrega: "PENDIENTE" }), TypeError);
});

// ---------------------------------------------------------------------------
// Caso de uso: aplicar estados a los mensajes
// ---------------------------------------------------------------------------
async function armar() {
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const bus = crearBusEnMemoria();
  const eventos = [];
  bus.suscribir(EVENTO_ESTADO_ENTREGA_ACTUALIZADO, (e) => eventos.push(e));
  const caso = new ProcesarEstadosEntregaCasoUso({ repositorioMensajeria: repo, bus, reloj: () => AHORA });
  const conv = await repo.crearConversacion({ aspiranteId: "asp-1", colaboradorId: "col-1" });
  const saliente = (wamid, estadoEntrega = "PENDIENTE") => repo.agregarMensaje(conv.id, {
    direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "hola", whatsappMessageId: wamid, estadoEntrega,
  });
  const estado = (wamid, estadoEntrega, extra = {}) => caso.procesarPayload(crearPayloadEstadoMeta({ whatsappMessageId: wamid, estadoEntrega, fecha: AHORA, ...extra }));
  const mensaje = (wamid) => repo.obtenerMensajePorWhatsappId(wamid);
  return { repo, bus, caso, conv, eventos, saliente, estado, mensaje };
}

test("[EQ-132] aplica el estado, publica el evento con la cartera y no toca actividad ni no leídos", async () => {
  const { repo, conv, eventos, saliente, estado, mensaje } = await armar();
  await saliente("wamid.1");
  const antes = await repo.obtenerConversacionPorId(conv.id);

  assert.deepEqual(await estado("wamid.1", "ENVIADO"), { aplicados: 1, sinCambio: 0, pendientes: 0 });
  assert.equal((await mensaje("wamid.1")).estadoEntrega, "ENVIADO");
  assert.equal(eventos.length, 1);
  assert.deepEqual(eventos[0].datos, {
    conversacionId: conv.id, aspiranteId: "asp-1", colaboradorId: "col-1", mensajeId: (await mensaje("wamid.1")).id,
    whatsappMessageId: "wamid.1", estadoAnterior: "PENDIENTE", estadoNuevo: "ENVIADO", motivoFalla: null, fecha: AHORA.toISOString(), cajaDesbloqueada: false,
  });
  assert.equal(eventos[0].eventId, "wamid.1:ENVIADO");
  assert.deepEqual(await repo.obtenerConversacionPorId(conv.id), antes, "un estado no es actividad del aspirante");
});

test("[EQ-132] avanza ENVIADO → ENTREGADO → LEIDO y permite saltos", async () => {
  const { saliente, estado, mensaje, eventos } = await armar();
  await saliente("wamid.1");
  await estado("wamid.1", "ENVIADO");
  await estado("wamid.1", "ENTREGADO");
  await estado("wamid.1", "LEIDO");
  assert.equal((await mensaje("wamid.1")).estadoEntrega, "LEIDO");
  assert.equal(eventos.length, 3);

  await saliente("wamid.2");
  await estado("wamid.2", "LEIDO"); // sin haber visto sent/delivered
  assert.equal((await mensaje("wamid.2")).estadoEntrega, "LEIDO");
});

test("[EQ-132] una reentrega del mismo estado o un estado viejo es inocua y no republica el evento (HU4-C06)", async () => {
  const { saliente, estado, mensaje, eventos } = await armar();
  await saliente("wamid.1");
  await estado("wamid.1", "ENTREGADO");
  assert.deepEqual(await estado("wamid.1", "ENTREGADO"), { aplicados: 0, sinCambio: 1, pendientes: 0 });
  assert.deepEqual(await estado("wamid.1", "ENVIADO"), { aplicados: 0, sinCambio: 1, pendientes: 0 }, "no retrocede");
  assert.equal((await mensaje("wamid.1")).estadoEntrega, "ENTREGADO");
  assert.equal(eventos.length, 1);
});

test("[EQ-132] FALLIDO guarda el motivo, es definitivo y ningún estado posterior lo cambia", async () => {
  const { saliente, estado, mensaje, eventos } = await armar();
  await saliente("wamid.1", "ENVIADO");
  await estado("wamid.1", "FALLIDO", { error: { code: 131026, message: "Undeliverable" } });
  const m = await mensaje("wamid.1");
  assert.equal(m.estadoEntrega, "FALLIDO");
  assert.match(m.motivoFalla, /Undeliverable/);
  assert.match(eventos[0].datos.motivoFalla, /Undeliverable/);
  await estado("wamid.1", "LEIDO");
  assert.equal((await mensaje("wamid.1")).estadoEntrega, "FALLIDO");
});

test("[EQ-132] un estado sin mensaje queda pendiente y se aplica al registrar el envío (aplicarPendientes)", async () => {
  const { caso, estado, saliente, mensaje, eventos } = await armar();
  assert.deepEqual(await estado("wamid.tarde", "ENVIADO"), { aplicados: 0, sinCambio: 0, pendientes: 1 });
  assert.deepEqual(await estado("wamid.tarde", "ENTREGADO"), { aplicados: 0, sinCambio: 0, pendientes: 1 });
  assert.equal(await caso.aplicarPendientes("wamid.tarde"), null, "aún no existe el mensaje");

  await saliente("wamid.tarde");
  const aplicado = await caso.aplicarPendientes("wamid.tarde");
  assert.equal(aplicado.estadoEntrega, "ENTREGADO", "se conserva el estado más avanzado");
  assert.equal((await mensaje("wamid.tarde")).estadoEntrega, "ENTREGADO");
  assert.equal(eventos.length, 1);
  assert.equal(await caso.aplicarPendientes("wamid.tarde"), null, "ya no queda pendiente");
});

test("[EQ-132] los pendientes tienen tope para no crecer sin límite", async () => {
  const { caso } = await armar();
  for (let i = 0; i < 520; i++) await caso.procesarPayload(crearPayloadEstadoMeta({ whatsappMessageId: `w${i}`, estadoEntrega: "ENVIADO" }));
  assert.equal(caso.pendientes.size, 500);
  assert.equal(caso.pendientes.has("w0"), false);
  assert.equal(caso.pendientes.has("w519"), true);
});

test("[EQ-132] ignora estados de mensajes entrantes del aspirante", async () => {
  const { repo, conv, estado } = await armar();
  await repo.agregarMensaje(conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "hola", whatsappMessageId: "wamid.in", estadoEntrega: "ENTREGADO" });
  assert.deepEqual(await estado("wamid.in", "LEIDO"), { aplicados: 0, sinCambio: 1, pendientes: 0 });
  assert.equal((await repo.obtenerMensajePorWhatsappId("wamid.in")).estadoEntrega, "ENTREGADO");
});

test("[EQ-132] mantiene al día el último estado conocido del proveedor, incluso para mensajes de otro módulo", async () => {
  const { caso, estado } = await armar();
  const proveedor = cloud(fetchFalso([{ status: 200, json: { messages: [{ id: "wamid.lote" }] } }]));
  caso.conectarProveedor(proveedor);
  await proveedor.enviarPlantilla({ telefono: TEL, plantilla: "reactivacion_hu1", idioma: "es_MX", parametros: ["Ana"] });
  await estado("wamid.lote", "ENTREGADO"); // el mensaje del lote no está en Mensajería: queda pendiente aquí
  assert.equal((await proveedor.obtenerEstadoEntrega("wamid.lote")).estadoEntrega, "ENTREGADO");

  caso.conectarProveedor(simulado()); // el simulador no tiene registrarEstadoEntrega: no debe fallar
  assert.equal(caso.registrarEnProveedor, null);
  await estado("wamid.lote", "LEIDO");
});

test("[EQ-132] un fallo del proveedor no impide guardar el estado", async () => {
  const { caso, saliente, estado, mensaje } = await armar();
  const advertencia = console.warn; console.warn = () => {};
  try {
    caso.registrarEnProveedor = () => { throw new Error("boom"); };
    await saliente("wamid.1");
    await estado("wamid.1", "ENVIADO");
  } finally { console.warn = advertencia; }
  assert.equal((await mensaje("wamid.1")).estadoEntrega, "ENVIADO");
});

test("[EQ-132] extremo a extremo: el webhook verificado llega por el bus y actualiza el mensaje", async () => {
  const bus = crearBusEnMemoria();
  const modulo = crearModuloMensajeria({ bus, rutaAspirantesJson: "/no/existe.json", reloj: () => AHORA });
  const conv = await modulo.repositorio.crearConversacion({ aspiranteId: "asp-9", colaboradorId: "col-9" });
  await modulo.repositorio.agregarMensaje(conv.id, { direccion: "SALIENTE", remitenteTipo: "COLABORADOR", remitenteId: "col-9", contenido: "hola", whatsappMessageId: "wamid.E2E" });
  await bus.publicar("whatsapp.webhook.recibido", {
    eventId: "ev-1", tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(),
    datos: crearPayloadEstadoMeta({ whatsappMessageId: "wamid.E2E", estadoEntrega: "ENVIADO", fecha: AHORA }),
  });
  assert.equal((await modulo.repositorio.obtenerMensajePorWhatsappId("wamid.E2E")).estadoEntrega, "ENVIADO");
});
