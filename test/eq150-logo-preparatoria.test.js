/**
 * Pruebas HTTP y unitarias para EQ-150 / [HU10-5]:
 * Logo opcional de preparatorias (subida binaria y JSON base64, magic bytes, <= 1 MB, entrega GET y DELETE).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { crearServidor } from "../src/servidor.js";
import {
  RepositorioConocimientoPostgres,
  TAMANO_MAXIMO_LOGO_BYTES,
  detectarTipoImagenPorMagicBytes,
  validarImagenLogo,
} from "../src/modulos/conocimiento/index.js";

const PNG_VALIDO = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

const JPEG_VALIDO = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
  0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48,
  0x00, 0x48, 0x00, 0x00, 0xff, 0xd9,
]);

const WEBP_VALIDO = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x14, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
  Buffer.from([0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]),
]);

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
  const directorioLogos = mkdtempSync(path.join(os.tmpdir(), "sira-eq150-"));
  const servidor = crearServidor({ directorioLogos });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const puerto = servidor.address().port;
  try {
    await fn({
      servidor,
      puerto,
      baseUrl: `http://127.0.0.1:${puerto}`,
      directorioLogos,
    });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
    rmSync(directorioLogos, { recursive: true, force: true });
  }
}

// =============================================================================
// 1. Validaciones puras de magic bytes y tamaño
// =============================================================================

test("[EQ-150] Unitarias: detectarTipoImagenPorMagicBytes y validarImagenLogo", () => {
  assert.equal(detectarTipoImagenPorMagicBytes(PNG_VALIDO), "image/png");
  assert.equal(detectarTipoImagenPorMagicBytes(JPEG_VALIDO), "image/jpeg");
  assert.equal(detectarTipoImagenPorMagicBytes(WEBP_VALIDO), "image/webp");
  assert.equal(detectarTipoImagenPorMagicBytes(Buffer.from("<svg></svg>")), null);

  const ok = validarImagenLogo({ buffer: PNG_VALIDO, tipoMime: "image/png" });
  assert.equal(ok.tipoMime, "image/png");
  assert.equal(ok.extension, "png");

  assert.throws(
    () => validarImagenLogo({ buffer: Buffer.from("GIF89a"), tipoMime: "image/gif" }),
    (err) => err.status === 400 && err.codigo === "TIPO_ARCHIVO_NO_PERMITIDO"
  );

  assert.throws(
    () => validarImagenLogo({ buffer: JPEG_VALIDO, tipoMime: "image/png" }),
    (err) => err.status === 400 && err.codigo === "TIPO_ARCHIVO_NO_COINCIDE"
  );

  const excedido = Buffer.concat([
    PNG_VALIDO,
    Buffer.alloc(TAMANO_MAXIMO_LOGO_BYTES - PNG_VALIDO.length + 1),
  ]);
  assert.throws(
    () => validarImagenLogo({ buffer: excedido, tipoMime: "image/png" }),
    (err) => err.status === 413 && err.codigo === "LOGO_DEMASIADO_GRANDE"
  );
});

// =============================================================================
// 2. Autorización exclusiva de administrador (401 / 403)
// =============================================================================

test("[EQ-150] Seguridad: rechaza 401 sin sesión y 403 colaborador en GET, PUT y DELETE de logo", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const rutas = [
      { method: "GET", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/logo" },
      {
        method: "PUT",
        path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/logo",
        headers: { "Content-Type": "image/png" },
        body: PNG_VALIDO,
      },
      { method: "DELETE", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/logo" },
    ];

    for (const r of rutas) {
      const resp = await fetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: r.headers || {},
        body: r.body,
      });
      assert.equal(resp.status, 401, `Esperado 401 en ${r.method} ${r.path}`);
    }

    const cookieColab = await iniciarSesion(puerto, "00000252115", "Password123!");
    for (const r of rutas) {
      const resp = await fetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: {
          Cookie: cookieColab,
          ...(r.headers || {}),
        },
        body: r.body,
      });
      assert.equal(resp.status, 403, `Esperado 403 para colaborador en ${r.method} ${r.path}`);
    }
  });
});

// =============================================================================
// 3. Flujo completo: subida binaria PNG, reemplazo base64 JPEG, WebP, GET y DELETE
// =============================================================================

test("[EQ-150] Flujo completo: PNG binario -> GET -> reemplazo JPEG base64 -> WebP -> DELETE limpia disco y ficha", async () => {
  await conServidor(async ({ puerto, baseUrl, directorioLogos }) => {
    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");
    const urlLogo = `${baseUrl}/api/v1/conocimiento/preparatorias/prep-cbtis-37/logo`;
    const urlDetalle = `${baseUrl}/api/v1/conocimiento/preparatorias/prep-cbtis-37`;

    // 1. Antes de subir, GET debe responder 404
    const getInicial = await fetch(urlLogo, { headers: { Cookie: cookieAdmin } });
    assert.equal(getInicial.status, 404);

    // 2. Subida binaria PNG válida
    const putPng = await fetch(urlLogo, {
      method: "PUT",
      headers: {
        Cookie: cookieAdmin,
        "Content-Type": "image/png",
      },
      body: PNG_VALIDO,
    });
    const bodyPng = await putPng.json();
    assert.equal(putPng.status, 200);
    assert.equal(bodyPng.preparatoria.logo.mime, "image/png");
    const rutaPng = bodyPng.preparatoria.logo.ruta;
    assert.ok(rutaPng.endsWith(".png"));
    assert.ok(existsSync(path.join(directorioLogos, rutaPng)));

    // 3. GET entrega binario PNG exacto con nosniff y ficha refleja el logo
    const getPng = await fetch(urlLogo, { headers: { Cookie: cookieAdmin } });
    assert.equal(getPng.status, 200);
    assert.equal(getPng.headers.get("content-type"), "image/png");
    assert.equal(getPng.headers.get("x-content-type-options"), "nosniff");
    const bytesPng = Buffer.from(await getPng.arrayBuffer());
    assert.deepEqual(bytesPng, PNG_VALIDO);

    const detallePng = await (await fetch(urlDetalle, { headers: { Cookie: cookieAdmin } })).json();
    assert.equal(detallePng.preparatoria.logo.mime, "image/png");
    assert.equal(detallePng.preparatoria.logo.ruta, rutaPng);

    // 4. Reemplazo mediante JSON base64 JPEG (sanitiza path traversal en nombreArchivo y borra PNG previo)
    const putJpeg = await fetch(urlLogo, {
      method: "PUT",
      headers: {
        Cookie: cookieAdmin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nombreArchivo: "../../Logo Oficial CBTIS 37!.JPG",
        tipoMime: "image/jpeg",
        contenidoBase64: JPEG_VALIDO.toString("base64"),
      }),
    });
    const bodyJpeg = await putJpeg.json();
    assert.equal(putJpeg.status, 200);
    assert.equal(bodyJpeg.preparatoria.logo.mime, "image/jpeg");
    const rutaJpeg = bodyJpeg.preparatoria.logo.ruta;
    assert.ok(rutaJpeg.endsWith(".jpg"));
    assert.ok(!rutaJpeg.includes(".."));
    assert.ok(!existsSync(path.join(directorioLogos, rutaPng)));
    assert.ok(existsSync(path.join(directorioLogos, rutaJpeg)));
    assert.equal(readdirSync(directorioLogos).length, 1);

    const getJpeg = await fetch(urlLogo, { headers: { Cookie: cookieAdmin } });
    assert.equal(getJpeg.status, 200);
    assert.equal(getJpeg.headers.get("content-type"), "image/jpeg");
    assert.deepEqual(Buffer.from(await getJpeg.arrayBuffer()), JPEG_VALIDO);

    // 5. Reemplazo con WebP binario
    const putWebp = await fetch(urlLogo, {
      method: "PUT",
      headers: {
        Cookie: cookieAdmin,
        "Content-Type": "image/webp",
      },
      body: WEBP_VALIDO,
    });
    const bodyWebp = await putWebp.json();
    assert.equal(putWebp.status, 200);
    assert.equal(bodyWebp.preparatoria.logo.mime, "image/webp");
    const rutaWebp = bodyWebp.preparatoria.logo.ruta;
    assert.ok(rutaWebp.endsWith(".webp"));
    assert.ok(!existsSync(path.join(directorioLogos, rutaJpeg)));
    assert.equal(readdirSync(directorioLogos).length, 1);

    // 6. DELETE limpia disco y repositorio
    const delResp = await fetch(urlLogo, {
      method: "DELETE",
      headers: { Cookie: cookieAdmin },
    });
    const delBody = await delResp.json();
    assert.equal(delResp.status, 200);
    assert.equal(delBody.eliminado, true);
    assert.equal(delBody.preparatoria.logo, null);
    assert.equal(readdirSync(directorioLogos).length, 0);

    const getTrasDelete = await fetch(urlLogo, { headers: { Cookie: cookieAdmin } });
    assert.equal(getTrasDelete.status, 404);

    const detalleTrasDelete = await (
      await fetch(urlDetalle, { headers: { Cookie: cookieAdmin } })
    ).json();
    assert.equal(detalleTrasDelete.preparatoria.logo, null);
  });
});

// =============================================================================
// 4. Rechazos por MIME/magic bytes inválidos, tamaño > 1 MB y 404
// =============================================================================

test("[EQ-150] Validaciones HTTP: rechaza MIME inválido, magic bytes falsificados, >1 MB (binario y base64) y 404", async () => {
  await conServidor(async ({ puerto, baseUrl, directorioLogos }) => {
    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");
    const urlLogo = `${baseUrl}/api/v1/conocimiento/preparatorias/prep-cbtis-37/logo`;

    // MIME no permitido
    const respGif = await fetch(urlLogo, {
      method: "PUT",
      headers: {
        Cookie: cookieAdmin,
        "Content-Type": "image/gif",
      },
      body: Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;"),
    });
    assert.equal(respGif.status, 400);

    // Magic bytes falsificados (Content-Type image/png pero contenido HTML)
    const respSpoofHtml = await fetch(urlLogo, {
      method: "PUT",
      headers: {
        Cookie: cookieAdmin,
        "Content-Type": "image/png",
      },
      body: Buffer.from("<html><script>alert(1)</script></html>"),
    });
    assert.equal(respSpoofHtml.status, 400);

    // MIME no coincide con magic bytes en base64 (declara PNG, envía JPEG)
    const respMismatch = await fetch(urlLogo, {
      method: "PUT",
      headers: {
        Cookie: cookieAdmin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nombreArchivo: "falso.png",
        tipoMime: "image/png",
        contenidoBase64: JPEG_VALIDO.toString("base64"),
      }),
    });
    assert.equal(respMismatch.status, 400);

    // Tamaño > 1 MB en binario -> 413
    const excedidoBinario = Buffer.concat([
      PNG_VALIDO,
      Buffer.alloc(TAMANO_MAXIMO_LOGO_BYTES - PNG_VALIDO.length + 1),
    ]);
    const respGrandeBin = await fetch(urlLogo, {
      method: "PUT",
      headers: {
        Cookie: cookieAdmin,
        "Content-Type": "image/png",
      },
      body: excedidoBinario,
    });
    assert.equal(respGrandeBin.status, 413);

    // Tamaño > 1 MB en JSON base64 -> 413
    const respGrandeJson = await fetch(urlLogo, {
      method: "PUT",
      headers: {
        Cookie: cookieAdmin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        nombreArchivo: "pesado.png",
        tipoMime: "image/png",
        contenidoBase64: excedidoBinario.toString("base64"),
      }),
    });
    assert.equal(respGrandeJson.status, 413);

    // Ningún archivo debe haberse quedado en disco tras rechazos
    assert.equal(existsSync(directorioLogos), true);
    assert.equal(readdirSync(directorioLogos).length, 0);

    // Preparatoria inexistente -> 404 en PUT, GET y DELETE
    const urlInexistente = `${baseUrl}/api/v1/conocimiento/preparatorias/prep-no-existe/logo`;
    const put404 = await fetch(urlInexistente, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "image/png" },
      body: PNG_VALIDO,
    });
    assert.equal(put404.status, 404);

    const get404 = await fetch(urlInexistente, { headers: { Cookie: cookieAdmin } });
    assert.equal(get404.status, 404);

    const del404 = await fetch(urlInexistente, {
      method: "DELETE",
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(del404.status, 404);
  });
});

// =============================================================================
// 5. Persistencia de logoRuta y logoMime en RepositorioConocimientoPostgres
// =============================================================================

test("[EQ-150] Postgres: persiste logo_ruta y logo_mime en UPDATE y limpia ambos a null", async () => {
  const consultas = [];
  let filaActual = {
    id: "prep-pg-1",
    alias: "CBTIS 37",
    nombreCompleto: "CBTIS No. 37",
    cct: "26DCT0037I",
    direccion: null,
    logoRuta: null,
    logoMime: null,
    informacionAdicional: null,
    activo: true,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
  };

  const dbSimulado = {
    async query(sql, params = []) {
      consultas.push({ sql, params });
      if (sql.includes("FROM conocimiento.preparatoria") && sql.includes("WHERE id = $1")) {
        return { rows: [filaActual] };
      }
      if (sql.includes("UPDATE conocimiento.preparatoria")) {
        filaActual = {
          ...filaActual,
          alias: params[1],
          nombreCompleto: params[2],
          cct: params[3],
          direccion: params[4],
          logoRuta: params[5],
          logoMime: params[6],
          informacionAdicional: params[7],
          activo: params[8],
          updatedAt: new Date("2026-12-02T00:00:00Z"),
        };
        return { rows: [filaActual] };
      }
      return { rows: [] };
    },
  };

  const repo = new RepositorioConocimientoPostgres({ db: dbSimulado });
  const conLogo = await repo.actualizarPreparatoria("prep-pg-1", {
    logoRuta: "prep-pg-1-logo-1234abcd.png",
    logoMime: "image/png",
  });
  assert.equal(conLogo.logoRuta, "prep-pg-1-logo-1234abcd.png");
  assert.equal(conLogo.logoMime, "image/png");

  const updateConLogo = consultas.find(
    (c) => c.sql.includes("UPDATE conocimiento.preparatoria") && c.params[5] !== null
  );
  assert.ok(updateConLogo);
  assert.equal(updateConLogo.params[5], "prep-pg-1-logo-1234abcd.png");
  assert.equal(updateConLogo.params[6], "image/png");

  const sinLogo = await repo.actualizarPreparatoria("prep-pg-1", {
    logoRuta: null,
    logoMime: null,
  });
  assert.equal(sinLogo.logoRuta, null);
  assert.equal(sinLogo.logoMime, null);
});
