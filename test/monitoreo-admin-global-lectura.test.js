import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";
import { crearServidor } from "../src/servidor.js";

const semilla = JSON.parse(readFileSync(new URL("../datos-semilla/aspirantes.json", import.meta.url), "utf8"));
const aspirantesSemilla = semilla.aspirantes;
const totalAceptados = aspirantesSemilla.filter((a) => a.estadoSolicitud === "ACEPTADA").length;
const totalNoAceptados = aspirantesSemilla.length - totalAceptados;

async function conServidor(ejecutar) {
  const servidor = crearServidor({ port: 0 });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    await ejecutar(base);
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

async function iniciarSesion(base, identificador, password) {
  const respuesta = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identificador, password }),
  });
  assert.equal(respuesta.status, 200);
  const cookie = respuesta.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie, "el login debe entregar cookie de sesión");
  return cookie;
}

async function consultar(base, ruta, cookie) {
  return fetch(`${base}${ruta}`, { headers: { Cookie: cookie } });
}

test("[EQ-ESTABILIZACION] administradora consulta las carteras completas, incluso sin asignar", async () => {
  await conServidor(async (base) => {
    const cookie = await iniciarSesion(base, "00000100001", "AdminPassword2026!");
    const respuesta = await consultar(base, "/api/monitoreo/aspirantes?limit=100&offset=0", cookie);

    assert.equal(respuesta.status, 200);
    const primeraPagina = await respuesta.json();
    assert.equal(primeraPagina.total, aspirantesSemilla.length);
    assert.equal(primeraPagina.aspirantes.length, 100);

    const segundaRespuesta = await consultar(base, "/api/monitoreo/aspirantes?limit=100&offset=100", cookie);
    assert.equal(segundaRespuesta.status, 200);
    const segundaPagina = await segundaRespuesta.json();
    const todos = [...primeraPagina.aspirantes, ...segundaPagina.aspirantes];
    assert.equal(segundaPagina.total, aspirantesSemilla.length);
    assert.equal(todos.length, aspirantesSemilla.length);

    const colaboradores = new Set(todos.map((a) => a.colaboradorId).filter(Boolean));
    assert.ok(colaboradores.size >= 5, "la vista global debe reunir las cinco carteras");
    assert.ok(todos.some((a) => !a.colaboradorId), "la vista global también incluye aspirantes sin asignar");
  });
});

test("[EQ-ESTABILIZACION] toggle activado devuelve exclusivamente aceptados y los presenta en verde", async () => {
  await conServidor(async (base) => {
    const cookie = await iniciarSesion(base, "00000100001", "AdminPassword2026!");
    const respuesta = await consultar(
      base,
      "/api/monitoreo/aspirantes?limit=200&mostrar_aceptados=true&estado_solicitud=ACEPTADA",
      cookie,
    );

    assert.equal(respuesta.status, 200);
    const cuerpo = await respuesta.json();
    assert.equal(cuerpo.total, totalAceptados);
    assert.ok(cuerpo.aspirantes.length > 0);
    assert.ok(cuerpo.aspirantes.every((a) => a.estadoSolicitud === "ACEPTADA"));
    assert.ok(cuerpo.aspirantes.every((a) => a.semaforo === "VERDE"));
  });
});

test("[EQ-ESTABILIZACION] toggle apagado excluye aceptados de la vista normal", async () => {
  await conServidor(async (base) => {
    const cookie = await iniciarSesion(base, "00000100001", "AdminPassword2026!");
    const respuesta = await consultar(
      base,
      "/api/monitoreo/aspirantes?limit=200&mostrar_aceptados=false",
      cookie,
    );

    assert.equal(respuesta.status, 200);
    const cuerpo = await respuesta.json();
    assert.equal(cuerpo.total, totalNoAceptados);
    assert.ok(cuerpo.aspirantes.every((a) => a.estadoSolicitud !== "ACEPTADA"));
  });
});

test("[EQ-ESTABILIZACION] administradora puede abrir detalle, historial y conversación de otra cartera", async () => {
  await conServidor(async (base) => {
    const cookie = await iniciarSesion(base, "00000100001", "AdminPassword2026!");

    const detalle = await consultar(base, "/api/monitoreo/aspirantes/asp-003", cookie);
    assert.equal(detalle.status, 200);
    assert.equal((await detalle.json()).aspirante.nombreCompleto, "Jorge Luis Valenzuela Ruiz");

    const historial = await consultar(base, "/api/monitoreo/aspirantes/asp-003/actividades", cookie);
    assert.equal(historial.status, 200);

    const conversacion = await consultar(base, "/api/monitoreo/aspirantes/asp-003/conversacion", cookie);
    assert.equal(conversacion.status, 200);

    const intentoEnvio = await fetch(`${base}/api/monitoreo/aspirantes/asp-003/conversacion`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ contenido: "Este mensaje no debe enviarse desde la cuenta administradora." }),
    });
    assert.equal(intentoEnvio.status, 403, "el acceso global del administrador es estrictamente de solo lectura");
  });
});

test("[EQ-ESTABILIZACION] colaborador no puede ampliar su alcance con parámetros manipulados", async () => {
  await conServidor(async (base) => {
    const cookie = await iniciarSesion(base, "00000252115", "Password123!");
    const respuesta = await consultar(
      base,
      "/api/monitoreo/aspirantes?limit=200&alcance_global=true",
      cookie,
    );

    assert.equal(respuesta.status, 200);
    const cuerpo = await respuesta.json();
    assert.ok(cuerpo.total < aspirantesSemilla.length);
    assert.ok(cuerpo.aspirantes.every((a) => a.colaboradorId === "colab-001"));
  });
});

test("[EQ-ESTABILIZACION] botón de envíos automáticos solo existe en la tarjeta lateral EQ-78", () => {
  const html = readFileSync(new URL("../frontend/index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("../frontend/js/app.js", import.meta.url), "utf8");
  const api = readFileSync(new URL("../frontend/js/api.js", import.meta.url), "utf8");
  assert.doesNotMatch(html, /btn-abrir-disparo|Enviar mensajes automáticos<\/button>/);
  assert.match(html, /id="abrir-envio-automatico"/);
  assert.match(html, /id="envio-modal"/);
  assert.doesNotMatch(app, /btn-abrir-disparo|disparo-overlay|disparo-cerrar/);
  assert.match(api, /estado_solicitud: incluirAceptados \? "ACEPTADA" : undefined/);
});
