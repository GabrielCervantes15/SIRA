/**
 * Pruebas HTTP y unitarias para EQ-151 / [HU10-6]:
 * Trámites por preparatoria (CRUD, ordenamiento, reemplazo en bloque, 404 cruzado y 409 duplicado).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";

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
// 1. Autorización exclusiva de administrador (401 / 403)
// =============================================================================

test("[EQ-151] Seguridad: rechaza 401 sin sesión y 403 colaborador en los 5 endpoints de trámites", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const rutas = [
      { method: "GET", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites" },
      {
        method: "POST",
        path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites",
        body: { nombre: "Carta buena conducta", descripcion: "Solicitar en orientación." },
      },
      {
        method: "PUT",
        path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites",
        body: { tramites: [] },
      },
      {
        method: "PUT",
        path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites/tram-inexistente",
        body: { nombre: "Cambio", descripcion: "Descripción" },
      },
      {
        method: "DELETE",
        path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites/tram-inexistente",
      },
    ];

    for (const r of rutas) {
      const resp = await fetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: r.body ? { "Content-Type": "application/json" } : {},
        body: r.body ? JSON.stringify(r.body) : undefined,
      });
      assert.equal(resp.status, 401, `Esperado 401 en ${r.method} ${r.path}`);
    }

    const cookieColab = await iniciarSesion(puerto, "00000252115", "Password123!");
    for (const r of rutas) {
      const resp = await fetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: {
          Cookie: cookieColab,
          ...(r.body ? { "Content-Type": "application/json" } : {}),
        },
        body: r.body ? JSON.stringify(r.body) : undefined,
      });
      assert.equal(resp.status, 403, `Esperado 403 para colaborador en ${r.method} ${r.path}`);
    }
  });
});

// =============================================================================
// 2. CRUD completo, ordenamiento, validaciones y 409 duplicado por plantel
// =============================================================================

test("[EQ-151] CRUD completo, orden por campo orden, validaciones 400 y duplicado 409 solo dentro del mismo plantel", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");

    // Crear segunda preparatoria limpia para validar aislamiento entre planteles
    const respPrepaB = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Prepa Prueba Trámites B",
        nombreCompleto: "Preparatoria Prueba Trámites B",
      }),
    });
    assert.equal(respPrepaB.status, 201);
    const { preparatoria: prepaB } = await respPrepaB.json();

    const urlA = `${baseUrl}/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites`;
    const urlB = `${baseUrl}/api/v1/conocimiento/preparatorias/${prepaB.id}/tramites`;

    // Validación 400 sin nombre o descripción o con orden inválido
    const postInvalido = await fetch(urlA, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: "  ", descripcion: "", orden: 0 }),
    });
    assert.equal(postInvalido.status, 400);
    const errInvalido = await postInvalido.json();
    assert.equal(errInvalido.codigo, "TRAMITE_INVALIDO");

    // Alta de trámite 1 en plantel A (orden explícito 20)
    const post1 = await fetch(urlA, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: "Certificación de Inglés",
        descripcion: "Pedir constancia en coordinación de idiomas.",
        orden: 20,
      }),
    });
    assert.equal(post1.status, 201);
    const { tramite: tram1 } = await post1.json();
    assert.equal(tram1.orden, 20);

    // Alta de trámite 2 en plantel A (orden explícito 1 para probar ordenamiento)
    const post2 = await fetch(urlA, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: "Historial Académico Sellado",
        descripcion: "Tramitar en ventanilla de control escolar.",
        orden: 1,
      }),
    });
    assert.equal(post2.status, 201);
    const { tramite: tram2 } = await post2.json();

    // GET devuelve la lista ordenada por `orden` ascendente
    const getLista = await fetch(urlA, { headers: { Cookie: cookieAdmin } });
    assert.equal(getLista.status, 200);
    const bodyLista = await getLista.json();
    const pos2 = bodyLista.tramites.findIndex((t) => t.id === tram2.id);
    const pos1 = bodyLista.tramites.findIndex((t) => t.id === tram1.id);
    assert.ok(pos2 !== -1 && pos1 !== -1 && pos2 < pos1);
    for (let i = 1; i < bodyLista.tramites.length; i += 1) {
      assert.ok(bodyLista.tramites[i - 1].orden <= bodyLista.tramites[i].orden);
    }

    // Duplicado en el mismo plantel (insensible a mayúsculas y acentos) -> 409
    const postDuplicado = await fetch(urlA, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: "certificacion de ingles",
        descripcion: "Otro texto",
      }),
    });
    assert.equal(postDuplicado.status, 409);
    assert.equal((await postDuplicado.json()).codigo, "TRAMITE_DUPLICADO");

    // El mismo nombre SÍ está permitido en otro plantel -> 201
    const postOtroPlantel = await fetch(urlB, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: "Certificación de Inglés",
        descripcion: "En el plantel B se solicita en línea.",
      }),
    });
    assert.equal(postOtroPlantel.status, 201);

    // Edición individual (PUT) -> 200, y rechazo al intentar renombrar al otro existente -> 409
    const putDuplicado = await fetch(`${urlA}/${tram2.id}`, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: "Certificación de Inglés" }),
    });
    assert.equal(putDuplicado.status, 409);
    assert.equal((await putDuplicado.json()).codigo, "TRAMITE_DUPLICADO");

    const putOk = await fetch(`${urlA}/${tram2.id}`, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: "Kardex Sellado",
        descripcion: "Actualizado en control escolar.",
        orden: 5,
      }),
    });
    assert.equal(putOk.status, 200);
    const bodyPutOk = await putOk.json();
    assert.equal(bodyPutOk.tramite.nombre, "Kardex Sellado");
    assert.equal(bodyPutOk.tramite.orden, 5);

    // Eliminación individual -> 200 y ya no aparece en GET
    const delOk = await fetch(`${urlA}/${tram1.id}`, {
      method: "DELETE",
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(delOk.status, 200);
    assert.equal((await delOk.json()).eliminado, true);

    const getTrasDelete = await (await fetch(urlA, { headers: { Cookie: cookieAdmin } })).json();
    assert.equal(getTrasDelete.tramites.some((t) => t.id === tram1.id), false);
  });
});

// =============================================================================
// 3. Reemplazo completo en bloque (PUT /tramites) y 404 cruzado entre planteles
// =============================================================================

test("[EQ-151] Reemplazo en bloque en transacción y 404 cruzado entre preparatorias", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");

    const respOtro = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Prepa Aislada Trámites",
        nombreCompleto: "Preparatoria Aislada Trámites",
      }),
    });
    assert.equal(respOtro.status, 201);
    const { preparatoria: otraPrepa } = await respOtro.json();

    const urlCbtis = `${baseUrl}/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites`;
    const urlOtra = `${baseUrl}/api/v1/conocimiento/preparatorias/${otraPrepa.id}/tramites`;

    // Crear un trámite en otraPrepa y verificar 404 cruzado al intentar modificarlo/eliminarlo bajo CBTIS 37
    const respTramOtro = await fetch(urlOtra, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: "Trámite exclusivo otro plantel",
        descripcion: "Solo existe en otraPrepa.",
      }),
    });
    assert.equal(respTramOtro.status, 201);
    const { tramite: tramOtro } = await respTramOtro.json();

    const putCruzado = await fetch(`${urlCbtis}/${tramOtro.id}`, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: "Intento cruzado" }),
    });
    assert.equal(putCruzado.status, 404);
    assert.equal((await putCruzado.json()).codigo, "TRAMITE_NO_ENCONTRADO");

    const delCruzado = await fetch(`${urlCbtis}/${tramOtro.id}`, {
      method: "DELETE",
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(delCruzado.status, 404);
    assert.equal((await delCruzado.json()).codigo, "TRAMITE_NO_ENCONTRADO");

    // Preparatoria inexistente -> 404 en GET/POST/PUT bloque
    const getPrep404 = await fetch(
      `${baseUrl}/api/v1/conocimiento/preparatorias/prep-inexistente/tramites`,
      { headers: { Cookie: cookieAdmin } }
    );
    assert.equal(getPrep404.status, 404);

    // Reemplazo completo en bloque con 2 elementos nuevos
    const putBloque = await fetch(urlOtra, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        tramites: [
          { nombre: "Pago en caja", descripcion: "Cubrir cuota de certificado.", orden: 1 },
          { nombre: "Entrega de fotografía", descripcion: "2 fotos tamaño credencial.", orden: 2 },
        ],
      }),
    });
    assert.equal(putBloque.status, 200);
    const bodyBloque = await putBloque.json();
    assert.equal(bodyBloque.total, 2);
    assert.deepEqual(
      bodyBloque.tramites.map((t) => t.nombre),
      ["Pago en caja", "Entrega de fotografía"]
    );

    // Intento de reemplazo en bloque con duplicados -> 409 y conserva la lista previa intacta
    const putBloqueDuplicado = await fetch(urlOtra, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        tramites: [
          { nombre: "Baja temporal", descripcion: "Paso 1" },
          { nombre: "baja temporal", descripcion: "Paso 2" },
        ],
      }),
    });
    assert.equal(putBloqueDuplicado.status, 409);
    assert.equal((await putBloqueDuplicado.json()).codigo, "TRAMITE_DUPLICADO");

    const getVerificacion = await (await fetch(urlOtra, { headers: { Cookie: cookieAdmin } })).json();
    assert.equal(getVerificacion.total, 2);
    assert.deepEqual(
      getVerificacion.tramites.map((t) => t.nombre),
      ["Pago en caja", "Entrega de fotografía"]
    );

    // Reemplazo con lista vacía limpia todos los trámites del plantel
    const putVacio = await fetch(urlOtra, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({ tramites: [] }),
    });
    assert.equal(putVacio.status, 200);
    assert.equal((await putVacio.json()).total, 0);
  });
});
