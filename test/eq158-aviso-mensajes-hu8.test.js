/**
 * Pruebas unitarias, estructurales y de autorización HTTP para EQ-158 / [HU10-13]:
 * Aviso de mensajes generados con enlace seguro al catálogo de HU 8.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { crearServidor } from "../src/servidor.js";
import {
  ENLACE_CATALOGO_HU8_DEFECTO,
  formatearAvisoMensajesHu8,
  sanitizarEnlaceCatalogoHu8,
} from "../frontend/conocimiento/validaciones.js";

async function iniciarSesion(puerto, identificador, password) {
  const respuesta = await fetch(`http://127.0.0.1:${puerto}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identificador, password }),
  });
  assert.equal(respuesta.status, 200);
  const cookie = respuesta.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

async function conServidor(fn) {
  const servidor = crearServidor();
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const puerto = servidor.address().port;
  try {
    await fn({ puerto, baseUrl: `http://127.0.0.1:${puerto}` });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

test("[EQ-158] sanitizarEnlaceCatalogoHu8 solo acepta rutas relativas seguras bajo /app", () => {
  assert.equal(
    sanitizarEnlaceCatalogoHu8("/app?vista=mensajes&categoria=RESPUESTA"),
    "/app?vista=mensajes&categoria=RESPUESTA"
  );
  assert.equal(
    sanitizarEnlaceCatalogoHu8("/app/colaboradores/registro.html"),
    "/app/colaboradores/registro.html"
  );

  for (const peligroso of [
    "javascript:alert(1)",
    "https://evil.example/phish",
    "//evil.example/app",
    "/login/index.html",
    "/app\nHeader-Injection: 1",
    "",
    null,
  ]) {
    assert.equal(
      sanitizarEnlaceCatalogoHu8(peligroso),
      ENLACE_CATALOGO_HU8_DEFECTO,
      `Debió rechazar ${String(peligroso)}`
    );
  }
});

test("[EQ-158] formatearAvisoMensajesHu8 formatea creados, actualizados, desactivados, combinados y sin cambios", () => {
  const soloCreado = formatearAvisoMensajesHu8({
    creados: 1,
    actualizados: 0,
    desactivados: 0,
  });
  assert.equal(soloCreado.mostrar, true);
  assert.ok(soloCreado.texto.includes("1 creado"));
  assert.equal(soloCreado.enlace, ENLACE_CATALOGO_HU8_DEFECTO);

  const soloActualizados = formatearAvisoMensajesHu8({
    creados: 0,
    actualizados: 3,
    desactivados: 0,
  });
  assert.equal(soloActualizados.mostrar, true);
  assert.ok(soloActualizados.texto.includes("3 actualizados"));

  const desactivado = formatearAvisoMensajesHu8({
    creados: 0,
    actualizados: 0,
    desactivados: 1,
  });
  assert.equal(desactivado.mostrar, true);
  assert.ok(desactivado.texto.includes("1 desactivado"));

  const combinado = formatearAvisoMensajesHu8({
    creados: 1,
    actualizados: 2,
    desactivados: 1,
    enlaceCatalogo: "/app?vista=mensajes&categoria=RESPUESTA",
  });
  assert.equal(combinado.mostrar, true);
  assert.equal(combinado.totalCambios, 4);
  assert.ok(combinado.texto.includes("1 creado, 2 actualizados, 1 desactivado"));

  const sinCambios = formatearAvisoMensajesHu8({
    regenerados: 12,
    creados: 0,
    actualizados: 0,
    desactivados: 0,
  });
  assert.equal(sinCambios.mostrar, false);
  assert.ok(sinCambios.texto.includes("12 revisados"));

  assert.equal(formatearAvisoMensajesHu8(null).mostrar, false);
});

test("[EQ-158] Estructura: banner accesible, enlace a HU 8, botón regenerar y soporte ?categoria en app.js", () => {
  const raiz = process.cwd();
  const html = readFileSync(path.join(raiz, "frontend/conocimiento/index.html"), "utf8");
  const avisoJs = readFileSync(path.join(raiz, "frontend/conocimiento/aviso-hu8.js"), "utf8");
  const appJs = readFileSync(path.join(raiz, "frontend/js/app.js"), "utf8");

  for (const id of [
    "aviso-mensajes-hu8",
    "texto-aviso-hu8",
    "enlace-aviso-hu8",
    "cerrar-aviso-hu8",
    "btn-regenerar-hu8",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Falta #${id}`);
  }
  assert.ok(html.includes('href="/app?vista=mensajes&categoria=RESPUESTA"'));
  assert.equal(avisoJs.includes("innerHTML"), false);
  assert.ok(avisoJs.includes("/api/v1/conocimiento/mensajes-hu8/regenerar"));
  assert.ok(avisoJs.includes('credentials: "same-origin"'));
  assert.ok(avisoJs.includes('cache: "no-store"'));
  assert.ok(appJs.includes('paramsUrl.get("categoria")'));
});

test("[EQ-158] HTTP: aviso-hu8.js responde 401, 403 y 200 según rol", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const ruta = "/app/conocimiento/aviso-hu8.js";
    assert.equal((await fetch(`${baseUrl}${ruta}`)).status, 401);

    const cookieColab = await iniciarSesion(puerto, "00000252115", "Password123!");
    assert.equal((await fetch(`${baseUrl}${ruta}`, { headers: { Cookie: cookieColab } })).status, 403);

    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");
    assert.equal((await fetch(`${baseUrl}${ruta}`, { headers: { Cookie: cookieAdmin } })).status, 200);
  });
});
