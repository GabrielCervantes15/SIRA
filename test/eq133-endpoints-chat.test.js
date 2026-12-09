/**
 * EQ-133 (HU4-7) · Endpoints del chat: lista por cartera con filtros y paginación,
 * historial incremental y marcar leída. Autorización por cartera en servidor.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { RepositorioMonitoreoMemoria } from "../src/modulos/monitoreo/infraestructura/repositorio-monitoreo-memoria.js";
import { RepositorioMensajeriaMemoria } from "../src/modulos/mensajeria/index.js";
import {
  crearModuloChat, ErrorChat, EVENTO_CONVERSACION_LEIDA,
} from "../src/modulos/chat/index.js";
import { vistaPrevia } from "../src/modulos/chat/aplicacion/listar-conversaciones.caso-uso.js";

const AHORA = new Date("2026-12-08T17:00:00Z");
const min = (n) => new Date(AHORA.getTime() - n * 60_000).toISOString();

// ---------------------------------------------------------------------------
// Escenario controlado (unidad): col-A tiene 3 aspirantes; col-B tiene 1
// ---------------------------------------------------------------------------
async function escenario() {
  const monitoreo = new RepositorioMonitoreoMemoria({
    aspirantes: [
      { id: "a1", nombreCompleto: "Ángela Pérez Núñez", carreraSolicitada: "Ingeniería en Software", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId: "col-A" },
      { id: "a2", nombreCompleto: "Bruno Salas", carreraSolicitada: "Arquitectura", semaforo: "VERDE", estadoSolicitud: "ACEPTADA", colaboradorId: "col-A" },
      { id: "a3", nombreCompleto: "Carla Ríos", carreraSolicitada: "Ingeniería en Software", semaforo: "NARANJA", estadoSolicitud: "RECIBIDA", colaboradorId: "col-A" },
      { id: "b1", nombreCompleto: "Daniel Otro", carreraSolicitada: "Derecho", semaforo: "ROJO", estadoSolicitud: "RECIBIDA", colaboradorId: "col-B" },
    ],
    estados: [], actividades: [],
  });
  const mensajeria = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const crear = async (aspiranteId, colaboradorId) => mensajeria.crearConversacion({ aspiranteId, colaboradorId });
  const poner = (c, direccion, remitenteTipo, contenido, fechaEnvio, extra = {}) =>
    mensajeria.agregarMensaje(c.id, { direccion, remitenteTipo, contenido, fechaEnvio, ...extra });

  const c1 = await crear("a1", "col-A");
  await poner(c1, "SALIENTE", "BOT_IA", "Hola Ángela", min(60));
  await poner(c1, "ENTRANTE", "ASPIRANTE", "Tengo una duda", min(50));
  await poner(c1, "ENTRANTE", "ASPIRANTE", "¿Me ayudan?", min(40));
  const c2 = await crear("a2", "col-A");
  await poner(c2, "SALIENTE", "BOT_IA", "Hola Bruno", min(30));
  const c3 = await crear("a3", "col-A");
  await poner(c3, "ENTRANTE", "ASPIRANTE", "Buenas", min(10));
  await mensajeria.cambiarEstado(c3.id, "PENDIENTE_ASESOR");
  const cb = await crear("b1", "col-B");
  await poner(cb, "ENTRANTE", "ASPIRANTE", "secreto de otra cartera", min(5));
  const c4 = await crear("a3", "col-A"); // una segunda conversación (cerrada) del mismo aspirante
  await poner(c4, "SALIENTE", "BOT_IA", "Conversación vieja", min(5000));
  await mensajeria.cambiarEstado(c4.id, "CERRADA");

  const bus = crearBusEnMemoria();
  const chat = crearModuloChat({ repositorioMensajeria: mensajeria, repositorioMonitoreo: monitoreo, bus, reloj: () => AHORA });
  return { chat, mensajeria, monitoreo, bus, c1, c2, c3, cb, c4 };
}
const lista = (e, extra = {}) => e.chat.listarConversaciones.ejecutar({ colaboradorId: "col-A", ...extra });
const rechaza = (promesa, status, codigo) => assert.rejects(promesa, (e) => e instanceof ErrorChat && e.status === status && e.codigo === codigo);

test("[EQ-133] la lista trae solo la cartera, ordenada por actividad reciente, sin las cerradas por omisión", async () => {
  const e = await escenario();
  const r = await lista(e);
  assert.deepEqual(r.conversaciones.map((c) => c.aspirante.id), ["a3", "a2", "a1"]);
  assert.equal(r.total, 3);
  assert.equal(JSON.stringify(r).includes("secreto de otra cartera"), false, "nada de otra cartera");
  const c1 = r.conversaciones.find((c) => c.aspirante.id === "a1");
  assert.equal(c1.noLeidos, 2);
  assert.deepEqual(c1.aspirante, { id: "a1", nombre: "Ángela Pérez Núñez", carrera: "Ingeniería en Software", semaforo: "ROJO", estadoSolicitud: "EN_REVISION" });
  assert.equal(c1.ultimoMensaje.contenido, "¿Me ayudan?");
  assert.equal(c1.ultimoMensaje.direccion, "ENTRANTE");
  assert.equal(r.totalNoLeidos, 3, "2 de a1 + 1 de a3");
});

test("[EQ-133] filtros: estado, no leídos, nombre sin acentos, carrera y semáforo (combinables)", async () => {
  const e = await escenario();
  const ids = async (f) => (await lista(e, f)).conversaciones.map((c) => c.aspirante.id);
  assert.deepEqual(await ids({ estado: "PENDIENTE_ASESOR" }), ["a3"]);
  assert.deepEqual(await ids({ estado: "pendiente_asesor,ACTIVA" }), ["a3", "a2", "a1"]);
  assert.deepEqual(await ids({ estado: "CERRADA" }), ["a3"]);
  assert.equal((await lista(e, { estado: "TODAS" })).total, 4);
  assert.deepEqual(await ids({ soloNoLeidos: "true" }), ["a3", "a1"]);
  assert.deepEqual(await ids({ busqueda: "angela" }), ["a1"], "sin distinguir acentos ni mayúsculas");
  assert.deepEqual(await ids({ busqueda: "RÍOS" }), ["a3"]);
  assert.deepEqual(await ids({ carrera: "ingenieria en software" }), ["a3", "a1"]);
  assert.deepEqual(await ids({ semaforo: "rojo" }), ["a1"]);
  assert.deepEqual(await ids({ carrera: "Ingeniería en Software", soloNoLeidos: "1", semaforo: "NARANJA" }), ["a3"]);
  assert.deepEqual(await ids({ busqueda: "nadie" }), []);
});

test("[EQ-133] los filtros no cambian el total de no leídos de la cartera (ícono global)", async () => {
  const e = await escenario();
  assert.equal((await lista(e, { busqueda: "Bruno" })).totalNoLeidos, 3);
});

test("[EQ-133] paginación con limit y offset; límites inválidos usan los valores por omisión", async () => {
  const e = await escenario();
  const p1 = await lista(e, { limit: "2", offset: "0" });
  const p2 = await lista(e, { limit: "2", offset: "2" });
  assert.deepEqual(p1.conversaciones.map((c) => c.aspirante.id), ["a3", "a2"]);
  assert.deepEqual(p2.conversaciones.map((c) => c.aspirante.id), ["a1"]);
  assert.equal(p1.total, 3);
  assert.equal(p2.offset, 2);
  assert.equal((await lista(e, { limit: "-4", offset: "abc" })).limit, 20);
  assert.equal((await lista(e, { limit: "5000" })).limit, 100);
});

test("[EQ-133] parámetros inválidos y falta de colaborador se rechazan", async () => {
  const e = await escenario();
  await rechaza(lista(e, { estado: "INVENTADO" }), 400, "PARAMETRO_INVALIDO");
  await rechaza(lista(e, { semaforo: "AZUL" }), 400, "PARAMETRO_INVALIDO");
  await rechaza(e.chat.listarConversaciones.ejecutar({}), 401, "NO_AUTORIZADO");
});

test("[EQ-133] si el aspirante fue reasignado en Monitoreo, la conversación deja de verse aunque conserve su colaboradorId", async () => {
  const e = await escenario();
  e.monitoreo.aspirantes.find((a) => a.id === "a1").colaboradorId = "col-B";
  assert.deepEqual((await lista(e)).conversaciones.map((c) => c.aspirante.id), ["a3", "a2"]);
  await rechaza(e.chat.obtenerMensajes.ejecutar({ colaboradorId: "col-A", conversacionId: e.c1.id }), 403, "SIN_PERMISO");
});

test("[EQ-133] la vista previa colapsa espacios y recorta mensajes largos", () => {
  assert.equal(vistaPrevia("  hola \n  mundo "), "hola mundo");
  const larga = vistaPrevia("x".repeat(500));
  assert.equal(larga.length, 140);
  assert.ok(larga.endsWith("…"));
});

// ---------------------------------------------------------------------------
// Historial incremental
// ---------------------------------------------------------------------------
async function conMuchos(n = 7) {
  const e = await escenario();
  const c = await e.mensajeria.crearConversacion({ aspiranteId: "a2", colaboradorId: "col-A" });
  for (let i = 1; i <= n; i++) {
    await e.mensajeria.agregarMensaje(c.id, { direccion: i % 2 ? "ENTRANTE" : "SALIENTE", remitenteTipo: i % 2 ? "ASPIRANTE" : "BOT_IA", contenido: `m${i}`, fechaEnvio: min(100 - i) });
  }
  return { ...e, c };
}
const pedir = (e, conv, extra = {}) => e.chat.obtenerMensajes.ejecutar({ colaboradorId: "col-A", conversacionId: conv.id, ...extra });
const textos = (r) => r.mensajes.map((m) => m.contenido);

test("[EQ-133] sin cursor devuelve los más recientes en orden cronológico; antes carga los anteriores", async () => {
  const e = await conMuchos();
  const r1 = await pedir(e, e.c, { limit: 3 });
  assert.deepEqual(textos(r1), ["m5", "m6", "m7"]);
  assert.equal(r1.hayMasAntiguos, true);
  assert.equal(r1.hayMasNuevos, false);
  const r2 = await pedir(e, e.c, { limit: 3, antes: r1.cursorAntes });
  assert.deepEqual(textos(r2), ["m2", "m3", "m4"]);
  const r3 = await pedir(e, e.c, { limit: 3, antes: r2.cursorAntes });
  assert.deepEqual(textos(r3), ["m1"]);
  assert.equal(r3.hayMasAntiguos, false);
  assert.deepEqual(r1.conversacion, { id: e.c.id, estado: "ACTIVA", noLeidos: 4, caja: { habilitada: false, motivo: "PRIMERA_RESPUESTA_PENDIENTE" } });
});

test("[EQ-133] despues devuelve solo lo nuevo (para ponerse al día) y no repite ni pierde mensajes", async () => {
  const e = await conMuchos();
  const todos = await pedir(e, e.c, { limit: 100 });
  const tercero = todos.mensajes[2].id;
  const r = await pedir(e, e.c, { despues: tercero, limit: 2 });
  assert.deepEqual(textos(r), ["m4", "m5"]);
  assert.equal(r.hayMasNuevos, true);
  assert.deepEqual(textos(await pedir(e, e.c, { despues: r.cursorDespues, limit: 10 })), ["m6", "m7"]);
  const ultimo = await pedir(e, e.c, { despues: todos.cursorDespues });
  assert.deepEqual(ultimo.mensajes, []);
  assert.equal(ultimo.cursorDespues, null);
  await e.mensajeria.agregarMensaje(e.c.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "m8", fechaEnvio: min(1) });
  assert.deepEqual(textos(await pedir(e, e.c, { despues: todos.cursorDespues })), ["m8"]);
});

test("[EQ-133] mensajes con la misma hora no se pierden entre páginas", async () => {
  const e = await escenario();
  const c = await e.mensajeria.crearConversacion({ aspiranteId: "a2", colaboradorId: "col-A" });
  for (const t of ["x1", "x2", "x3", "x4"]) await e.mensajeria.agregarMensaje(c.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: t, fechaEnvio: min(1) });
  const r1 = await pedir(e, c, { limit: 2 });
  const r2 = await pedir(e, c, { limit: 2, antes: r1.cursorAntes });
  assert.deepEqual([...textos(r2), ...textos(r1)], ["x1", "x2", "x3", "x4"]);
});

test("[EQ-133] cursores inválidos, combinados o de otra conversación se rechazan; limit se acota", async () => {
  const e = await conMuchos();
  await rechaza(pedir(e, e.c, { antes: "no-existe" }), 400, "CURSOR_INVALIDO");
  await rechaza(pedir(e, e.c, { despues: e.c1.id }), 400, "CURSOR_INVALIDO");
  const { mensajes } = await pedir(e, e.c);
  await rechaza(pedir(e, e.c, { antes: mensajes[0].id, despues: mensajes[1].id }), 400, "PARAMETRO_INVALIDO");
  assert.equal((await pedir(e, e.c, { limit: 9999 })).mensajes.length, 7);
  assert.equal((await pedir(e, e.c, { limit: "x" })).mensajes.length, 7, "por omisión 30");
});

test("[EQ-133] el mensaje público no expone el id de WhatsApp y FALLIDO trae su motivo", async () => {
  const e = await escenario();
  await e.mensajeria.agregarMensaje(e.c2.id, { direccion: "SALIENTE", remitenteTipo: "COLABORADOR", remitenteId: "col-A", contenido: "no salió", whatsappMessageId: "wamid.privado", fechaEnvio: min(1) });
  await e.mensajeria.actualizarEstadoEntrega("wamid.privado", "FALLIDO", { motivoFalla: "Número sin WhatsApp" });
  const r = await pedir(e, e.c2);
  const falla = r.mensajes.at(-1);
  assert.equal(falla.motivoFalla, "Número sin WhatsApp");
  assert.equal(JSON.stringify(r).includes("wamid.privado"), false);
  assert.equal(r.mensajes[0].motivoFalla, undefined);
});

test("[EQ-133] consultar el historial NO marca como leído", async () => {
  const e = await escenario();
  await pedir(e, e.c1);
  assert.equal((await e.mensajeria.obtenerConversacionPorId(e.c1.id)).noLeidos, 2);
});

// ---------------------------------------------------------------------------
// Marcar leída
// ---------------------------------------------------------------------------
test("[EQ-133] marcar leída pone en cero, devuelve el total de la cartera y publica el evento una sola vez", async () => {
  const e = await escenario();
  const eventos = [];
  e.bus.suscribir(EVENTO_CONVERSACION_LEIDA, (ev) => eventos.push(ev));
  const antes = (await e.mensajeria.obtenerConversacionPorId(e.c1.id)).fechaUltimaActividad;

  const r = await e.chat.marcarLeida.ejecutar({ colaboradorId: "col-A", conversacionId: e.c1.id });
  assert.deepEqual(r, { conversacion: { id: e.c1.id, noLeidos: 0 }, totalNoLeidos: 1 });
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].datos.colaboradorId, "col-A");
  assert.equal(eventos[0].datos.noLeidosAntes, 2);
  assert.equal((await e.mensajeria.obtenerConversacionPorId(e.c1.id)).fechaUltimaActividad, antes, "leer no es actividad");

  const otra = await e.chat.marcarLeida.ejecutar({ colaboradorId: "col-A", conversacionId: e.c1.id });
  assert.equal(otra.conversacion.noLeidos, 0);
  assert.equal(eventos.length, 1, "idempotente: sin no leídos no se republica");
  assert.equal((await lista(e)).totalNoLeidos, 1);
});

test("[EQ-133] no se puede consultar ni marcar una conversación ajena ni inexistente", async () => {
  const e = await escenario();
  await rechaza(e.chat.marcarLeida.ejecutar({ colaboradorId: "col-A", conversacionId: e.cb.id }), 403, "SIN_PERMISO");
  await rechaza(pedir(e, e.cb), 403, "SIN_PERMISO");
  await rechaza(pedir(e, { id: "no-existe" }), 404, "NO_ENCONTRADO");
  await rechaza(e.chat.marcarLeida.ejecutar({ colaboradorId: "col-A", conversacionId: "" }), 404, "NO_ENCONTRADO");
  assert.equal((await e.mensajeria.obtenerConversacionPorId(e.cb.id)).noLeidos, 1, "la ajena no cambió");
});

// ---------------------------------------------------------------------------
// HTTP real: sesión, rol y cartera con los datos semilla
// ---------------------------------------------------------------------------
async function conServidor(fn) {
  const servidor = crearServidor({ reloj: () => AHORA.getTime() });
  await new Promise((resolve, reject) => { servidor.once("error", reject); servidor.listen(0, "127.0.0.1", resolve); });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const cliente = () => {
    let cookie = "";
    return async (ruta, method = "GET", body) => {
      const r = await fetch(base + ruta, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const nueva = r.headers.get("set-cookie");
      if (nueva) cookie = nueva.split(";")[0];
      return { status: r.status, body: await r.json().catch(() => null), tipo: r.headers.get("content-type"), allow: r.headers.get("allow") };
    };
  };
  const entrar = async (id) => { const c = cliente(); const r = await c("/api/v1/auth/login", "POST", { identificador: id, password: id === "00000100001" ? "AdminPassword2026!" : "Password123!" }); assert.equal(r.status, 200, JSON.stringify(r.body)); return c; };
  try { await fn({ cliente, entrar, servidor }); }
  finally { await new Promise((resolve) => servidor.close(resolve)); }
}

test("[EQ-133] HTTP: exige sesión y rol colaborador", { timeout: 20000 }, async () => {
  await conServidor(async ({ cliente, entrar }) => {
    const anonimo = await cliente()("/api/v1/chat/conversaciones");
    assert.equal(anonimo.status, 401);
    const admin = await (await entrar("00000100001"))("/api/v1/chat/conversaciones");
    assert.equal(admin.status, 403);
    assert.equal(admin.body.codigo, "SIN_PERMISO");
  });
});

test("[EQ-133] HTTP: lista, historial y leída de la cartera real; otra cartera recibe 403", { timeout: 20000 }, async () => {
  await conServidor(async ({ entrar }) => {
    const a = await entrar("00000252115"); // colab-001
    const lis = await a("/api/v1/chat/conversaciones?limit=100");
    assert.equal(lis.status, 200, JSON.stringify(lis.body));
    assert.match(lis.tipo, /application\/json/);
    assert.ok(lis.body.conversaciones.length > 0);
    const ids = new Set(lis.body.conversaciones.map((c) => c.aspirante.id));

    const b = await entrar("00000233231"); // colab-002
    const listaB = await b("/api/chat/conversaciones?limit=100"); // también con el prefijo corto
    assert.equal(listaB.status, 200);
    for (const c of listaB.body.conversaciones) assert.equal(ids.has(c.aspirante.id), false, "carteras disjuntas");

    const conv = lis.body.conversaciones.find((c) => c.noLeidos > 0) ?? lis.body.conversaciones[0];
    const hist = await a(`/api/v1/chat/conversaciones/${conv.id}/mensajes?limit=2`);
    assert.equal(hist.status, 200);
    assert.ok(hist.body.mensajes.length <= 2);

    assert.equal((await b(`/api/v1/chat/conversaciones/${conv.id}/mensajes`)).status, 403);
    assert.equal((await b(`/api/v1/chat/conversaciones/${conv.id}/leida`, "POST")).status, 403);
    assert.equal((await a("/api/v1/chat/conversaciones/no-existe/mensajes")).status, 404);

    const leida = await a(`/api/v1/chat/conversaciones/${conv.id}/leida`, "POST");
    assert.equal(leida.status, 200);
    assert.equal(leida.body.conversacion.noLeidos, 0);
    const despues = await a("/api/v1/chat/conversaciones?limit=100");
    assert.equal(despues.body.conversaciones.find((c) => c.id === conv.id).noLeidos, 0);
    assert.equal(despues.body.totalNoLeidos, leida.body.totalNoLeidos);
  });
});

test("[EQ-133] HTTP: métodos, parámetros y rutas inválidos", { timeout: 20000 }, async () => {
  await conServidor(async ({ entrar }) => {
    const a = await entrar("00000252115");
    const lis = (await a("/api/v1/chat/conversaciones")).body.conversaciones[0];
    const r405 = await a(`/api/v1/chat/conversaciones/${lis.id}/leida`, "GET");
    assert.equal(r405.status, 405);
    assert.equal(r405.allow, "POST");
    assert.equal((await a("/api/v1/chat/conversaciones", "POST", {})).status, 405);
    assert.equal((await a("/api/v1/chat/conversaciones?estado=XX")).status, 400);
    assert.equal((await a(`/api/v1/chat/conversaciones/${lis.id}/mensajes?antes=zzz`)).body.codigo, "CURSOR_INVALIDO");
    assert.equal((await a("/api/v1/chat/conversaciones/%E0%A4%A/mensajes")).status, 400);
    assert.equal((await a("/api/v1/chat/otra-cosa")).status, 404);
  });
});

test("[EQ-133] el contenido con HTML/script viaja como texto JSON, sin transformarse", async () => {
  const e = await escenario();
  const malicioso = `<img src=x onerror="alert(1)"> & <script>1</script>`;
  await e.mensajeria.agregarMensaje(e.c2.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: malicioso, fechaEnvio: min(1) });
  assert.equal((await pedir(e, e.c2)).mensajes.at(-1).contenido, malicioso);
});
