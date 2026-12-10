/**
 * HU4-14 (EQ-140) · Ícono global del chat con contador y reconexión.
 * Se prueban el canal (máquina de estados de la reconexión, con un EventSource falso y un reloj manual),
 * los textos del ícono y, contra el servidor real, que el SSE de EQ-139 entrega el contador que el ícono pinta.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { crearCanalChat, esperaReintento, ESPERA_MAXIMA_MS, RUTA_EVENTOS } from "../frontend/js/chat-canal.js";
import { etiquetaIcono, indicadorConexion, textoContador, RUTA_CHAT } from "../frontend/js/chat-icono.js";
import { crearServidor } from "../src/servidor.js";

/** EventSource falso: guarda las instancias y deja disparar eventos a mano. */
function fabricaEventSource() {
  const instancias = [];
  class EventSourceFalso {
    constructor(url, opciones) {
      this.url = url;
      this.opciones = opciones;
      this.readyState = 0;
      this.cerrada = false;
      this.oyentes = new Map();
      instancias.push(this);
    }
    addEventListener(tipo, fn) { (this.oyentes.get(tipo) ?? this.oyentes.set(tipo, []).get(tipo)).push(fn); }
    close() { this.cerrada = true; this.readyState = 2; }
    emitir(tipo, datos) { for (const fn of this.oyentes.get(tipo) ?? []) fn({ data: JSON.stringify(datos) }); }
    fallar(readyState) { this.readyState = readyState; this.onerror?.({}); }
  }
  return { EventSourceFalso, instancias, ultima: () => instancias.at(-1) };
}

/** Temporizador manual: `correr()` ejecuta lo pendiente. */
function relojManual() {
  const tareas = new Map();
  let n = 0;
  return {
    setTimeout: (fn, ms) => { tareas.set(++n, { fn, ms }); return n; },
    clearTimeout: (id) => tareas.delete(id),
    pendientes: () => [...tareas.values()].map((t) => t.ms),
    correr() { const lista = [...tareas.values()]; tareas.clear(); for (const t of lista) t.fn(); },
  };
}

const esperarMicrotareas = () => new Promise((resolve) => setImmediate(resolve));

function crear({ sesion = "valida", total = 7 } = {}) {
  const es = fabricaEventSource();
  const reloj = relojManual();
  const estados = [];
  const resincronizaciones = [];
  const canal = crearCanalChat({
    EventSourceCtor: es.EventSourceFalso,
    verificarSesion: async () => (typeof sesion === "function" ? sesion() : sesion),
    consultarTotal: async () => total,
    temporizador: reloj,
    aleatorio: () => 0.5,
  });
  canal.en("estado", (d) => estados.push(d.estado));
  canal.en("resincronizar", (d) => resincronizaciones.push(d.motivo));
  return { canal, es, reloj, estados, resincronizaciones };
}

// ===========================================================================
// Textos del ícono
// ===========================================================================
test("[EQ-140] Contador: oculto en 0, número exacto hasta 99 y «99+» después", () => {
  assert.deepEqual([0, null, -1, 1, 42, 99, 100, 1500].map(textoContador), ["", "", "", "1", "42", "99", "99+", "99+"]);
});

test("[EQ-140] Etiqueta accesible y tooltip con el estado de la conexión", () => {
  assert.equal(etiquetaIcono({ total: 0, estado: "conectado" }), "Chat: sin mensajes nuevos");
  assert.equal(etiquetaIcono({ total: 1, estado: "conectado" }), "Chat: 1 mensaje sin leer");
  assert.equal(etiquetaIcono({ total: 3, estado: "reconectando" }), "Chat: 3 mensajes sin leer · Reconectando…");
  assert.equal(etiquetaIcono({ total: 3, estado: "reconectando", sinRed: true }), "Chat: 3 mensajes sin leer · Sin conexión a internet, reconectando…");
  assert.match(etiquetaIcono({ total: 0, estado: "pausado" }), /otra pestaña/);
  assert.deepEqual(["conectado", "conectando", "reconectando", "pausado", "detenido"].map(indicadorConexion), ["", "reconectando", "reconectando", "inactivo", "inactivo"]);
  assert.equal(RUTA_CHAT, "/app?vista=chat");
});

test("[EQ-140] Espera entre reintentos: 1 s, 2 s, 4 s… con tope de 30 s y ±20 % de variación", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 10].map((n) => esperaReintento(n, () => 0.5)), [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  assert.equal(esperaReintento(0, () => 0), 800);
  assert.equal(esperaReintento(0, () => 1), 1200);
  assert.ok(esperaReintento(20, () => 1) <= ESPERA_MAXIMA_MS * 1.2);
});

// ===========================================================================
// Canal y reconexión
// ===========================================================================
test("[EQ-140] Conecta al SSE con la cookie, toma el total de «conectado» y lo actualiza con «no_leidos»", () => {
  const { canal, es, estados } = crear();
  const totales = [];
  canal.en("total", (t) => totales.push(t));
  canal.iniciar();
  canal.iniciar(); // no abre otra
  assert.equal(es.instancias.length, 1);
  assert.deepEqual([es.ultima().url, es.ultima().opciones], [RUTA_EVENTOS, { withCredentials: true }]);
  es.ultima().emitir("conectado", { totalNoLeidos: 4 });
  es.ultima().emitir("no_leidos", { conversacionId: "c1", noLeidos: 2, totalNoLeidos: 5 });
  es.ultima().emitir("no_leidos", { conversacionId: "c1", noLeidos: 2, totalNoLeidos: 5 }); // repetido: sin cambio
  assert.deepEqual([canal.estado, canal.totalNoLeidos, totales, estados], ["conectado", 5, [4, 5], ["conectando", "conectado"]]);
});

test("[EQ-140] Si el navegador puede reintentar solo, se le deja (manda Last-Event-ID) y no se pide resincronizar", () => {
  const { canal, es, reloj, estados, resincronizaciones } = crear();
  canal.iniciar();
  es.ultima().emitir("conectado", { totalNoLeidos: 1 });
  es.ultima().fallar(0); // CONNECTING
  assert.equal(canal.estado, "reconectando");
  assert.deepEqual(reloj.pendientes(), [], "no programa nada propio");
  es.ultima().readyState = 1;
  es.ultima().emitir("conectado", { totalNoLeidos: 3 });
  assert.deepEqual([es.instancias.length, canal.estado, canal.totalNoLeidos, resincronizaciones], [1, "conectado", 3, []]);
  assert.deepEqual(estados, ["conectando", "conectado", "reconectando", "conectado"]);
});

test("[EQ-140] Conexión cerrada: revisa la sesión, reintenta con espera creciente y al volver pide resincronizar", async () => {
  const { canal, es, reloj, resincronizaciones } = crear();
  canal.iniciar();
  es.ultima().emitir("conectado", { totalNoLeidos: 2 });
  for (const espera of [1000, 2000, 4000]) {
    es.ultima().fallar(2); // CLOSED: el servidor no responde o respondió con error
    await esperarMicrotareas();
    assert.deepEqual([canal.estado, reloj.pendientes()], ["reconectando", [espera]]);
    reloj.correr();
  }
  assert.equal(es.instancias.length, 4);
  assert.ok(es.instancias.slice(0, 3).every((e) => e.cerrada), "las anteriores se cerraron");
  es.ultima().emitir("conectado", { totalNoLeidos: 6 });
  assert.deepEqual([canal.estado, canal.totalNoLeidos, canal.intentos, resincronizaciones], ["conectado", 6, 0, ["reconexion"]]);
  es.ultima().fallar(2);
  await esperarMicrotareas();
  assert.deepEqual(reloj.pendientes(), [1000], "tras conectar, la espera vuelve a empezar");
});

test("[EQ-140] El servidor se reinicia (`cerrado: servidor_detenido`) y luego `resincronizar`: el total se pide por REST", async () => {
  const { canal, es, reloj } = crear({ total: 9 });
  canal.iniciar();
  es.ultima().emitir("conectado", { totalNoLeidos: 2 });
  es.ultima().emitir("cerrado", { motivo: "servidor_detenido" });
  await esperarMicrotareas();
  assert.deepEqual([canal.estado, es.ultima().cerrada, reloj.pendientes()], ["reconectando", true, [1000]]);
  reloj.correr();
  es.ultima().emitir("conectado", { totalNoLeidos: 2 });
  es.ultima().emitir("resincronizar", { motivo: "servidor_reiniciado" });
  await esperarMicrotareas();
  assert.equal(canal.totalNoLeidos, 9);
});

test("[EQ-140] Sesión expirada o sin chat: se detiene y no reintenta", async () => {
  for (const [como, motivo] of [["evento", "sesion_expirada"], ["sesion", "sesion_expirada"], ["sin_chat", "sin_chat"]]) {
    const { canal, es, reloj } = crear({ sesion: como === "sin_chat" ? "sin_chat" : "expirada" });
    const detenidos = [];
    canal.en("detenido", (d) => detenidos.push(d.motivo));
    canal.iniciar();
    if (como === "evento") es.ultima().emitir("cerrado", { motivo: "sesion_expirada" });
    else es.ultima().fallar(2);
    await esperarMicrotareas();
    assert.deepEqual([canal.estado, detenidos, reloj.pendientes()], ["detenido", [motivo], []], como);
    canal.reconectarAhora();
    assert.equal(es.instancias.length, 1, "detenido no se reabre");
  }
});

test("[EQ-140] Más pestañas abiertas: se pausa sin expulsar a las demás y se reanuda al volver a esta", async () => {
  const { canal, es, reloj } = crear();
  canal.iniciar();
  es.ultima().emitir("conectado", { totalNoLeidos: 1 });
  es.ultima().emitir("cerrado", { motivo: "demasiadas_conexiones" });
  await esperarMicrotareas();
  assert.deepEqual([canal.estado, reloj.pendientes(), es.instancias.length], ["pausado", [], 1]);
  canal.alVolverVisible();
  assert.equal(es.instancias.length, 2);
  es.ultima().emitir("conectado", { totalNoLeidos: 1 });
  assert.equal(canal.estado, "conectado");
});

test("[EQ-140] Sin internet y de vuelta: muestra «reconectando» y `online` reconecta sin esperar", async () => {
  const { canal, es, reloj } = crear({ sesion: "sin_red" });
  const detalles = [];
  canal.en("estado", (d) => detalles.push(d));
  canal.iniciar();
  es.ultima().emitir("conectado", { totalNoLeidos: 0 });
  canal.alPerderRed();
  assert.equal(detalles.at(-1).sinRed, true);
  es.ultima().fallar(2);
  await esperarMicrotareas();
  assert.deepEqual(reloj.pendientes(), [1000], "sin red sigue reintentando");
  canal.reconectarAhora();
  assert.deepEqual([reloj.pendientes(), es.instancias.length], [[], 2]);
  canal.alVolverVisible(); // ya está reconectando sin temporizador pendiente: no duplica
  assert.equal(es.instancias.length, 2);
});

test("[EQ-140] Un oyente con error no rompe el canal; cancelar la suscripción funciona", () => {
  const { canal, es } = crear();
  const vistos = [];
  canal.en("total", () => { throw new Error("falla"); });
  const cancelar = canal.en("total", (t) => vistos.push(t));
  const original = console.error;
  console.error = () => {};
  try {
    canal.iniciar();
    es.ultima().emitir("conectado", { totalNoLeidos: 1 });
    cancelar();
    es.ultima().emitir("no_leidos", { totalNoLeidos: 2 });
  } finally {
    console.error = original;
  }
  assert.deepEqual([vistos, canal.totalNoLeidos], [[1], 2]);
});

// ===========================================================================
// Con el servidor real
// ===========================================================================
test("[EQ-140] El SSE real entrega al colaborador el total que pinta el ícono; el administrador no tiene chat", async () => {
  const servidor = crearServidor({ botActivo: false });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const entrar = async (identificador, password) => (await fetch(`${base}/api/v1/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador, password }),
  })).headers.get("set-cookie").split(";")[0];
  const controlador = new AbortController();
  try {
    const colaborador = await entrar("00000252115", "Password123!");
    const { totalNoLeidos } = await (await fetch(`${base}/api/v1/chat/conversaciones?limit=1`, { headers: { Cookie: colaborador } })).json();
    const sse = await fetch(base + RUTA_EVENTOS, { headers: { Cookie: colaborador, Accept: "text/event-stream" }, signal: controlador.signal });
    assert.equal(sse.status, 200);
    const lector = sse.body.getReader();
    let texto = "";
    while (!texto.includes("\n\n", texto.indexOf("event: conectado"))) texto += new TextDecoder().decode((await lector.read()).value);
    const datos = JSON.parse(texto.match(/event: conectado\ndata: (.*)\n/)[1]);
    assert.equal(datos.totalNoLeidos, totalNoLeidos);
    assert.match(texto, /retry: 3000/);

    const admin = await entrar("00000100001", "AdminPassword2026!");
    assert.equal((await fetch(base + RUTA_EVENTOS, { headers: { Cookie: admin } })).status, 403);
    assert.equal((await fetch(`${base}/app/js/chat-icono.js`, { headers: { Cookie: colaborador } })).status, 200);
    assert.equal((await fetch(`${base}/app/css/chat-icono.css`, { headers: { Cookie: colaborador } })).status, 200);
  } finally {
    controlador.abort();
    await new Promise((resolve) => servidor.close(resolve));
  }
});

test("[EQ-140] Todas las pantallas con barra superior cargan el ícono", async () => {
  for (const pagina of ["index.html", "simulador.html", "colaboradores/listado.html", "colaboradores/registro.html", "colaboradores/transferencia.html", "conocimiento/index.html"]) {
    const html = await readFile(new URL(`../frontend/${pagina}`, import.meta.url), "utf8");
    assert.match(html, /id="usuario"/, pagina);
    assert.match(html, /<script src="\/app\/js\/chat-icono\.js" type="module"><\/script>/, pagina);
  }
  const codigo = await readFile(new URL("../frontend/js/chat-icono.js", import.meta.url), "utf8");
  assert.doesNotMatch(codigo, /innerHTML|insertAdjacentHTML/);
});
