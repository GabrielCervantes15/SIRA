/**
 * EQ-134 (HU4-8) · La caja de texto se habilita solo tras la primera respuesta de la IA
 * confirmada por webhook de WhatsApp. Regla calculada en servidor (EQ-127 §4.13, CA-19/20/21).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { RepositorioMonitoreoMemoria } from "../src/modulos/monitoreo/infraestructura/repositorio-monitoreo-memoria.js";
import {
  RepositorioMensajeriaMemoria, crearModuloMensajeria, evaluarCaja, evaluarPrimeraRespuesta, controladorActual,
  MOTIVOS_CAJA, EVENTO_ESTADO_ENTREGA_ACTUALIZADO,
} from "../src/modulos/mensajeria/index.js";
import { crearModuloChat } from "../src/modulos/chat/index.js";
import { crearPayloadEstadoMeta } from "../src/modulos/whatsapp/index.js";

const AHORA = new Date("2026-12-08T17:00:00Z");
const hace = (h) => new Date(AHORA.getTime() - h * 3_600_000).toISOString();
const m = (direccion, remitenteTipo, estadoEntrega = "ENVIADO", extra = {}) => ({ direccion, remitenteTipo, estadoEntrega, ...extra });
const ASP = () => m("ENTRANTE", "ASPIRANTE", "ENTREGADO");
const BOT = (estado) => m("SALIENTE", "BOT_IA", estado);
const actor = { ids: ["col-A"], rol: "colaborador", esDuenoCartera: true };
const caja = (mensajes, extra = {}) => evaluarCaja({ conversacion: { estado: "ACTIVA" }, mensajes, intervenciones: [], actor, ...extra });

// ---------------------------------------------------------------------------
// Regla pura
// ---------------------------------------------------------------------------
test("[EQ-134] sin mensajes del aspirante la caja está bloqueada (aunque haya automáticos del lote ya entregados)", () => {
  assert.deepEqual(caja([]).motivo, MOTIVOS_CAJA.SIN_RESPUESTA_DEL_ASPIRANTE);
  const lote = caja([BOT("LEIDO")]);
  assert.equal(lote.habilitada, false);
  assert.equal(lote.motivo, "SIN_RESPUESTA_DEL_ASPIRANTE");
  assert.match(lote.mensaje, /solo se habilita tras la primera respuesta/);
});

test("[EQ-134] el aspirante escribió pero la IA aún no respondió: bloqueada", () => {
  assert.equal(caja([ASP()]).motivo, "PRIMERA_RESPUESTA_PENDIENTE");
});

test("[EQ-134] CA-20: respuesta PENDIENTE (solo aceptada por Meta) no desbloquea", () => {
  const r = caja([ASP(), BOT("PENDIENTE")]);
  assert.equal(r.habilitada, false);
  assert.equal(r.motivo, "PRIMERA_RESPUESTA_PENDIENTE");
  assert.equal(r.primeraRespuestaConfirmada, false);
});

test("[EQ-134] CA-19: ENVIADO, ENTREGADO y LEIDO desbloquean; FALLIDO no", () => {
  for (const estado of ["ENVIADO", "ENTREGADO", "LEIDO"]) {
    const r = caja([ASP(), BOT(estado)]);
    assert.deepEqual([r.habilitada, r.motivo, r.mensaje, r.primeraRespuestaConfirmada], [true, null, null, true], estado);
  }
  const fallida = caja([ASP(), BOT("FALLIDO")]);
  assert.equal(fallida.habilitada, false);
  assert.equal(fallida.motivo, "PRIMERA_RESPUESTA_FALLIDA");
});

test("[EQ-134] una respuesta fallida seguida de otra confirmada sí desbloquea; fallida + pendiente sigue esperando", () => {
  assert.equal(caja([ASP(), BOT("FALLIDO"), BOT("ENVIADO")]).habilitada, true);
  assert.equal(caja([ASP(), BOT("FALLIDO"), BOT("PENDIENTE")]).motivo, "PRIMERA_RESPUESTA_PENDIENTE");
});

test("[EQ-134] solo cuenta BOT_IA posterior al primer mensaje del aspirante; COLABORADOR, SISTEMA y entrantes no sustituyen", () => {
  assert.equal(caja([BOT("ENVIADO"), ASP()]).habilitada, false, "un automático anterior a que el aspirante escribiera no es una respuesta");
  assert.equal(caja([ASP(), m("SALIENTE", "COLABORADOR", "ENVIADO")]).habilitada, false);
  assert.equal(caja([ASP(), m("SALIENTE", "SISTEMA", "ENVIADO")]).habilitada, false);
  assert.equal(caja([ASP(), m("ENTRANTE", "BOT_IA", "ENVIADO")]).habilitada, false);
  assert.equal(caja([ASP(), ASP()]).habilitada, false);
  assert.equal(caja([BOT("ENVIADO"), ASP(), BOT("ENVIADO")]).habilitada, true);
});

test("[EQ-134] evaluarPrimeraRespuesta no depende de quién consulta", () => {
  assert.deepEqual(evaluarPrimeraRespuesta([ASP(), BOT("ENVIADO")]), { confirmada: true, motivo: null });
  assert.equal(evaluarPrimeraRespuesta().confirmada, false);
});

test("[EQ-134] conversación cerrada y actor sin permiso se bloquean aunque la IA ya haya respondido", () => {
  const listos = [ASP(), BOT("ENVIADO")];
  assert.equal(caja(listos, { conversacion: { estado: "CERRADA" } }).motivo, "CONVERSACION_CERRADA");
  for (const a of [null, { ...actor, rol: "administrador" }, { ...actor, esDuenoCartera: false }]) {
    const r = caja(listos, { actor: a });
    assert.equal(r.habilitada, false);
    assert.equal(r.motivo, "SIN_PERMISO");
  }
});

test("[EQ-134] ACTIVA y PENDIENTE_ASESOR habilitan; en EN_ATENCION_HUMANA solo quien tiene el control", () => {
  const listos = [ASP(), BOT("ENVIADO")];
  assert.equal(caja(listos, { conversacion: { estado: "PENDIENTE_ASESOR" } }).habilitada, true);
  const humana = { estado: "EN_ATENCION_HUMANA" };
  const toma = (actorId) => ({ accion: "TOMAR", actorId, actorTipo: "COLABORADOR" });
  assert.equal(caja(listos, { conversacion: humana, intervenciones: [toma("col-A")] }).habilitada, true);
  const ajeno = caja(listos, { conversacion: humana, intervenciones: [toma("admin-1")] });
  assert.equal(ajeno.habilitada, false);
  assert.equal(ajeno.motivo, "OTRO_ACTOR_TIENE_EL_CONTROL");
  assert.equal(caja(listos, { conversacion: humana, intervenciones: [] }).habilitada, true, "sin registro de toma, no hay otro actor");
});

test("[EQ-134] controladorActual: TOMAR asigna; ENVIAR no cambia; DEVOLVER_IA y TERMINAR liberan", () => {
  const i = (accion, actorId = "x") => ({ accion, actorId, actorTipo: "COLABORADOR" });
  assert.equal(controladorActual([]), null);
  assert.equal(controladorActual([i("TOMAR", "a"), i("ENVIAR", "a")]).actorId, "a");
  assert.equal(controladorActual([i("TOMAR", "a"), i("DEVOLVER_IA", "a")]), null);
  assert.equal(controladorActual([i("TOMAR", "a"), i("TERMINAR_INTERVENCION", "a"), i("TOMAR", "b")]).actorId, "b");
});

// ---------------------------------------------------------------------------
// Flujo real: el webhook de estado es lo que desbloquea
// ---------------------------------------------------------------------------
async function escenario() {
  const monitoreo = new RepositorioMonitoreoMemoria({
    aspirantes: [
      { id: "a1", nombreCompleto: "Ana Uno", carreraSolicitada: "Derecho", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId: "col-A" },
      { id: "b1", nombreCompleto: "Beto Otro", carreraSolicitada: "Derecho", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId: "col-B" },
    ],
    estados: [], actividades: [],
  });
  const bus = crearBusEnMemoria();
  const mensajeria = crearModuloMensajeria({ bus, repositorioMonitoreo: monitoreo, rutaAspirantesJson: "/no/existe.json", reloj: () => AHORA, repositorio: new RepositorioMensajeriaMemoria({ reloj: () => AHORA }) });
  const repo = mensajeria.repositorio;
  const chat = crearModuloChat({ repositorioMensajeria: repo, repositorioMonitoreo: monitoreo, bus, reloj: () => AHORA });
  const conv = await repo.crearConversacion({ aspiranteId: "a1", colaboradorId: "col-A" });
  const eventos = [];
  bus.suscribir(EVENTO_ESTADO_ENTREGA_ACTUALIZADO, (e) => eventos.push(e.datos));
  const pedirCaja = () => chat.obtenerCaja.ejecutar({ colaboradorId: "col-A", conversacionId: conv.id, rol: "colaborador" });
  const webhook = (whatsappMessageId, estadoEntrega) => bus.publicar("whatsapp.webhook.recibido", {
    eventId: `${whatsappMessageId}-${estadoEntrega}`, tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(),
    datos: crearPayloadEstadoMeta({ whatsappMessageId, estadoEntrega, fecha: AHORA }),
  });
  return { repo, chat, conv, eventos, pedirCaja, webhook, bus, monitoreo };
}

test("[EQ-134] CA-19/20/21 de punta a punta: la caja se abre solo cuando el webhook confirma ENVIADO", async () => {
  const e = await escenario();
  assert.equal((await e.pedirCaja()).caja.habilitada, false);

  await e.repo.agregarMensaje(e.conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola, necesito ayuda", fechaEnvio: hace(1) });
  assert.equal((await e.pedirCaja()).caja.motivo, "PRIMERA_RESPUESTA_PENDIENTE");

  // La IA responde; Cloud API acepta el envío (HTTP 200) pero aún no hay webhook → PENDIENTE.
  await e.repo.agregarMensaje(e.conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Con gusto", whatsappMessageId: "wamid.bot1", estadoEntrega: "PENDIENTE", fechaEnvio: hace(0.9) });
  const antes = await e.pedirCaja();
  assert.equal(antes.caja.habilitada, false, "CA-20: aceptación HTTP no desbloquea");
  assert.equal(antes.caja.motivo, "PRIMERA_RESPUESTA_PENDIENTE");

  await e.webhook("wamid.bot1", "ENVIADO");
  const despues = await e.pedirCaja();
  assert.deepEqual(despues.caja, { habilitada: true, motivo: null, mensaje: null });
  assert.equal(e.eventos.length, 1);
  assert.equal(e.eventos[0].cajaDesbloqueada, true, "el evento avisa que este cambio abrió la caja");

  await e.webhook("wamid.bot1", "ENTREGADO");
  assert.equal(e.eventos[1].cajaDesbloqueada, false, "los estados siguientes no la vuelven a «desbloquear»");
  assert.equal((await e.pedirCaja()).caja.habilitada, true);
});

test("[EQ-134] si el webhook informa FALLIDO la caja sigue bloqueada y el evento no marca desbloqueo", async () => {
  const e = await escenario();
  await e.repo.agregarMensaje(e.conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola", fechaEnvio: hace(1) });
  await e.repo.agregarMensaje(e.conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola", whatsappMessageId: "wamid.f", estadoEntrega: "PENDIENTE", fechaEnvio: hace(0.9) });
  await e.webhook("wamid.f", "FALLIDO");
  assert.equal((await e.pedirCaja()).caja.motivo, "PRIMERA_RESPUESTA_FALLIDA");
  assert.equal(e.eventos[0].cajaDesbloqueada, false);
});

test("[EQ-134] un estado de un mensaje del asesor no desbloquea nada", async () => {
  const e = await escenario();
  await e.repo.agregarMensaje(e.conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola", fechaEnvio: hace(1) });
  await e.repo.agregarMensaje(e.conv.id, { direccion: "SALIENTE", remitenteTipo: "COLABORADOR", remitenteId: "col-A", contenido: "Hola", whatsappMessageId: "wamid.c", estadoEntrega: "PENDIENTE", fechaEnvio: hace(0.9) });
  await e.webhook("wamid.c", "ENVIADO");
  assert.equal((await e.pedirCaja()).caja.habilitada, false);
  assert.equal(e.eventos[0].cajaDesbloqueada, false);
});

test("[EQ-134] la caja se bloquea si la conversación se cierra o la toma otra persona", async () => {
  const e = await escenario();
  await e.repo.agregarMensaje(e.conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola", fechaEnvio: hace(1) });
  await e.repo.agregarMensaje(e.conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola", estadoEntrega: "ENVIADO", fechaEnvio: hace(0.9) });
  assert.equal((await e.pedirCaja()).caja.habilitada, true);

  await e.repo.cambiarEstado(e.conv.id, "EN_ATENCION_HUMANA");
  await e.repo.registrarIntervencion({ conversacionId: e.conv.id, actorId: "admin-9", actorTipo: "ADMINISTRADOR", accion: "TOMAR" });
  assert.equal((await e.pedirCaja()).caja.motivo, "OTRO_ACTOR_TIENE_EL_CONTROL");

  await e.repo.registrarIntervencion({ conversacionId: e.conv.id, actorId: "admin-9", actorTipo: "ADMINISTRADOR", accion: "TERMINAR_INTERVENCION" });
  assert.equal((await e.pedirCaja()).caja.habilitada, true);

  await e.repo.cambiarEstado(e.conv.id, "CERRADA");
  assert.equal((await e.pedirCaja()).caja.motivo, "CONVERSACION_CERRADA");
});

test("[EQ-134] el control lo identifica con el id institucional o cualquiera de sus alias de cartera", async () => {
  const e = await escenario();
  await e.repo.agregarMensaje(e.conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola", fechaEnvio: hace(1) });
  await e.repo.agregarMensaje(e.conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola", estadoEntrega: "ENVIADO", fechaEnvio: hace(0.9) });
  await e.repo.cambiarEstado(e.conv.id, "EN_ATENCION_HUMANA");
  await e.repo.registrarIntervencion({ conversacionId: e.conv.id, actorId: "col-A", actorTipo: "COLABORADOR", accion: "TOMAR" });
  assert.equal((await e.pedirCaja()).caja.habilitada, true);
});

test("[EQ-134] ventanaAtencion es informativa: sigue el último mensaje del aspirante y no cambia habilitada", async () => {
  const e = await escenario();
  await e.repo.agregarMensaje(e.conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola", fechaEnvio: hace(30) });
  await e.repo.agregarMensaje(e.conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola", estadoEntrega: "ENVIADO", fechaEnvio: hace(29) });
  const r = await e.pedirCaja();
  assert.equal(r.caja.habilitada, true);
  assert.equal(r.ventanaAtencion.abierta, false);
  await e.repo.agregarMensaje(e.conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "¿Siguen ahí?", fechaEnvio: hace(2) });
  const r2 = await e.pedirCaja();
  assert.equal(r2.ventanaAtencion.abierta, true);
  assert.equal(r2.ventanaAtencion.cierraEn, new Date(AHORA.getTime() + 22 * 3_600_000).toISOString());
});

test("[EQ-134] caja no accesible para conversaciones de otra cartera ni inexistentes", async () => {
  const e = await escenario();
  const otra = await e.repo.crearConversacion({ aspiranteId: "b1", colaboradorId: "col-B" });
  await assert.rejects(e.chat.obtenerCaja.ejecutar({ colaboradorId: "col-A", conversacionId: otra.id }), { status: 403, codigo: "SIN_PERMISO" });
  await assert.rejects(e.chat.obtenerCaja.ejecutar({ colaboradorId: "col-A", conversacionId: "nada" }), { status: 404 });
});

test("[EQ-134] la lista y el historial traen la misma caja que el endpoint dedicado", async () => {
  const e = await escenario();
  await e.repo.agregarMensaje(e.conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola", fechaEnvio: hace(1) });
  await e.repo.agregarMensaje(e.conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola", estadoEntrega: "ENVIADO", fechaEnvio: hace(0.9) });
  const esperada = { habilitada: true, motivo: null };
  const lista = await e.chat.listarConversaciones.ejecutar({ colaboradorId: "col-A" });
  assert.deepEqual(lista.conversaciones[0].caja, esperada);
  assert.deepEqual((await e.chat.obtenerMensajes.ejecutar({ colaboradorId: "col-A", conversacionId: e.conv.id })).conversacion.caja, esperada);
});

// ---------------------------------------------------------------------------
// HTTP real
// ---------------------------------------------------------------------------
test("[EQ-134] HTTP: GET /chat/conversaciones/:id/caja exige sesión, respeta cartera y solo acepta GET", { timeout: 20000 }, async () => {
  const servidor = crearServidor({ reloj: () => AHORA.getTime() });
  await new Promise((resolve, reject) => { servidor.once("error", reject); servidor.listen(0, "127.0.0.1", resolve); });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const cliente = () => {
    let cookie = "";
    return async (ruta, method = "GET", body) => {
      const r = await fetch(base + ruta, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const nueva = r.headers.get("set-cookie"); if (nueva) cookie = nueva.split(";")[0];
      return { status: r.status, body: await r.json().catch(() => null) };
    };
  };
  try {
    assert.equal((await cliente()("/api/v1/chat/conversaciones/x/caja")).status, 401);
    const a = cliente();
    assert.equal((await a("/api/v1/auth/login", "POST", { identificador: "00000252115", password: "Password123!" })).status, 200);
    const lista = (await a("/api/v1/chat/conversaciones?limit=100")).body.conversaciones;
    assert.ok(lista.length > 0);
    for (const c of lista) assert.equal(typeof c.caja.habilitada, "boolean");
    const r = await a(`/api/v1/chat/conversaciones/${lista[0].id}/caja`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.caja.habilitada, lista[0].caja.habilitada);
    assert.equal(r.body.conversacionId, lista[0].id);
    assert.equal((await a(`/api/v1/chat/conversaciones/${lista[0].id}/caja`, "POST", {})).status, 405);

    const b = cliente();
    await b("/api/v1/auth/login", "POST", { identificador: "00000233231", password: "Password123!" });
    assert.equal((await b(`/api/v1/chat/conversaciones/${lista[0].id}/caja`)).status, 403);
    const admin = cliente();
    await admin("/api/v1/auth/login", "POST", { identificador: "00000100001", password: "AdminPassword2026!" });
    assert.equal((await admin(`/api/v1/chat/conversaciones/${lista[0].id}/caja`)).status, 403);
  } finally { await new Promise((resolve) => servidor.close(resolve)); }
});
