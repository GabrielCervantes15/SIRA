/**
 * EQ-139 (HU4-13) · Canal SSE autenticado: mensajes, estados de entrega y no leídos por colaborador,
 * con aislamiento por cartera (EQ-121 HU4-C07), recuperación por Last-Event-ID y cierre ordenado.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { crearServidor } from "../src/servidor.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { RepositorioMonitoreoMemoria } from "../src/modulos/monitoreo/infraestructura/repositorio-monitoreo-memoria.js";
import { RepositorioMensajeriaMemoria, crearModuloMensajeria } from "../src/modulos/mensajeria/index.js";
import { CanalEventosChat, CLAVES_TIEMPO_REAL, crearModuloChat } from "../src/modulos/chat/index.js";
import { crearProveedorWhatsAppSimulado, crearPayloadEstadoMeta } from "../src/modulos/whatsapp/index.js";

const AHORA = new Date("2026-12-08T17:00:00Z");
const hace = (h) => new Date(AHORA.getTime() - h * 3_600_000).toISOString();

// ---------------------------------------------------------------------------
// Cliente SSE mínimo sobre fetch
// ---------------------------------------------------------------------------
function analizarBloque(bloque) {
  const trama = { evento: "message", id: null, datos: null, comentario: null, retry: null };
  for (const linea of bloque.split("\n")) {
    if (linea.startsWith(":")) trama.comentario = linea.slice(1).trim();
    else if (linea.startsWith("event:")) trama.evento = linea.slice(6).trim();
    else if (linea.startsWith("id:")) trama.id = linea.slice(3).trim();
    else if (linea.startsWith("retry:")) trama.retry = Number(linea.slice(6));
    else if (linea.startsWith("data:")) trama.datos = JSON.parse(linea.slice(5));
  }
  return trama;
}

async function abrirSSE(base, ruta, { cookie, cabeceras = {} } = {}) {
  const controlador = new AbortController();
  const respuesta = await fetch(base + ruta, { headers: { ...(cookie ? { Cookie: cookie } : {}), ...cabeceras }, signal: controlador.signal });
  const cliente = { respuesta, status: respuesta.status, cabeceras: respuesta.headers, tramas: [], terminado: false };
  if (!(respuesta.headers.get("content-type") ?? "").startsWith("text/event-stream")) {
    cliente.cuerpo = await respuesta.json().catch(() => null);
    return cliente;
  }
  const lector = respuesta.body.getReader();
  const decodificador = new TextDecoder();
  let resto = "";
  const esperando = [];
  const avisar = () => { for (const e of esperando.splice(0)) e(); };
  (async () => {
    try {
      for (;;) {
        const { value, done } = await lector.read();
        if (done) break;
        resto += decodificador.decode(value, { stream: true });
        let i;
        while ((i = resto.indexOf("\n\n")) >= 0) {
          const bloque = resto.slice(0, i);
          resto = resto.slice(i + 2);
          const trama = bloque.trim() ? analizarBloque(bloque) : null;
          if (trama?.retry != null && trama.datos === null && !trama.comentario && trama.evento === "message") cliente.retry = trama.retry;
          else if (trama) cliente.tramas.push(trama);
        }
        avisar();
      }
    } catch { /* abortado */ }
    cliente.terminado = true;
    avisar();
  })();
  /** Siguiente trama que cumpla el filtro (por omisión ignora los pings). */
  cliente.siguiente = async (filtro = (t) => !t.comentario, ms = 3000) => {
    const limite = Date.now() + ms;
    for (;;) {
      const i = cliente.tramas.findIndex(filtro);
      if (i >= 0) return cliente.tramas.splice(i, 1)[0];
      if (cliente.terminado || Date.now() > limite) throw new Error(`no llegó la trama esperada (pendientes: ${JSON.stringify(cliente.tramas)})`);
      await new Promise((resolver) => { esperando.push(resolver); setTimeout(resolver, 50); });
    }
  };
  /** Verifica que NO llegue ninguna trama con datos en un intervalo corto. */
  cliente.sinTramas = async (ms = 150) => {
    await new Promise((r) => setTimeout(r, ms));
    return cliente.tramas.filter((t) => !t.comentario);
  };
  cliente.cerrar = () => controlador.abort();
  return cliente;
}

// ---------------------------------------------------------------------------
// Escenario con servidor real
// ---------------------------------------------------------------------------
async function conServidor(fn, { opcionesCanalChat = { intervaloLatidoMs: 40 } } = {}) {
  const monitoreo = new RepositorioMonitoreoMemoria({
    aspirantes: [
      { id: "a1", nombreCompleto: "Ana Uno", carreraSolicitada: "Derecho", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId: "colab-001", telefono: "+526441234567" },
      { id: "b1", nombreCompleto: "Beto Dos", carreraSolicitada: "Derecho", semaforo: "ROJO", estadoSolicitud: "EN_REVISION", colaboradorId: "colab-002", telefono: "+526449990000" },
    ],
    estados: [], actividades: [],
  });
  const moduloMonitoreo = { repositorio: monitoreo, cartera: {}, enrutador: async () => false };
  const bus = crearBusEnMemoria();
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const moduloMensajeria = crearModuloMensajeria({ bus, repositorioMonitoreo: monitoreo, rutaAspirantesJson: "/no/existe.json", reloj: () => AHORA, repositorio: repo });
  const proveedor = crearProveedorWhatsAppSimulado({ reloj: () => AHORA });
  const convA = await repo.crearConversacion({ aspiranteId: "a1", colaboradorId: "colab-001" });
  const convB = await repo.crearConversacion({ aspiranteId: "b1", colaboradorId: "colab-002" });
  for (const c of [convA, convB]) {
    await repo.agregarMensaje(c.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola", fechaEnvio: hace(2) });
    await repo.agregarMensaje(c.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola", estadoEntrega: "ENVIADO", whatsappMessageId: `wamid.b-${c.id}`, fechaEnvio: hace(1.9) });
  }
  const servidor = crearServidor({ busEventos: bus, moduloMonitoreo, moduloMensajeria, proveedorWhatsApp: proveedor, reloj: () => AHORA.getTime(), opcionesCanalChat, botActivo: false });
  await new Promise((resolve, reject) => { servidor.once("error", reject); servidor.listen(0, "127.0.0.1", resolve); });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const iniciarSesion = async (id, password = "Password123!") => {
    const r = await fetch(`${base}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: id, password }) });
    assert.equal(r.status, 200);
    const cookie = r.headers.get("set-cookie").split(";")[0];
    const pedir = async (ruta, method = "GET", cuerpo) => {
      const x = await fetch(base + ruta, { method, headers: { Cookie: cookie, ...(cuerpo !== undefined ? { "Content-Type": "application/json" } : {}) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
      return { status: x.status, body: await x.json().catch(() => null) };
    };
    return { cookie, pedir };
  };
  const abiertos = [];
  const sse = async (cookie, cabeceras) => { const c = await abrirSSE(base, "/api/v1/chat/eventos", { cookie, cabeceras }); abiertos.push(c); return c; };
  const entrante = (conv, aspiranteId, id, body = "Otra duda") => repo.agregarMensaje(conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", remitenteId: aspiranteId, contenido: body, whatsappMessageId: id, fechaEnvio: AHORA.toISOString() })
    .then((m) => bus.publicar("mensajeria.respuesta_recibida", { eventId: id, conversacionId: conv.id, aspiranteId, mensajeId: m.id, whatsappMessageId: id, fecha: AHORA.toISOString() }).then(() => m));
  try { await fn({ base, bus, repo, monitoreo, servidor, convA, convB, iniciarSesion, sse, entrante, moduloMensajeria }); }
  finally {
    // Se apaga con las conexiones SSE todavía abiertas: si cerrarTodo no funcionara, esto nunca terminaría.
    await new Promise((resolve) => servidor.close(resolve));
    await new Promise((resolve) => setTimeout(resolve, 60));
    for (const c of abiertos) c.cerrar?.();
  }
}

test("[EQ-139] exige sesión y rol colaborador, solo GET y devuelve las cabeceras SSE", { timeout: 20000 }, async () => {
  await conServidor(async ({ base, iniciarSesion, sse }) => {
    const anonimo = await abrirSSE(base, "/api/v1/chat/eventos");
    assert.equal(anonimo.status, 401);
    const admin = await iniciarSesion("00000100001", "AdminPassword2026!");
    const prohibido = await sse(admin.cookie);
    assert.equal(prohibido.status, 403);

    const a = await iniciarSesion("00000252115");
    assert.equal((await fetch(`${base}/api/v1/chat/eventos`, { method: "POST", headers: { Cookie: a.cookie } })).status, 405);
    const canal = await sse(a.cookie);
    assert.equal(canal.status, 200);
    assert.match(canal.cabeceras.get("content-type"), /^text\/event-stream/);
    assert.match(canal.cabeceras.get("cache-control"), /no-cache/);
    assert.equal(canal.cabeceras.get("x-accel-buffering"), "no");
    const conectado = await canal.siguiente();
    assert.equal(conectado.evento, "conectado");
    assert.equal(canal.retry, 3000, "el navegador reintenta a los 3 s");
    assert.equal(conectado.datos.colaboradorId, "00000252115");
    assert.equal(conectado.datos.totalNoLeidos, 1);
    assert.equal(conectado.datos.latidoMs, 40);
    assert.match(conectado.datos.epoca, /^[0-9a-f]{8}$/);
  });
});

test("[EQ-139] un mensaje del aspirante llega como mensaje.nuevo + no_leidos, solo a su colaborador", { timeout: 20000 }, async () => {
  await conServidor(async ({ iniciarSesion, sse, entrante, convA, convB }) => {
    const a = await sse((await iniciarSesion("00000252115")).cookie);
    const b = await sse((await iniciarSesion("00000233231")).cookie);
    await a.siguiente(); await b.siguiente(); // conectado

    await entrante(convA, "a1", "wamid.in1", "Tengo una duda");
    const nuevo = await a.siguiente();
    assert.equal(nuevo.evento, "mensaje.nuevo");
    assert.equal(nuevo.datos.conversacionId, convA.id);
    assert.equal(nuevo.datos.mensaje.contenido, "Tengo una duda");
    assert.equal(nuevo.datos.mensaje.remitenteTipo, "ASPIRANTE");
    assert.equal(JSON.stringify(nuevo).includes("wamid"), false, "el id de WhatsApp nunca sale al navegador");
    const noLeidos = await a.siguiente();
    assert.deepEqual([noLeidos.evento, noLeidos.datos.conversacionId, noLeidos.datos.noLeidos, noLeidos.datos.totalNoLeidos], ["no_leidos", convA.id, 2, 2]);
    assert.match(nuevo.id, /^[0-9a-f]{8}:\d+$/);

    // Aislamiento: B no recibió nada de A; luego lo suyo sí le llega y A no lo ve.
    assert.deepEqual(await b.sinTramas(), []);
    await entrante(convB, "b1", "wamid.in2", "Soy B");
    assert.equal((await b.siguiente()).datos.mensaje.contenido, "Soy B");
    assert.equal((await b.siguiente()).datos.totalNoLeidos, 2);
    assert.deepEqual(await a.sinTramas(), []);
  });
});

test("[EQ-139] estados de entrega por webhook llegan como estado.entrega con cajaDesbloqueada, sin id de WhatsApp", { timeout: 20000 }, async () => {
  await conServidor(async ({ iniciarSesion, sse, bus, repo, convA, convB }) => {
    const a = await sse((await iniciarSesion("00000252115")).cookie);
    const b = await sse((await iniciarSesion("00000233231")).cookie);
    await a.siguiente(); await b.siguiente();
    // Una respuesta de la IA PENDIENTE a la que le falta el webhook de «sent».
    await repo.agregarMensaje(convA.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Otra", estadoEntrega: "PENDIENTE", whatsappMessageId: "wamid.bot9", fechaEnvio: AHORA.toISOString() });
    await bus.publicar("whatsapp.webhook.recibido", { eventId: "w1", tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(), datos: crearPayloadEstadoMeta({ whatsappMessageId: "wamid.bot9", estadoEntrega: "ENTREGADO", fecha: AHORA }) });
    const t = await a.siguiente();
    assert.equal(t.evento, "estado.entrega");
    assert.deepEqual(
      { ...t.datos, mensajeId: typeof t.datos.mensajeId },
      { conversacionId: convA.id, mensajeId: "string", estadoAnterior: "PENDIENTE", estadoNuevo: "ENTREGADO", motivoFalla: null, fecha: AHORA.toISOString(), cajaDesbloqueada: false },
    );
    assert.equal(JSON.stringify(t).includes("wamid"), false);
    assert.deepEqual(await b.sinTramas(), [], "otra cartera no se entera");
    void convB;
  });
});

test("[EQ-139] enviar, tomar, devolver a la IA y leer se reflejan en todas las pestañas del colaborador", { timeout: 20000 }, async () => {
  await conServidor(async ({ iniciarSesion, sse, convA, entrante }) => {
    const sesion = await iniciarSesion("00000252115");
    const pestana1 = await sse(sesion.cookie);
    const pestana2 = await sse(sesion.cookie);
    await pestana1.siguiente(); await pestana2.siguiente();
    await entrante(convA, "a1", "wamid.in3");
    for (const p of [pestana1, pestana2]) { await p.siguiente(); await p.siguiente(); } // mensaje.nuevo + no_leidos

    const envio = await sesion.pedir(`/api/v1/chat/conversaciones/${convA.id}/mensajes`, "POST", { contenido: "Hola Ana, soy tu asesor" });
    assert.equal(envio.status, 201, JSON.stringify(envio.body));
    for (const p of [pestana1, pestana2]) {
      const tomada = await p.siguiente((t) => t.evento === "conversacion.actualizada");
      assert.deepEqual(tomada.datos, { conversacionId: convA.id, causa: "TOMADA", estado: "EN_ATENCION_HUMANA", caja: { habilitada: true, motivo: null } });
      const enviado = await p.siguiente((t) => t.evento === "mensaje.nuevo");
      assert.equal(enviado.datos.mensaje.contenido, "Hola Ana, soy tu asesor");
      assert.equal(enviado.datos.mensaje.remitenteTipo, "COLABORADOR");
      const leido = await p.siguiente((t) => t.evento === "no_leidos");
      assert.equal(leido.datos.noLeidos, 0);
      assert.equal(leido.datos.totalNoLeidos, 0);
    }
    assert.equal((await sesion.pedir(`/api/v1/chat/conversaciones/${convA.id}/devolver-ia`, "POST", {})).status, 200);
    const devuelta = await pestana1.siguiente((t) => t.evento === "conversacion.actualizada");
    assert.deepEqual([devuelta.datos.causa, devuelta.datos.estado], ["DEVUELTA_IA", "ACTIVA"]);
  });
});

test("[EQ-139] «marcar leída» desde una pestaña actualiza el contador de las demás", { timeout: 20000 }, async () => {
  await conServidor(async ({ iniciarSesion, sse, convA, entrante }) => {
    const sesion = await iniciarSesion("00000252115");
    const otra = await sse(sesion.cookie);
    await otra.siguiente();
    await entrante(convA, "a1", "wamid.in4");
    await otra.siguiente(); await otra.siguiente();
    assert.equal((await sesion.pedir(`/api/v1/chat/conversaciones/${convA.id}/leida`, "POST")).status, 200);
    const t = await otra.siguiente();
    assert.deepEqual([t.evento, t.datos.noLeidos, t.datos.totalNoLeidos], ["no_leidos", 0, 0]);
  });
});

test("[EQ-139] la solicitud de contacto humano del aspirante avisa con la caja ya evaluada", { timeout: 20000 }, async () => {
  await conServidor(async ({ iniciarSesion, sse, convA, bus }) => {
    const a = await sse((await iniciarSesion("00000252115")).cookie);
    await a.siguiente();
    // Llega por el webhook real: el detector (EQ-136) pasa a PENDIENTE_ASESOR y publica la solicitud.
    await bus.publicar("whatsapp.webhook.recibido", { eventId: "w9", tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(), datos: { entry: [{ changes: [{ value: { messages: [{ from: "526441234567", id: "wamid.pide", timestamp: String(Math.floor(AHORA.getTime() / 1000)), type: "text", text: { body: "Quiero hablar con una persona" } }] } }] }] } });
    const tramas = [];
    for (let i = 0; i < 3; i += 1) tramas.push(await a.siguiente());
    const solicitud = tramas.find((t) => t.evento === "conversacion.actualizada");
    assert.deepEqual(solicitud.datos, { conversacionId: convA.id, causa: "SOLICITUD_HUMANA", estado: "PENDIENTE_ASESOR", caja: { habilitada: true, motivo: null } });
    assert.ok(tramas.some((t) => t.evento === "mensaje.nuevo"));
    assert.ok(tramas.some((t) => t.evento === "no_leidos"));
  });
});

test("[EQ-139] si el aspirante se reasigna a otro colaborador, el anterior deja de recibir sus eventos", { timeout: 20000 }, async () => {
  await conServidor(async ({ iniciarSesion, sse, monitoreo, convA, entrante }) => {
    const a = await sse((await iniciarSesion("00000252115")).cookie);
    const b = await sse((await iniciarSesion("00000233231")).cookie);
    await a.siguiente(); await b.siguiente();
    monitoreo.aspirantes.find((x) => x.id === "a1").colaboradorId = "colab-002";
    await entrante(convA, "a1", "wamid.in5", "Ahora soy de B");
    assert.deepEqual(await a.sinTramas(), []);
    assert.equal((await b.siguiente()).datos.mensaje.contenido, "Ahora soy de B");
  });
});

test("[EQ-139] Last-Event-ID: al reconectar recibe solo lo que se perdió, en orden y sin repetir", { timeout: 20000 }, async () => {
  await conServidor(async ({ iniciarSesion, sse, convA, entrante }) => {
    const sesion = await iniciarSesion("00000252115");
    const primera = await sse(sesion.cookie);
    await primera.siguiente();
    await entrante(convA, "a1", "wamid.r1", "uno");
    const visto = await primera.siguiente();                // mensaje.nuevo «uno»
    const ultimoVisto = (await primera.siguiente()).id;     // no_leidos
    primera.cerrar();
    await new Promise((r) => setTimeout(r, 80));
    await entrante(convA, "a1", "wamid.r2", "dos");
    await entrante(convA, "a1", "wamid.r3", "tres");

    const segunda = await sse(sesion.cookie, { "Last-Event-ID": ultimoVisto });
    await segunda.siguiente(); // conectado
    const recibidos = [];
    for (let i = 0; i < 4; i += 1) recibidos.push(await segunda.siguiente());
    assert.deepEqual(recibidos.filter((t) => t.evento === "mensaje.nuevo").map((t) => t.datos.mensaje.contenido), ["dos", "tres"]);
    assert.equal(recibidos.some((t) => t.datos?.mensaje?.contenido === "uno"), false);
    const ids = recibidos.map((t) => Number(t.id.split(":")[1]));
    assert.deepEqual(ids, [...ids].sort((x, y) => x - y), "en orden");
    assert.ok(ids[0] > Number(visto.id.split(":")[1]));
    // Y lo nuevo sigue llegando en vivo, sin duplicar lo recuperado.
    await entrante(convA, "a1", "wamid.r4", "cuatro");
    assert.equal((await segunda.siguiente()).datos.mensaje.contenido, "cuatro");
  });
});

test("[EQ-139] Last-Event-ID de otra época o ya fuera del buffer pide resincronizar por REST", { timeout: 20000 }, async () => {
  await conServidor(async ({ iniciarSesion, sse, convA, entrante }) => {
    const sesion = await iniciarSesion("00000252115");
    const otraEpoca = await sse(sesion.cookie, { "Last-Event-ID": "deadbeef:5" });
    await otraEpoca.siguiente();
    const r = await otraEpoca.siguiente();
    assert.deepEqual([r.evento, r.datos.motivo], ["resincronizar", "servidor_reiniciado"]);
    const basura = await sse(sesion.cookie, { "Last-Event-ID": "esto-no-es-un-id" });
    await basura.siguiente();
    assert.equal((await basura.siguiente()).evento, "resincronizar");
    void convA; void entrante;
  }, { opcionesCanalChat: { intervaloLatidoMs: 40, tamanoBuffer: 2 } });
});

test("[EQ-139] con el buffer desbordado se pide resincronizar en vez de entregar con huecos", { timeout: 20000 }, async () => {
  await conServidor(async ({ iniciarSesion, sse, convA, entrante }) => {
    const sesion = await iniciarSesion("00000252115");
    const primera = await sse(sesion.cookie);
    await primera.siguiente();
    await entrante(convA, "a1", "wamid.d1", "uno");
    await primera.siguiente(); const ultimo = (await primera.siguiente()).id;
    primera.cerrar();
    for (let i = 2; i <= 5; i += 1) await entrante(convA, "a1", `wamid.d${i}`, `m${i}`); // 8 eventos con buffer de 2
    const segunda = await sse(sesion.cookie, { "Last-Event-ID": ultimo });
    await segunda.siguiente();
    const r = await segunda.siguiente();
    assert.deepEqual([r.evento, r.datos.motivo], ["resincronizar", "eventos_perdidos"]);
  }, { opcionesCanalChat: { intervaloLatidoMs: 40, tamanoBuffer: 2 } });
});

test("[EQ-139] el latido llega periódicamente y al cerrar sesión la conexión se cierra sin enviar datos", { timeout: 20000 }, async () => {
  await conServidor(async ({ iniciarSesion, sse, convA, entrante }) => {
    const sesion = await iniciarSesion("00000252115");
    const canal = await sse(sesion.cookie);
    await canal.siguiente();
    await canal.siguiente((t) => t.comentario === "ping", 2000);

    assert.equal((await sesion.pedir("/api/v1/auth/logout", "POST", {})).status, 200);
    await entrante(convA, "a1", "wamid.l1", "después del logout");
    const cierre = await canal.siguiente((t) => t.evento === "cerrado", 2000);
    assert.equal(cierre.datos.motivo, "sesion_expirada");
    assert.equal(canal.tramas.some((t) => t.evento === "mensaje.nuevo"), false, "nada de datos tras el logout");
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(canal.terminado, true);
  });
});

test("[EQ-139] apagar el servidor cierra las conexiones SSE y no se queda colgado", { timeout: 20000 }, async () => {
  let canalAbierto;
  await conServidor(async ({ iniciarSesion, sse }) => {
    canalAbierto = await sse((await iniciarSesion("00000252115")).cookie);
    await canalAbierto.siguiente();
  });
  const cierre = canalAbierto.tramas.find((t) => t.evento === "cerrado");
  assert.equal(cierre?.datos.motivo, "servidor_detenido");
});

// ---------------------------------------------------------------------------
// Pruebas del canal con conexiones simuladas (límites, cliente lento, limpieza)
// ---------------------------------------------------------------------------
function resFalsa() {
  const res = new EventEmitter();
  Object.assign(res, { escrito: "", terminada: false, writableLength: 0, headers: null, status: null });
  res.writeHead = (status, headers) => { res.status = status; res.headers = headers; };
  res.flushHeaders = () => {};
  res.write = (t) => { res.escrito += t; return true; };
  res.end = () => { res.terminada = true; res.emit("close"); };
  return res;
}
const reqFalsa = (cabeceras = {}) => Object.assign(new EventEmitter(), { headers: cabeceras, socket: { setTimeout() {}, setNoDelay() {} } });

function canalDePrueba(opciones = {}) {
  const monitoreo = new RepositorioMonitoreoMemoria({ aspirantes: [{ id: "a1", colaboradorId: "col-A", nombreCompleto: "Ana", telefono: "+526441234567" }], estados: [], actividades: [] });
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => AHORA });
  const canal = new CanalEventosChat({ repositorioMensajeria: repo, repositorioMonitoreo: monitoreo, intervaloLatidoMs: 10_000, ...opciones });
  return { canal, repo, monitoreo };
}
const conectarFalso = async (canal, idInstitucional = "col-A", extra = {}) => {
  const req = reqFalsa(extra.cabeceras); const res = resFalsa();
  await canal.conectar(req, res, { usuario: { idInstitucional }, sesionVigente: extra.sesionVigente });
  return { req, res };
};

test("[EQ-139] más de maxConexionesPorUsuario cierra la más antigua; otro usuario no se ve afectado", async () => {
  const { canal } = canalDePrueba({ maxConexionesPorUsuario: 2 });
  const c1 = await conectarFalso(canal); const c2 = await conectarFalso(canal); const otro = await conectarFalso(canal, "col-B");
  const c3 = await conectarFalso(canal);
  assert.match(c1.res.escrito, /event: cerrado\ndata: {"motivo":"demasiadas_conexiones"}/);
  assert.equal(c1.res.terminada, true);
  assert.equal(c2.res.terminada || c3.res.terminada || otro.res.terminada, false);
  assert.equal(canal.conexionesActivas, 3);
  canal.cerrarTodo();
  assert.equal(canal.conexionesActivas, 0);
});

test("[EQ-139] al llegar al máximo global responde 503 con Retry-After", async () => {
  const { canal } = canalDePrueba({ maxConexiones: 1 });
  await conectarFalso(canal);
  const rechazada = await conectarFalso(canal, "col-B");
  assert.equal(rechazada.res.status, 503);
  assert.equal(rechazada.res.headers["Retry-After"], "10");
  assert.match(rechazada.res.escrito, /^$/); // el cuerpo va en end(), no en write()
  canal.cerrarTodo();
});

test("[EQ-139] una conexión que el cliente cierra se limpia (sin fugas de temporizadores ni conexiones)", async () => {
  const { canal } = canalDePrueba();
  const c = await conectarFalso(canal);
  assert.equal(canal.conexionesActivas, 1);
  c.req.emit("close");
  assert.equal(canal.conexionesActivas, 0);
  await canal.publicar("chat.conversacion.leida", { conversacionId: "x" }); // no debe fallar sin conexiones
});

test("[EQ-139] un cliente que no lee (escritura acumulada) se cierra en vez de crecer sin límite", async () => {
  const { canal, repo } = canalDePrueba({ maxBytesPendientes: 100 });
  const conv = await repo.crearConversacion({ aspiranteId: "a1", colaboradorId: "col-A" });
  const c = await conectarFalso(canal);
  c.res.writableLength = 5000;
  await canal.publicar("chat.conversacion.leida", { conversacionId: conv.id });
  assert.equal(c.res.terminada, true);
  assert.equal(canal.conexionesActivas, 0);
  assert.equal(c.res.escrito.includes("event: no_leidos"), false);
});

test("[EQ-139] eventos sin conversación, de otra cartera o de claves desconocidas no se entregan", async () => {
  const { canal, repo } = canalDePrueba();
  const ajena = await repo.crearConversacion({ aspiranteId: "inexistente", colaboradorId: "col-B" });
  const c = await conectarFalso(canal);
  const inicial = c.res.escrito;
  await canal.publicar("chat.conversacion.leida", {});
  await canal.publicar("chat.conversacion.leida", { conversacionId: "no-existe" });
  await canal.publicar("chat.conversacion.leida", { conversacionId: ajena.id });
  await canal.publicar("algo.desconocido", { conversacionId: ajena.id });
  await canal.publicar("mensajeria.respuesta_recibida", { conversacionId: ajena.id, mensajeId: "nada" });
  assert.equal(c.res.escrito, inicial);
  canal.cerrarTodo();
});

test("[EQ-139] los eventos se entregan en el orden en que se publicaron, aunque se publiquen a la vez", async () => {
  const { canal, repo } = canalDePrueba();
  const conv = await repo.crearConversacion({ aspiranteId: "a1", colaboradorId: "col-A" });
  const c = await conectarFalso(canal);
  await Promise.all([
    canal.publicar("chat.conversacion.leida", { conversacionId: conv.id }),
    canal.publicar("chat.conversacion.tomada", { conversacionId: conv.id }),
    canal.publicar("chat.conversacion.devuelta_ia", { conversacionId: conv.id }),
  ]);
  const causas = [...c.res.escrito.matchAll(/event: (\S+)\nid: \S+:(\d+)/g)].map((m) => [m[1], Number(m[2])]);
  assert.deepEqual(causas.map((x) => x[0]), ["no_leidos", "conversacion.actualizada", "conversacion.actualizada"]);
  assert.deepEqual(causas.map((x) => x[1]), [1, 2, 3]);
  canal.cerrarTodo();
});

test("[EQ-139] el canal escucha exactamente los eventos del chat y se desuscribe al cerrar", async () => {
  const bus = crearBusEnMemoria();
  const suscritos = [];
  const espiado = { ...bus, suscribir: (clave, fn) => { suscritos.push(clave); return bus.suscribir(clave, fn); } };
  const { canal } = canalDePrueba();
  canal.suscribir(espiado);
  assert.deepEqual(suscritos, [...CLAVES_TIEMPO_REAL]);
  const c = await conectarFalso(canal);
  canal.cerrarTodo();
  assert.match(c.res.escrito, /"motivo":"servidor_detenido"/);
  assert.equal(canal.cancelaciones.length, 0);
});

test("[EQ-139] sin bus el módulo responde 501 en /eventos en vez de fallar", async () => {
  const { repo, monitoreo } = canalDePrueba();
  const modulo = crearModuloChat({ repositorioMensajeria: repo, repositorioMonitoreo: monitoreo });
  const res = resFalsa();
  res.setHeader = () => {};
  const escritura = [];
  res.writeHead = (s) => escritura.push(s);
  res.end = () => {};
  await modulo.enrutador({ method: "GET", url: "/api/v1/chat/eventos", headers: {} }, res, { usuario: { idInstitucional: "col-A" } });
  assert.deepEqual(escritura, [501]);
});
