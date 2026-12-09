/**
 * HU5-5 (EQ-165) · Detección de inactividad con tarea programada.
 * Reglas: docs/EQ-161_HU5-1_definicion_funcional.md (§3.3, RN-HU5-07, §10).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  crearDeteccionInactividad, descartarAlerta, programarDeteccionInactividad, RepositorioAlertasMemoria, TIPO_RELOJ_CAMBIADO,
} from "../src/modulos/alertas/index.js";
import { RepositorioMensajeriaMemoria, crearModuloMensajeria } from "../src/modulos/mensajeria/index.js";
import { crearModuloMonitoreo } from "../src/modulos/monitoreo/index.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { crearRelojControlable } from "../src/compartido/tiempo/reloj.js";
import { crearServidor } from "../src/servidor.js";

const DIA = 86_400_000;
const T0 = Date.parse("2026-12-01T17:00:00.000Z");
const iso = (ms) => new Date(ms).toISOString();

/** Mensajería en memoria con mensajes por aspirante: [direccion, remitente, ms]. */
async function mensajeria(porAspirante) {
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => new Date(T0) });
  const ids = {};
  for (const [aspiranteId, mensajes] of Object.entries(porAspirante)) {
    const conv = await repo.crearConversacion({ aspiranteId, colaboradorId: "colab-001" });
    for (const [direccion, remitenteTipo, ms] of mensajes) {
      const m = await repo.agregarMensaje(conv.id, { direccion, remitenteTipo, contenido: "x", estadoEntrega: "ENTREGADO", fechaEnvio: iso(ms) });
      if (direccion === "ENTRANTE") ids[aspiranteId] = m.id;
    }
  }
  return { repo, ids };
}

const destinos = {
  "asp-a": { colaboradorId: "00000252115", campus: "Campus Guaymas", estadoSolicitud: "EN_REVISION" },
  "asp-b": { colaboradorId: "00000252115", campus: "Campus Guaymas", estadoSolicitud: "RECIBIDA" },
  "asp-acept": { colaboradorId: "00000252115", campus: "Campus Guaymas", estadoSolicitud: "ACEPTADA" },
  "asp-rech": { colaboradorId: "00000252115", campus: "Campus Guaymas", estadoSolicitud: "RECHAZADA" },
  "asp-sin": { colaboradorId: null, campus: "Campus Navojoa", estadoSolicitud: "EN_REVISION" },
};

function armar(repoMensajeria, { ahora }) {
  const repositorio = new RepositorioAlertasMemoria();
  const reloj = { ms: ahora };
  const deteccion = crearDeteccionInactividad({
    repositorio,
    buscarUltimosEntrantes: (f) => repoMensajeria.ultimosEntrantesPorAspirante(f),
    resolverDestino: async (id) => destinos[id] ?? null,
    reloj: () => new Date(reloj.ms),
    zonaHoraria: () => "America/Hermosillo",
  });
  return { repositorio, deteccion, reloj };
}

test("[EQ-165] ultimosEntrantesPorAspirante: el último ENTRANTE de cada aspirante, en todas sus conversaciones", async () => {
  const { repo } = await mensajeria({
    "asp-a": [["ENTRANTE", "ASPIRANTE", T0 - 10 * DIA], ["SALIENTE", "BOT_IA", T0 - 9 * DIA], ["ENTRANTE", "ASPIRANTE", T0 - 8 * DIA], ["SALIENTE", "COLABORADOR", T0 - DIA]],
    "asp-b": [["SALIENTE", "SISTEMA", T0 - 20 * DIA]],
  });
  const conv2 = await repo.crearConversacion({ aspiranteId: "asp-a" });
  await repo.agregarMensaje(conv2.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "y", fechaEnvio: iso(T0 - 2 * DIA) });

  const todos = await repo.ultimosEntrantesPorAspirante();
  assert.deepEqual(todos.map((u) => [u.aspiranteId, u.fechaEnvio, u.conversacionId]), [["asp-a", iso(T0 - 2 * DIA), conv2.id]],
    "asp-b nunca escribió; para asp-a cuenta el más reciente, aunque sea de otra conversación");
  assert.deepEqual(await repo.ultimosEntrantesPorAspirante({ hasta: iso(T0 - 3 * DIA) }), []);
});

test("[EQ-165] 168 h exactas desde el último entrante; los salientes (bot, colaborador, HU 1) no reinician el conteo", async () => {
  const { repo, ids } = await mensajeria({
    "asp-a": [["ENTRANTE", "ASPIRANTE", T0], ["SALIENTE", "COLABORADOR", T0 + 6 * DIA], ["SALIENTE", "SISTEMA", T0 + 6.5 * DIA]],
  });
  const { repositorio, deteccion, reloj } = armar(repo, { ahora: T0 + 7 * DIA - 1 });
  assert.equal((await deteccion.ejecutar()).creadas, 0, "167:59:59.999 todavía no");
  reloj.ms = T0 + 7 * DIA;
  const r = await deteccion.ejecutar();
  assert.deepEqual([r.candidatos, r.creadas], [1, 1]);
  const [alerta] = (await repositorio.listarPendientes({ colaboradorId: "00000252115" })).alertas;
  assert.deepEqual(
    [alerta.motivo, alerta.prioridad, alerta.ultimoMensajeEntranteId, alerta.ocurrioEn, alerta.creadaEn],
    ["INACTIVIDAD", 3, ids["asp-a"], iso(T0 + 7 * DIA), iso(T0 + 7 * DIA)]);
  assert.deepEqual(alerta.detalle, {
    ultimoMensajeEntranteEn: iso(T0), ultimoMensajeEntranteLocal: "martes 01/12/2026 10:00 (America/Hermosillo)", zonaHoraria: "America/Hermosillo",
  });
});

test("[EQ-165] Una alerta por episodio: otra ejecución no duplica; lo descartado no vuelve; si escribe de nuevo, es otro episodio", async () => {
  const { repo } = await mensajeria({ "asp-a": [["ENTRANTE", "ASPIRANTE", T0]] });
  const { repositorio, deteccion, reloj } = armar(repo, { ahora: T0 + 8 * DIA });
  assert.equal((await deteccion.ejecutar()).creadas, 1);
  const segunda = await deteccion.ejecutar();
  assert.deepEqual([segunda.creadas, segunda.existentes], [0, 1]);

  const [alerta] = (await repositorio.listarPendientes({ colaboradorId: "00000252115" })).alertas;
  await repositorio.guardarTransicion(descartarAlerta(alerta, { por: "00000252115", en: new Date(reloj.ms) }));
  reloj.ms += DIA;
  assert.equal((await deteccion.ejecutar()).creadas, 0, "el mismo episodio descartado no reaparece");

  const [conv] = [...repo.conversaciones.values()];
  await repo.agregarMensaje(conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "sigo aquí", fechaEnvio: iso(reloj.ms) });
  assert.equal((await deteccion.ejecutar()).creadas, 0, "acaba de escribir");
  reloj.ms += 7 * DIA;
  assert.equal((await deteccion.ejecutar()).creadas, 1, "nuevo episodio después de otros 7 días");
});

test("[EQ-165] Omite aceptados, rechazados, desconocidos y a quien nunca escribió; sin colaborador va a la bandeja del campus", async () => {
  const viejo = T0 - 30 * DIA;
  const { repo } = await mensajeria({
    "asp-acept": [["ENTRANTE", "ASPIRANTE", viejo]],
    "asp-rech": [["ENTRANTE", "ASPIRANTE", viejo]],
    "asp-desconocido": [["ENTRANTE", "ASPIRANTE", viejo]],
    "asp-b": [["SALIENTE", "SISTEMA", viejo]],
    "asp-sin": [["ENTRANTE", "ASPIRANTE", viejo]],
  });
  const { repositorio, deteccion } = armar(repo, { ahora: T0 });
  const r = await deteccion.ejecutar();
  assert.deepEqual([r.candidatos, r.creadas, r.omitidos], [4, 1, 3]);
  assert.equal((await repositorio.listarPendientes({ colaboradorId: null, campus: "Campus Navojoa" })).total, 1);
  assert.equal(await repositorio.contarPendientes({ colaboradorId: "00000252115" }), 0);
});

test("[EQ-165] Escala: 5 000 aspirantes con 3 mensajes cada uno en una sola revisión", async () => {
  const repo = new RepositorioMensajeriaMemoria({ reloj: () => new Date(T0) });
  for (let i = 0; i < 5_000; i += 1) {
    const conv = await repo.crearConversacion({ aspiranteId: `asp-${i}` });
    const base = T0 - (i % 2 === 0 ? 10 : 2) * DIA;
    await repo.agregarMensaje(conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "a", fechaEnvio: iso(base) });
    await repo.agregarMensaje(conv.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "b", fechaEnvio: iso(base + 60_000) });
    await repo.agregarMensaje(conv.id, { direccion: "SALIENTE", remitenteTipo: "COLABORADOR", contenido: "c", fechaEnvio: iso(base + DIA) });
  }
  const repositorio = new RepositorioAlertasMemoria();
  const deteccion = crearDeteccionInactividad({
    repositorio, buscarUltimosEntrantes: (f) => repo.ultimosEntrantesPorAspirante(f),
    resolverDestino: async () => ({ colaboradorId: "00000252115", campus: "Campus Guaymas", estadoSolicitud: "EN_REVISION" }),
    reloj: () => new Date(T0),
  });
  const inicio = performance.now();
  const r = await deteccion.ejecutar();
  const ms = performance.now() - inicio;
  assert.deepEqual([r.candidatos, r.creadas], [2_500, 2_500], "solo la mitad lleva 7 días sin escribir");
  assert.ok(ms < 5_000, `tardó ${Math.round(ms)} ms`);
  const inicio2 = performance.now();
  assert.equal((await deteccion.ejecutar()).existentes, 2_500);
  assert.ok(performance.now() - inicio2 < 5_000);
});

test("[EQ-165] Dos ejecuciones al mismo tiempo no se enciman; un fallo se reporta sin lanzar", async () => {
  const { repo } = await mensajeria({ "asp-a": [["ENTRANTE", "ASPIRANTE", T0]] });
  const { deteccion } = armar(repo, { ahora: T0 + 8 * DIA });
  const [a, b] = await Promise.all([deteccion.ejecutar(), deteccion.ejecutar()]);
  assert.equal(a, b, "la segunda llamada recibe la misma revisión");
  assert.equal(a.creadas, 1);

  const errores = [];
  const rota = crearDeteccionInactividad({
    repositorio: new RepositorioAlertasMemoria(), buscarUltimosEntrantes: async () => { throw new Error("mensajería caída"); },
    resolverDestino: async () => null, registrarError: (m) => errores.push(m),
  });
  assert.deepEqual(await rota.ejecutar(), { error: "mensajería caída" });
  assert.match(errores[0], /mensajería caída/);
  assert.throws(() => crearDeteccionInactividad({ repositorio: new RepositorioAlertasMemoria() }), /buscarUltimosEntrantes/);
});

test("[EQ-165] Programación: corre al mover el reloj (BASE-17) y se detiene al cerrar", async () => {
  const bus = crearBusEnMemoria();
  let corridas = 0;
  const tarea = programarDeteccionInactividad({ ejecutar: async () => { corridas += 1; } }, { bus, intervaloMs: 3_600_000, primeraEjecucionMs: 3_600_000 });
  await bus.publicar(TIPO_RELOJ_CAMBIADO, { datos: {} });
  assert.equal(corridas, 1);
  tarea.detener();
  await bus.publicar(TIPO_RELOJ_CAMBIADO, { datos: {} });
  assert.equal(corridas, 1, "detenida ya no corre");
});

test("[EQ-165] De punta a punta: Carlos escribe por WhatsApp, se adelanta el reloj 7 días y Sebastián ve la alerta", async () => {
  const reloj = crearRelojControlable({ inicio: iso(T0), avanza: false });
  const bus = crearBusEnMemoria();
  const moduloMonitoreo = crearModuloMonitoreo();
  const moduloMensajeria = crearModuloMensajeria({ repositorioMonitoreo: moduloMonitoreo.repositorio, bus, reloj: () => reloj.ahora() });
  // Solo Carlos tiene mensajes en esta prueba (sin los datos semilla de conversaciones).
  moduloMensajeria.repositorio.mensajes.length = 0;
  moduloMensajeria.repositorio.conversaciones.clear();
  const servidor = crearServidor({
    bus, moduloMonitoreo, moduloMensajeria, relojControlable: reloj, duracionSesionMs: 86_400_000,
    programarTareas: true, tareaInactividad: { intervaloMs: 3_600_000, primeraEjecucionMs: 3_600_000 },
  });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    const cookie = (await fetch(`${base}/api/v1/auth/login`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: "00000252115", password: "Password123!" }),
    })).headers.get("set-cookie").split(";")[0];
    const llamar = async (metodo, ruta, cuerpo) => (await fetch(base + ruta, {
      method: metodo, headers: { Cookie: cookie, "Content-Type": "application/json" }, body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    })).json();
    const carlos = await moduloMonitoreo.repositorio.obtenerAspirantePorId("asp-001");
    await bus.publicar("whatsapp.webhook.recibido", {
      eventId: "w-1", tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: iso(T0),
      datos: { entry: [{ changes: [{ value: { messages: [{ from: carlos.telefono.replace("+", ""), id: "wamid.in1", timestamp: String(T0 / 1000), type: "text", text: { body: "¿Qué documentos necesito?" } }] } }] }] },
    });

    await llamar("POST", "/api/v1/reloj/avanzar", { dias: 6, horas: 23 });
    assert.deepEqual(await llamar("GET", "/api/v1/alertas/contador"), { pendientes: 0 }, "6 días 23 horas: todavía no");

    await llamar("POST", "/api/v1/reloj/avanzar", { horas: 1 });
    const lista = await llamar("GET", "/api/v1/alertas");
    assert.equal(lista.total, 1);
    assert.deepEqual([lista.alertas[0].motivo, lista.alertas[0].aspirante.nombreCompleto, lista.alertas[0].motivoTexto],
      ["INACTIVIDAD", "Carlos Mendoza Armenta", "Sin mensajes del aspirante en 7 días"]);
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
});
