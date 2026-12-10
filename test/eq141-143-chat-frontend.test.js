/**
 * HU4-15/16/17 (EQ-141, EQ-142, EQ-143) · Pantalla del chat del colaborador.
 * Lógica de la pantalla (sin DOM) y, contra el servidor real, el recorrido que hace la pantalla:
 * lista paginada → abrir → historial por cursor → caja → tomar/enviar/devolver, y el enlace desde el expediente.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  FILTROS, agruparPorDia, aplicarEstadoEntrega, estadoCaja, fusionarMensajes, horaLista, mensajeErrorEnvio,
  presentarConversacion, presentarMensaje, urlChat, urlExpediente, validarMensaje,
} from "../frontend/js/chat-logica.js";
import { crearServidor } from "../src/servidor.js";

const HOY = "2026-12-10T18:00:00.000Z"; // jueves 11:00 en Sonora

test("[EQ-141] Lista: vista previa con origen, hora corta, no leídos y estado", () => {
  const c = {
    id: "c1", estado: "PENDIENTE_ASESOR", noLeidos: 3, fechaUltimaActividad: "2026-12-10T16:02:00.000Z",
    aspirante: { id: "asp-1", nombre: "Leonardo Flores Leyva", carrera: "Ingeniería en Software", semaforo: "ROJO" },
    ultimoMensaje: { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola", fecha: "2026-12-10T16:02:00.000Z" },
  };
  const v = presentarConversacion(c, HOY);
  assert.deepEqual([v.iniciales, v.vistaPrevia, v.hora, v.noLeidos, v.estado.texto, v.semaforo], ["LF", "Asistente IA: Hola", "09:02", "3", "Pide un asesor", "rojo"]);
  assert.equal(presentarConversacion({ ...c, noLeidos: 250 }, HOY).noLeidos, "99+");
  assert.equal(presentarConversacion({ ...c, noLeidos: 0, ultimoMensaje: { ...c.ultimoMensaje, direccion: "ENTRANTE", contenido: "¿Y?" } }, HOY).vistaPrevia, "¿Y?");
  assert.equal(horaLista("2026-12-09T18:00:00.000Z", HOY), "Ayer");
  assert.equal(horaLista("2026-12-07T18:00:00.000Z", HOY), "Lunes");
  assert.equal(horaLista("2026-11-12T18:00:00.000Z", HOY), "12/11");
  assert.deepEqual(FILTROS.map((f) => f.id), ["todas", "no-leidas", "pendientes", "humana"]);
});

test("[EQ-141] Mensajes: origen y lado de cada remitente, palomitas y falla", () => {
  const base = { fecha: "2026-12-10T16:02:00.000Z" };
  assert.deepEqual(Object.values(presentarMensaje({ ...base, direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE" })).slice(0, 3), ["aspirante", "Aspirante", null]);
  const bot = presentarMensaje({ ...base, direccion: "SALIENTE", remitenteTipo: "BOT_IA", estadoEntrega: "LEIDO" });
  assert.deepEqual([bot.lado, bot.origen, bot.icono, bot.entrega.icono, bot.leido, bot.hora], ["sira", "Asistente IA", "bot", "✓✓", true, "09:02"]);
  assert.equal(presentarMensaje({ ...base, direccion: "SALIENTE", remitenteTipo: "COLABORADOR", estadoEntrega: "ENVIADO" }).origen, "Asesor");
  assert.equal(presentarMensaje({ ...base, direccion: "SALIENTE", remitenteTipo: "SISTEMA", estadoEntrega: "ENTREGADO" }).origen, "Mensaje automático");
  assert.equal(presentarMensaje({ ...base, direccion: "SALIENTE", remitenteTipo: "COLABORADOR", estadoEntrega: "FALLIDO" }).fallido, true);
});

test("[EQ-141] Carga incremental y tiempo real: sin duplicados, en orden, y los estados de entrega no retroceden", () => {
  const m = (id, minuto, extra = {}) => ({ id, fecha: `2026-12-10T16:${String(minuto).padStart(2, "0")}:00.000Z`, estadoEntrega: "ENVIADO", ...extra });
  const pagina2 = [m("c", 3), m("d", 4)];
  const pagina1 = [m("a", 1), m("b", 2), m("c", 3)];
  const todos = fusionarMensajes(fusionarMensajes(pagina2, pagina1), [m("d", 4, { estadoEntrega: "ENTREGADO" }), m("e", 5)]);
  assert.deepEqual(todos.map((x) => x.id), ["a", "b", "c", "d", "e"]);
  assert.equal(todos.find((x) => x.id === "d").estadoEntrega, "ENTREGADO");
  let lista = aplicarEstadoEntrega(todos, { mensajeId: "a", estadoNuevo: "LEIDO" });
  lista = aplicarEstadoEntrega(lista, { mensajeId: "a", estadoNuevo: "ENTREGADO" });
  assert.equal(lista[0].estadoEntrega, "LEIDO", "no retrocede");
  lista = aplicarEstadoEntrega(lista, { mensajeId: "b", estadoNuevo: "FALLIDO", motivoFalla: "Sin WhatsApp" });
  lista = aplicarEstadoEntrega(lista, { mensajeId: "b", estadoNuevo: "LEIDO" });
  assert.deepEqual([lista[1].estadoEntrega, lista[1].motivoFalla], ["FALLIDO", "Sin WhatsApp"], "FALLIDO es final");
  assert.deepEqual(agruparPorDia([m("x", 1), { id: "y", fecha: "2026-12-09T16:00:00.000Z" }].reverse(), HOY).map((g) => g.etiqueta), ["Ayer", "Hoy"]);
});

test("[EQ-142] Caja: bloqueada con su motivo, habilitada, IA activa/pausada y la acción que corresponde", () => {
  const bloqueada = estadoCaja({ estado: "ACTIVA" }, { estadoConversacion: "ACTIVA", caja: { habilitada: false, mensaje: "Se habilitará cuando…" } });
  assert.deepEqual([bloqueada.editable, bloqueada.aviso, bloqueada.accion, bloqueada.banda.tono], [false, "Se habilitará cuando…", "tomar", "activa"]);
  assert.match(bloqueada.banda.texto, /Respuestas automáticas activas/);
  const pendiente = estadoCaja(null, { estadoConversacion: "PENDIENTE_ASESOR", caja: { habilitada: true } });
  assert.deepEqual([pendiente.editable, pendiente.aviso, pendiente.accion, pendiente.banda.tono], [true, null, "tomar", "pendiente"]);
  const humana = estadoCaja(null, { estadoConversacion: "EN_ATENCION_HUMANA", caja: { habilitada: true } });
  assert.deepEqual([humana.accion, humana.banda.tono], ["devolver", "humana"]);
  assert.match(humana.banda.texto, /IA pausada/);
  const cerrada = estadoCaja(null, { estadoConversacion: "CERRADA", caja: { habilitada: true } });
  assert.deepEqual([cerrada.editable, cerrada.accion], [false, null]);
  assert.equal(estadoCaja({ estado: "ACTIVA" }, null).editable, false, "mientras carga no se escribe");
  assert.equal(validarMensaje("  "), "Escribe un mensaje.");
  assert.match(validarMensaje("x".repeat(4097)), /4096/);
  assert.match(mensajeErrorEnvio({ codigo: "VENTANA_CERRADA" }), /24 h/);
  assert.equal(mensajeErrorEnvio({ codigo: "OTRO", message: "Algo" }), "Algo");
});

test("[EQ-143] Enlaces entre el expediente y el chat", async () => {
  assert.equal(urlChat("asp 1"), "/app/chat.html?aspirante=asp%201");
  assert.equal(urlChat(), "/app/chat.html");
  assert.equal(urlExpediente("asp-1"), "/app?aspirante=asp-1");
  const app = await readFile(new URL("../frontend/js/app.js", import.meta.url), "utf8");
  assert.match(app, /import \{ urlChat \} from "\.\/chat-logica\.js"/);
  assert.match(app, /esColaboradorChat && estado\.aspiranteId\) window\.location\.assign\(urlChat\(estado\.aspiranteId\)\)/);
  assert.match(app, /rol === "colaborador"\) \{ window\.location\.assign\(urlChat\(aspiranteId\)\)/);
  const icono = await readFile(new URL("../frontend/js/chat-icono.js", import.meta.url), "utf8");
  assert.match(icono, /RUTA_CHAT = "\/app\/chat\.html"/);
  const pantalla = await readFile(new URL("../frontend/js/chat.js", import.meta.url), "utf8");
  assert.doesNotMatch(pantalla, /innerHTML|insertAdjacentHTML|new EventSource/, "texto seguro y una sola conexión SSE (la de EQ-140)");
});

test("[EQ-141/142] Recorrido de la pantalla contra el servidor real", async () => {
  // Con el bot activo: su primera respuesta confirmada es la que habilita la caja (EQ-134).
  const servidor = crearServidor({ botActivo: true });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const cookie = (await fetch(`${base}/api/v1/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: "00000252115", password: "Password123!" }),
  })).headers.get("set-cookie").split(";")[0];
  const pedir = async (metodo, ruta, cuerpo) => {
    const r = await fetch(base + ruta, { method: metodo, headers: { Cookie: cookie, "Content-Type": "application/json" }, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    return { status: r.status, json: await r.json().catch(() => null), texto: r.headers.get("content-type")?.includes("html") ? "html" : "" };
  };
  try {
    assert.equal((await pedir("GET", "/app/chat.html")).status, 200);
    for (const r of ["/app/js/chat.js", "/app/js/chat-logica.js", "/app/css/chat.css"]) assert.equal((await pedir("GET", r)).status, 200, r);

    // El aspirante escribe (simulador, EQ-130): abre la ventana de 24 h, el bot responde y la conversación sube al inicio.
    assert.equal((await pedir("POST", "/api/v1/simulador-whatsapp/aspirantes/asp-001/mensajes", { texto: "Hola, ¿qué documentos necesito?" })).status, 201);
    const p1 = (await pedir("GET", "/api/v1/chat/conversaciones?limit=20&offset=0")).json;
    const p2 = (await pedir("GET", `/api/v1/chat/conversaciones?limit=20&offset=20`)).json;
    assert.equal(p1.conversaciones[0].aspirante.id, "asp-001");
    assert.equal(new Set([...p1.conversaciones, ...p2.conversaciones].map((c) => c.id)).size, p1.total, "las páginas no se repiten");
    const conv = p1.conversaciones[0];

    const h1 = (await pedir("GET", `/api/v1/chat/conversaciones/${conv.id}/mensajes?limit=2`)).json;
    const h0 = (await pedir("GET", `/api/v1/chat/conversaciones/${conv.id}/mensajes?limit=30&antes=${h1.cursorAntes}`)).json;
    assert.equal(fusionarMensajes(h1.mensajes, h0.mensajes).length, h1.mensajes.length + h0.mensajes.length);

    // El bot responde en segundo plano: se espera a que su primera respuesta habilite la caja.
    let caja;
    for (let i = 0; i < 40; i += 1) {
      caja = (await pedir("GET", `/api/v1/chat/conversaciones/${conv.id}/caja`)).json;
      if (caja.caja.habilitada) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.deepEqual([estadoCaja(conv, caja).editable, estadoCaja(conv, caja).accion], [true, "tomar"]);
    const tomada = await pedir("POST", `/api/v1/chat/conversaciones/${conv.id}/tomar`);
    assert.equal(tomada.json?.conversacion?.estado, "EN_ATENCION_HUMANA", JSON.stringify(tomada));
    caja = (await pedir("GET", `/api/v1/chat/conversaciones/${conv.id}/caja`)).json;
    assert.deepEqual([estadoCaja(conv, caja).editable, estadoCaja(conv, caja).accion], [true, "devolver"]);
    const enviado = await pedir("POST", `/api/v1/chat/conversaciones/${conv.id}/mensajes`, { contenido: "Hola, soy tu asesor", claveIdempotencia: "prueba-141" });
    const repetido = await pedir("POST", `/api/v1/chat/conversaciones/${conv.id}/mensajes`, { contenido: "Hola, soy tu asesor", claveIdempotencia: "prueba-141" });
    assert.deepEqual([enviado.status, repetido.status, repetido.json.duplicado], [201, 200, true], "reintentar con la misma clave no duplica");
    assert.equal((await pedir("POST", `/api/v1/chat/conversaciones/${conv.id}/devolver-ia`)).json.conversacion.estado, "ACTIVA");
    assert.equal((await pedir("POST", `/api/v1/chat/conversaciones/${conv.id}/leida`)).json.conversacion.noLeidos, 0);
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
});
