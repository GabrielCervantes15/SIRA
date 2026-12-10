/**
 * HU4-4 (EQ-130) · Simulador de WhatsApp (pantalla donde se actúa como aspirante).
 * Lógica de la pantalla (sin DOM), reglas de disponibilidad y la API completa sobre el servidor real:
 * lo que hace el "aspirante" debe recorrer la misma cadena que un webhook de Meta.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { crearServidor } from "../src/servidor.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { crearRelojControlable } from "../src/compartido/tiempo/reloj.js";
import { crearModuloMonitoreo } from "../src/modulos/monitoreo/index.js";
import { crearModuloMensajeria, detectarSolicitudHumana } from "../src/modulos/mensajeria/index.js";
import { evaluarDisponibilidad, telefonoMeta, PREFIJO_ENTRANTE_SIMULADO } from "../src/modulos/simulador-whatsapp/index.js";
import {
  ATAJOS, agruparPorDia, describirReloj, estadoDisponible, etiquetaDia, firmaChat, horaEstimada, iniciales,
  instanteDesdeLocal, localDesdeInstante, pendientesDeLeer, presentarBurbuja, validarTexto,
} from "../frontend/js/simulador-logica.js";

const T0 = "2026-12-09T17:00:00.000Z"; // miércoles 10:00 en Sonora
const SEBASTIAN = { id: "00000252115", password: "Password123!" }; // cartera colab-001 (asp-001 Carlos…)
const B = { id: "00000233231", password: "Password123!" };          // cartera de asp-004
const ADMIN = { id: "00000100001", password: "AdminPassword2026!" };
const API = "/api/v1/simulador-whatsapp";

async function conServidor(fn, opciones = {}) {
  const reloj = crearRelojControlable({ inicio: T0, avanza: false });
  const bus = crearBusEnMemoria();
  const moduloMonitoreo = crearModuloMonitoreo();
  const moduloMensajeria = crearModuloMensajeria({ repositorioMonitoreo: moduloMonitoreo.repositorio, bus, reloj: () => reloj.ahora() });
  const servidor = crearServidor({ bus, moduloMonitoreo, moduloMensajeria, relojControlable: reloj, botActivo: false, ...opciones });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const cookies = {};
  const cookie = async ({ id, password }) => (cookies[id] ??= (await fetch(`${base}/api/v1/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: id, password }),
  })).headers.get("set-cookie").split(";")[0]);
  const llamar = async (usuario, metodo, ruta, cuerpo, { crudo = false } = {}) => {
    const r = await fetch(base + ruta, {
      method: metodo,
      headers: { ...(usuario ? { Cookie: await cookie(usuario) } : {}), "Content-Type": "application/json" },
      body: cuerpo === undefined ? undefined : crudo ? cuerpo : JSON.stringify(cuerpo),
    });
    const texto = await r.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { /* HTML */ }
    return { status: r.status, json, texto };
  };
  try {
    await fn({ servidor, bus, reloj, llamar, monitoreo: moduloMonitoreo.repositorio, mensajeria: moduloMensajeria.repositorio });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

// ===========================================================================
// Lógica de la pantalla
// ===========================================================================
test("[EQ-130] Burbujas: lo del aspirante a la derecha; lo de SIRA a la izquierda con autor y palomitas", () => {
  const propio = presentarBurbuja({ direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", fechaEnvio: T0, estadoEntrega: "ENTREGADO" });
  assert.deepEqual([propio.lado, propio.autor, propio.hora, propio.entrega], ["propio", null, "10:00", null]);
  const bot = presentarBurbuja({ direccion: "SALIENTE", remitenteTipo: "BOT_IA", fechaEnvio: T0, estadoEntrega: "LEIDO" });
  assert.deepEqual([bot.lado, bot.autor, bot.entrega.icono, bot.entrega.leido], ["sira", "Asistente virtual", "✓✓", true]);
  assert.equal(presentarBurbuja({ direccion: "SALIENTE", remitenteTipo: "COLABORADOR", fechaEnvio: T0, estadoEntrega: "FALLIDO" }).entrega.fallido, true);
  assert.equal(presentarBurbuja({ direccion: "SALIENTE", remitenteTipo: "COLABORADOR", fechaEnvio: T0 }).autor, "Asesor de admisiones");
});

test("[EQ-130] Días como en WhatsApp, contra la hora del servidor (Sonora)", () => {
  const ahora = "2026-12-10T06:30:00.000Z"; // 9 dic 23:30 en Sonora
  assert.equal(etiquetaDia("2026-12-09T15:00:00.000Z", ahora), "Hoy");
  assert.equal(etiquetaDia("2026-12-08T20:00:00.000Z", ahora), "Ayer");
  assert.equal(etiquetaDia("2026-12-06T20:00:00.000Z", ahora), "Domingo");
  assert.equal(etiquetaDia("2026-11-20T20:00:00.000Z", ahora), "20/11/2026");
  const grupos = agruparPorDia([
    { id: 1, fechaEnvio: "2026-12-08T20:00:00.000Z" }, { id: 2, fechaEnvio: "2026-12-08T21:00:00.000Z" }, { id: 3, fechaEnvio: "2026-12-09T15:00:00.000Z" },
  ], ahora);
  assert.deepEqual(grupos.map((g) => [g.etiqueta, g.mensajes.length]), [["Ayer", 2], ["Hoy", 1]]);
});

test("[EQ-130] Estados de entrega: solo hacia adelante, FALLIDO final y «abrir el chat» marca lo pendiente", () => {
  assert.equal(estadoDisponible("ENVIADO", "ENTREGADO"), true);
  assert.equal(estadoDisponible("ENVIADO", "LEIDO"), true);
  assert.equal(estadoDisponible("LEIDO", "ENTREGADO"), false);
  assert.equal(estadoDisponible("LEIDO", "FALLIDO"), false);
  assert.equal(estadoDisponible("FALLIDO", "LEIDO"), false);
  assert.equal(estadoDisponible("ENTREGADO", "ENTREGADO"), false);
  const mensajes = [
    { id: "a", estadoSimulable: true, estadoEntrega: "ENVIADO" }, { id: "b", estadoSimulable: true, estadoEntrega: "LEIDO" },
    { id: "c", estadoSimulable: false, estadoEntrega: "ENTREGADO" }, { id: "d", estadoSimulable: true, estadoEntrega: "FALLIDO" },
  ];
  assert.deepEqual(pendientesDeLeer(mensajes).map((m) => m.id), ["a"]);
});

test("[EQ-130] Texto, reloj y fecha local de Sonora", () => {
  assert.equal(validarTexto("  "), "Escribe el mensaje del aspirante.");
  assert.match(validarTexto("x".repeat(4097)), /4096/);
  assert.equal(validarTexto("Hola"), null);
  assert.equal(iniciales("Carlos Mendoza Armenta"), "CM");

  assert.equal(instanteDesdeLocal("2026-12-10T14:30"), "2026-12-10T21:30:00.000Z");
  assert.equal(localDesdeInstante("2026-12-10T21:30:00.000Z"), "2026-12-10T14:30");
  assert.equal(instanteDesdeLocal("mañana"), null);

  assert.equal(describirReloj({ ahora: T0, simulado: false, avanza: true }).modo, "Hora real");
  const pausa = describirReloj({ ahora: T0, simulado: true, avanza: false });
  assert.deepEqual([pausa.modo, pausa.hora, pausa.fecha], ["Hora simulada · en pausa", "10:00", "Miércoles, 9 de diciembre de 2026"]);
  assert.equal(describirReloj({ ahora: T0, simulado: true, avanza: true }).modo, "Hora simulada · corriendo");
  assert.equal(horaEstimada({ ahora: T0, avanza: true }, 1000, 61_000).ahora, "2026-12-09T17:01:00.000Z");
  assert.equal(horaEstimada({ ahora: T0, avanza: false }, 1000, 61_000).ahora, T0);
  assert.notEqual(firmaChat({ mensajes: [{ id: 1, estadoEntrega: "ENVIADO" }] }), firmaChat({ mensajes: [{ id: 1, estadoEntrega: "LEIDO" }] }));
});

test("[EQ-130] Los escenarios rápidos disparan lo que prometen en el detector de HU 4 (EQ-136)", () => {
  const texto = (id) => ATAJOS.find((a) => a.id === id).texto;
  assert.equal(detectarSolicitudHumana(texto("solicitud")).resultado, "SOLICITUD");
  assert.equal(detectarSolicitudHumana(texto("ambigua")).resultado, "AMBIGUA");
  assert.equal(detectarSolicitudHumana(texto("negacion")).resultado, "NINGUNA");
  assert.equal(detectarSolicitudHumana(texto("faq")).resultado, "NINGUNA");
  assert.match(texto("html"), /<img/);
});

test("[EQ-130] Disponibilidad: solo con el proveedor simulado y fuera de producción", () => {
  assert.deepEqual(evaluarDisponibilidad({ entorno: "development", proveedorSimulado: true }), { disponible: true, motivo: null });
  assert.equal(evaluarDisponibilidad({ entorno: "production", proveedorSimulado: true }).disponible, false);
  assert.match(evaluarDisponibilidad({ entorno: "development", proveedorSimulado: false }).motivo, /Cloud API/);
  assert.equal(telefonoMeta("+52 644 123-4567"), "526441234567");
});

// ===========================================================================
// API del simulador
// ===========================================================================
test("[EQ-130] Sesión y alcance: colaborador ve su cartera, admin todos; búsqueda sin acentos o por teléfono", async () => {
  await conServidor(async ({ llamar, monitoreo }) => {
    assert.equal((await llamar(null, "GET", `${API}/estado`)).status, 401);
    const estado = (await llamar(SEBASTIAN, "GET", `${API}/estado`)).json;
    assert.deepEqual(estado, { disponible: true, motivo: null, relojControlable: true });

    const suyos = (await llamar(SEBASTIAN, "GET", `${API}/aspirantes?limite=200`)).json;
    const cartera = monitoreo.aspirantes.filter((a) => monitoreo.idInstitucionalDe(a.colaboradorId) === SEBASTIAN.id);
    assert.equal(suyos.total, cartera.length);
    assert.ok(suyos.aspirantes.every((a) => a.responsable === SEBASTIAN.id));
    const todos = (await llamar(ADMIN, "GET", `${API}/aspirantes?limite=200`)).json;
    assert.equal(todos.total, monitoreo.aspirantes.length);
    assert.ok(todos.aspirantes.some((a) => a.responsable === null), "el admin también ve a los que no tienen colaborador");

    const carlos = (await llamar(SEBASTIAN, "GET", `${API}/aspirantes?busqueda=carlos%20mendoza`)).json.aspirantes;
    assert.deepEqual(carlos.map((a) => a.id), ["asp-001"]);
    assert.deepEqual((await llamar(SEBASTIAN, "GET", `${API}/aspirantes?busqueda=6441234567`)).json.aspirantes.map((a) => a.id), ["asp-001"]);
    assert.equal((await llamar(SEBASTIAN, "GET", `${API}/aspirantes?limite=0`)).status, 400);

    // EQ-130: el enlace contextual abre un aspirante concreto sin saltarse el aislamiento de cartera.
    const albertoAdmin = await llamar(ADMIN, "GET", `${API}/aspirantes?aspiranteId=asp-039`);
    assert.deepEqual([albertoAdmin.json.total, albertoAdmin.json.aspirantes[0]?.id, albertoAdmin.json.aspirantes[0]?.nombre], [1, "asp-039", "Alberto Acosta Peña"]);
    const albertoGabriel = await llamar(B, "GET", `${API}/aspirantes?aspiranteId=asp-039`);
    assert.deepEqual([albertoGabriel.json.total, albertoGabriel.json.aspirantes[0]?.id], [1, "asp-039"]);
    const albertoSebastian = await llamar(SEBASTIAN, "GET", `${API}/aspirantes?aspiranteId=asp-039`);
    assert.equal(albertoSebastian.json.total, 0, "un colaborador no puede preseleccionar a alguien fuera de su cartera");
    const chatAlbertoVacio = await llamar(ADMIN, "GET", `${API}/aspirantes/asp-039/chat`);
    assert.deepEqual([chatAlbertoVacio.status, chatAlbertoVacio.json.conversacion, chatAlbertoVacio.json.mensajes.length], [200, null, 0]);
    const primerMensajeAlberto = await llamar(ADMIN, "POST", `${API}/aspirantes/asp-039/mensajes`, { texto: "Quiero hablar con una persona" });
    assert.equal(primerMensajeAlberto.status, 201, "el administrador puede iniciar la prueba de WhatsApp para Alberto");
    assert.equal((await llamar(ADMIN, "GET", `${API}/aspirantes/asp-039/chat`)).json.conversacion.estado, "PENDIENTE_ASESOR");
    assert.equal((await llamar(ADMIN, "GET", `${API}/aspirantes?aspiranteId=../../etc/passwd`)).status, 400);
  });
});

test("[EQ-130] El aspirante escribe: entra como webhook de Meta, con la hora del reloj, y dispara la solicitud humana y la alerta", async () => {
  await conServidor(async ({ llamar, reloj, servidor }) => {
    await llamar(SEBASTIAN, "POST", "/api/v1/reloj/avanzar", { dias: 1 });
    const enviado = await llamar(SEBASTIAN, "POST", `${API}/aspirantes/asp-001/mensajes`, { texto: "Quiero hablar con una persona" });
    assert.equal(enviado.status, 201);
    assert.ok(enviado.json.whatsappMessageId.startsWith(PREFIJO_ENTRANTE_SIMULADO));
    assert.equal(enviado.json.mensaje.fechaEnvio, reloj.ahora().toISOString());

    const chat = (await llamar(SEBASTIAN, "GET", `${API}/aspirantes/asp-001/chat`)).json;
    assert.equal(chat.aspirante.nombre, "Carlos Mendoza Armenta");
    assert.equal(chat.conversacion.estado, "PENDIENTE_ASESOR");
    const ultimo = chat.mensajes.at(-1);
    assert.deepEqual([ultimo.direccion, ultimo.remitenteTipo, ultimo.contenido, ultimo.reentregable], ["ENTRANTE", "ASPIRANTE", "Quiero hablar con una persona", true]);

    const alertas = (await llamar(SEBASTIAN, "GET", "/api/v1/alertas")).json;
    assert.deepEqual(alertas.alertas.map((a) => [a.motivo, a.aspirante.id]), [["SOLICITUD_HUMANA", "asp-001"]]);
  });
});

test("[EQ-130] Reentrega con el mismo id: SIRA no duplica el mensaje ni la alerta (HU4-C06)", async () => {
  await conServidor(async ({ llamar }) => {
    const { whatsappMessageId } = (await llamar(SEBASTIAN, "POST", `${API}/aspirantes/asp-001/mensajes`, { texto: "Quiero hablar con una persona" })).json;
    const antes = (await llamar(SEBASTIAN, "GET", `${API}/aspirantes/asp-001/chat`)).json.mensajes.length;
    for (let i = 0; i < 3; i += 1) {
      const r = await llamar(SEBASTIAN, "POST", `${API}/aspirantes/asp-001/mensajes`, { reentregar: whatsappMessageId });
      assert.deepEqual([r.status, r.json.reentregado], [200, true]);
    }
    assert.equal((await llamar(SEBASTIAN, "GET", `${API}/aspirantes/asp-001/chat`)).json.mensajes.length, antes);
    assert.equal((await llamar(SEBASTIAN, "GET", "/api/v1/alertas/contador")).json.pendientes, 1);
    assert.equal((await llamar(SEBASTIAN, "POST", `${API}/aspirantes/asp-007/mensajes`, { reentregar: whatsappMessageId })).status, 404, "de otro aspirante");
    assert.equal((await llamar(SEBASTIAN, "POST", `${API}/aspirantes/asp-001/mensajes`, { reentregar: "wamid.inventado" })).status, 404);
  });
});

test("[EQ-130] Estados de entrega de lo que SIRA envió: avanzan, no retroceden y FALLIDO lleva motivo", async () => {
  await conServidor(async ({ llamar, mensajeria }) => {
    await llamar(SEBASTIAN, "POST", `${API}/aspirantes/asp-001/mensajes`, { texto: "Hola" });
    const [conversacion] = await mensajeria.listarPorAspirante("asp-001").then((cs) => cs.filter((c) => c.estado !== "CERRADA"));
    const salientes = [];
    for (const n of [1, 2]) {
      salientes.push(await mensajeria.agregarMensaje(conversacion.id, {
        direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: `respuesta ${n}`, estadoEntrega: "ENVIADO",
        whatsappMessageId: `sim-wa-prueba-${n}`, fechaEnvio: new Date(Date.parse(T0) + n * 1000).toISOString(),
      }));
    }
    const estado = (wamid, cuerpo) => llamar(SEBASTIAN, "POST", `${API}/mensajes/${wamid}/estado`, cuerpo);

    let r = await estado("sim-wa-prueba-1", { estado: "LEIDO" });
    assert.deepEqual([r.status, r.json.aplicado, r.json.mensaje.estadoEntrega], [200, true, "LEIDO"]);
    r = await estado("sim-wa-prueba-1", { estado: "ENTREGADO" });
    assert.deepEqual([r.status, r.json.aplicado, r.json.mensaje.estadoEntrega], [200, false, "LEIDO"], "no retrocede");
    r = await estado("sim-wa-prueba-2", { estado: "FALLIDO", motivo: "Número sin WhatsApp" });
    assert.deepEqual([r.json.mensaje.estadoEntrega, r.json.mensaje.motivoFalla], ["FALLIDO", "Número sin WhatsApp (código 131026)"]);

    const chat = (await llamar(SEBASTIAN, "GET", `${API}/aspirantes/asp-001/chat`)).json;
    assert.deepEqual(chat.mensajes.filter((m) => m.whatsappMessageId?.startsWith("sim-wa-prueba-")).map((m) => m.estadoEntrega), ["LEIDO", "FALLIDO"]);

    assert.equal((await estado("sim-wa-prueba-1", { estado: "ENVIADO" })).status, 400);
    const entrante = chat.mensajes.find((m) => m.direccion === "ENTRANTE").whatsappMessageId;
    assert.equal((await estado(entrante, { estado: "LEIDO" })).status, 404, "un entrante no tiene estado que simular");
    assert.equal((await llamar(B, "POST", `${API}/mensajes/sim-wa-prueba-1/estado`, { estado: "LEIDO" })).status, 404, "de otra cartera");
    assert.equal(salientes.length, 2);
  });
});

test("[EQ-130] Aislamiento: un colaborador no puede actuar como aspirante de otra cartera", async () => {
  await conServidor(async ({ llamar }) => {
    for (const [metodo, ruta, cuerpo] of [
      ["GET", `${API}/aspirantes/asp-004/chat`], ["POST", `${API}/aspirantes/asp-004/mensajes`, { texto: "hola" }], ["GET", `${API}/aspirantes/no-existe/chat`],
    ]) {
      const r = await llamar(SEBASTIAN, metodo, ruta, cuerpo);
      assert.deepEqual([r.status, r.json.codigo], [404, "ASPIRANTE_NO_ENCONTRADO"], ruta);
    }
    assert.equal((await llamar(B, "POST", `${API}/aspirantes/asp-004/mensajes`, { texto: "hola" })).status, 201);
    assert.equal((await llamar(ADMIN, "GET", `${API}/aspirantes/asp-004/chat`)).status, 200);
  });
});

test("[EQ-130] Entradas inválidas y rutas", async () => {
  await conServidor(async ({ llamar }) => {
    const enviar = (cuerpo, opciones) => llamar(SEBASTIAN, "POST", `${API}/aspirantes/asp-001/mensajes`, cuerpo, opciones);
    assert.deepEqual([(await enviar({ texto: "   " })).json.codigo], ["TEXTO_REQUERIDO"]);
    assert.equal((await enviar({ texto: "x".repeat(4097) })).json.codigo, "TEXTO_DEMASIADO_LARGO");
    assert.equal((await enviar("{no es json", { crudo: true })).json.codigo, "JSON_INVALIDO");
    assert.equal((await enviar("x".repeat(20_000), { crudo: true })).status, 413);
    assert.equal((await llamar(SEBASTIAN, "DELETE", `${API}/aspirantes/asp-001/chat`)).status, 405);
    assert.equal((await llamar(SEBASTIAN, "GET", `${API}/otra-cosa`)).status, 404);
    assert.equal((await llamar(SEBASTIAN, "GET", `${API}/aspirantes/%E0%A4%A/chat`)).status, 400);
  });
});

test("[EQ-130] Con Cloud API real el simulador no envía nada (409) y lo explica", async () => {
  const proveedorReal = { enviarPlantilla: async () => ({}), enviarTexto: async () => ({}), obtenerEstadoEntrega: async () => null };
  await conServidor(async ({ llamar }) => {
    const estado = (await llamar(SEBASTIAN, "GET", `${API}/estado`)).json;
    assert.equal(estado.disponible, false);
    assert.match(estado.motivo, /Cloud API/);
    for (const [metodo, ruta, cuerpo] of [["GET", `${API}/aspirantes`], ["POST", `${API}/aspirantes/asp-001/mensajes`, { texto: "hola" }]]) {
      const r = await llamar(SEBASTIAN, metodo, ruta, cuerpo);
      assert.deepEqual([r.status, r.json.codigo], [409, "SIMULADOR_NO_DISPONIBLE"]);
    }
  }, { proveedorWhatsApp: proveedorReal });
});

test("[EQ-130] De punta a punta con el bot: responde en el teléfono del aspirante y su estado de entrega se puede simular", async () => {
  await conServidor(async ({ llamar }) => {
    const { mensaje: pregunta } = (await llamar(SEBASTIAN, "POST", `${API}/aspirantes/asp-001/mensajes`, { texto: "¿Tienen estacionamiento para bicicletas?" })).json;
    const chat = (await llamar(SEBASTIAN, "GET", `${API}/aspirantes/asp-001/chat`)).json;
    const bot = chat.mensajes.slice(chat.mensajes.findIndex((m) => m.id === pregunta.id) + 1).filter((m) => m.remitenteTipo === "BOT_IA");
    assert.ok(bot.length >= 1, "el bot respondió en el teléfono del aspirante");
    assert.ok(bot.every((m) => m.estadoSimulable && m.whatsappMessageId.startsWith("sim-wa-")));
    const leido = await llamar(SEBASTIAN, "POST", `${API}/mensajes/${bot.at(-1).whatsappMessageId}/estado`, { estado: "LEIDO" });
    assert.equal(leido.json.mensaje.estadoEntrega, "LEIDO");
  }, { botActivo: true });
});

test("[EQ-130] La pantalla se sirve con sesión y el enlace del CRM solo aparece si el simulador está disponible", async () => {
  await conServidor(async ({ llamar }) => {
    assert.equal((await llamar(null, "GET", "/app/simulador.html")).status, 401);
    const pagina = await llamar(SEBASTIAN, "GET", "/app/simulador.html");
    assert.equal(pagina.status, 200);
    assert.match(pagina.texto, /id="telefono-chat"/);
    assert.match(pagina.texto, /\/app\/js\/simulador\.js/);
    for (const recurso of ["/app/js/simulador.js", "/app/js/simulador-logica.js", "/app/css/simulador.css", "/app/js/enlace-simulador.js"]) {
      assert.equal((await llamar(SEBASTIAN, "GET", recurso)).status, 200, recurso);
    }
  });
  const index = await readFile(new URL("../frontend/index.html", import.meta.url), "utf8");
  assert.match(index, /id="nav-simulador"[^>]*hidden/);
  assert.match(index, /enlace-simulador\.js/);
  const codigo = await readFile(new URL("../frontend/js/simulador.js", import.meta.url), "utf8");
  assert.doesNotMatch(codigo, /innerHTML|insertAdjacentHTML|outerHTML/, "el texto del aspirante nunca se pinta como HTML");
});


test("[Entrega] el expediente abre el simulador del aspirante, el administrador no ve el envío de lotes y cerrar sesión tiene estilo propio", async () => {
  const index = await readFile(new URL("../frontend/index.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../frontend/js/app.js", import.meta.url), "utf8");
  const chat = await readFile(new URL("../frontend/chat.html", import.meta.url), "utf8");
  const chatJs = await readFile(new URL("../frontend/js/chat.js", import.meta.url), "utf8");
  const simulador = await readFile(new URL("../frontend/js/simulador.js", import.meta.url), "utf8");
  const estilos = await readFile(new URL("../frontend/css/estilos.css", import.meta.url), "utf8");

  assert.match(index, /id="acceso-simulador-chat"/);
  assert.match(index, /id="abrir-simulador-chat"[^>]+target="_blank"/);
  assert.doesNotMatch(index, /id="btn-abrir-disparo"/);
  assert.match(index, /id="abrir-envio-automatico"/);
  assert.match(index, /id="envio-modal"/);
  assert.doesNotMatch(app, /btn-abrir-disparo/);
  assert.match(chat, /id="abrir-simulador-chat"/);
  assert.match(chat, /id="abrir-simulador-sin-conversacion"/);
  assert.match(chatJs, /abrir-simulador-sin-conversacion/);
  assert.match(chatJs, /\/app\/simulador\.html\?aspirante=/);
  assert.match(simulador, /aspiranteIdDesdeUrl/);
  assert.match(estilos, /\.barra-superior \.usuario #cerrar-sesion/);
});
