/**
 * Pruebas unitarias, de autorización HTTP y estructurales para EQ-155 / [HU10-10]:
 * Frontend: Pestaña Preparatorias — lista, alta y edición con logo.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { crearServidor } from "../src/servidor.js";
import {
  TAMANO_MAXIMO_LOGO_BYTES,
  inicialesPreparatoria,
  normalizarCctCliente,
  validarArchivoLogoCliente,
  validarCctCliente,
  validarFormularioPreparatoria,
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
    await fn({ servidor, puerto, baseUrl: `http://127.0.0.1:${puerto}` });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

// =============================================================================
// 1. Pruebas unitarias puras (CCT, formulario y archivo de logo)
// =============================================================================

test("[EQ-155] Unitarias: normalizarCctCliente y validarCctCliente", () => {
  assert.equal(normalizarCctCliente("  26dct 0037i "), "26DCT0037I");
  assert.equal(normalizarCctCliente(null), "");

  const vacia = validarCctCliente("   ");
  assert.equal(vacia.valida, true);
  assert.equal(vacia.normalizada, null);

  const valida = validarCctCliente(" 26dct0037i ");
  assert.equal(valida.valida, true);
  assert.equal(valida.normalizada, "26DCT0037I");

  const invalida = validarCctCliente("12345");
  assert.equal(invalida.valida, false);
  assert.ok(invalida.mensaje.length > 0);
});

test("[EQ-155] Unitarias: validarArchivoLogoCliente acepta PNG/JPG/WebP <= 1 MB y rechaza otros", () => {
  assert.equal(
    validarArchivoLogoCliente({ type: "image/png", size: 2048, name: "logo.png" }).valido,
    true
  );
  assert.equal(
    validarArchivoLogoCliente({ type: "image/jpeg", size: TAMANO_MAXIMO_LOGO_BYTES, name: "logo.jpg" }).valido,
    true
  );
  assert.equal(
    validarArchivoLogoCliente({ type: "image/webp", size: 512, name: "logo.webp" }).valido,
    true
  );

  const mimeInvalido = validarArchivoLogoCliente({
    type: "image/gif",
    size: 1024,
    name: "animado.gif",
  });
  assert.equal(mimeInvalido.valido, false);
  assert.equal(mimeInvalido.codigo, "TIPO_NO_PERMITIDO");

  const vacio = validarArchivoLogoCliente({
    type: "image/png",
    size: 0,
    name: "vacio.png",
  });
  assert.equal(vacio.valido, false);
  assert.equal(vacio.codigo, "ARCHIVO_VACIO");

  const grande = validarArchivoLogoCliente({
    type: "image/png",
    size: TAMANO_MAXIMO_LOGO_BYTES + 1,
    name: "pesado.png",
  });
  assert.equal(grande.valido, false);
  assert.equal(grande.codigo, "LOGO_DEMASIADO_GRANDE");
});

test("[EQ-155] Unitarias: validarFormularioPreparatoria e inicialesPreparatoria", () => {
  const invalido = validarFormularioPreparatoria({
    alias: "  ",
    nombreCompleto: "",
    cct: "MAL",
  });
  assert.equal(invalido.valido, false);
  assert.ok(invalido.errores.alias);
  assert.ok(invalido.errores.nombreCompleto);
  assert.ok(invalido.errores.cct);

  const valido = validarFormularioPreparatoria({
    alias: "  CBTIS 37 ",
    nombreCompleto: " Centro de Bachillerato Tecnológico Industrial y de Servicios No. 37 ",
    cct: " 26dct0037i ",
    direccion: "  Blvd. Las Torres  ",
    informacionAdicional: "",
  });
  assert.equal(valido.valido, true);
  assert.deepEqual(valido.datos, {
    alias: "CBTIS 37",
    nombreCompleto: "Centro de Bachillerato Tecnológico Industrial y de Servicios No. 37",
    cct: "26DCT0037I",
    direccion: "Blvd. Las Torres",
    informacionAdicional: null,
  });

  assert.equal(inicialesPreparatoria("CBTIS 37"), "C3");
  assert.equal(inicialesPreparatoria("CONALEP"), "CO");
});

// =============================================================================
// 2. Autorización HTTP (401 / 403 / 200) sobre archivos estáticos
// =============================================================================

test("[EQ-155] Seguridad HTTP: /app/conocimiento/* responde 401 sin sesión, 403 colaborador y 200 admin", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const rutas = [
      "/app/conocimiento",
      "/app/conocimiento/index.html",
      "/app/conocimiento/preparatorias.js",
      "/app/conocimiento/conocimiento.css",
      "/app/conocimiento/validaciones.js",
    ];

    for (const ruta of rutas) {
      const respSinSesion = await fetch(`${baseUrl}${ruta}`);
      assert.equal(respSinSesion.status, 401, `Esperado 401 sin sesión en ${ruta}`);
    }

    const cookieColab = await iniciarSesion(puerto, "00000252115", "Password123!");
    for (const ruta of rutas) {
      const respColab = await fetch(`${baseUrl}${ruta}`, {
        headers: { Cookie: cookieColab },
      });
      assert.equal(respColab.status, 403, `Esperado 403 colaborador en ${ruta}`);
    }

    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");
    for (const ruta of rutas) {
      const respAdmin = await fetch(`${baseUrl}${ruta}`, {
        headers: { Cookie: cookieAdmin },
      });
      assert.equal(respAdmin.status, 200, `Esperado 200 admin en ${ruta}`);
    }

    // Archivo fuera de la lista blanca -> 404 incluso para admin
    const respNoLista = await fetch(`${baseUrl}/app/conocimiento/no-existe.js`, {
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(respNoLista.status, 404);
  });
});

// =============================================================================
// 3. Verificación estructural, seguridad XSS y enlaces por rol
// =============================================================================

test("[EQ-155] Estructura y seguridad: cero innerHTML dinámico, same-origin y enlaces solo admin", () => {
  const raiz = process.cwd();
  const jsPrepa = readFileSync(path.join(raiz, "frontend/conocimiento/preparatorias.js"), "utf8");
  const htmlConocimiento = readFileSync(path.join(raiz, "frontend/conocimiento/index.html"), "utf8");
  const htmlListado = readFileSync(path.join(raiz, "frontend/colaboradores/listado.html"), "utf8");
  const htmlIndex = readFileSync(path.join(raiz, "frontend/index.html"), "utf8");
  const jsApp = readFileSync(path.join(raiz, "frontend/js/app.js"), "utf8");
  const htmlRegistro = readFileSync(path.join(raiz, "frontend/colaboradores/registro.html"), "utf8");

  assert.equal(jsPrepa.includes("innerHTML"), false);
  assert.equal(jsPrepa.includes('credentials: "same-origin"'), true);
  assert.equal(jsPrepa.includes('cache: "no-store"'), true);
  assert.equal(jsPrepa.includes("/api/v1/auth/session"), true);
  assert.equal(jsPrepa.includes("/api/v1/conocimiento/preparatorias"), true);

  assert.equal(htmlConocimiento.includes('id="panel-preparatorias"'), true);
  assert.equal(htmlConocimiento.includes('id="panel-faq"'), true);
  assert.equal(htmlConocimiento.includes('id="campo-numero-aspirantes"'), true);

  // El colaborador nunca debe ver el enlace al Centro de Conocimiento
  assert.equal(htmlListado.includes("/app/conocimiento"), false);
  assert.equal(htmlIndex.includes('id="nav-conocimiento" hidden'), true);
  assert.equal(jsApp.includes("navConocimiento.hidden = !esAdministrador"), true);
  assert.equal(htmlRegistro.includes("/app/conocimiento/index.html"), true);
});
