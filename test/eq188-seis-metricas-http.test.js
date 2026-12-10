/**
 * Pruebas unitarias, HTTP y de oráculo para EQ-188 / [HU11-5]:
 * Endpoint de las seis métricas (M01–M06).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";
import { calcularSeisMetricas } from "../src/modulos/metricas/index.js";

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

async function conServidor(opciones, fn) {
  const servidor = crearServidor(opciones);
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const puerto = servidor.address().port;
  try {
    await fn({ servidor, puerto, baseUrl: `http://127.0.0.1:${puerto}` });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

test("[EQ-188] Oráculo puro M01–M06: porcentajes exactos, cero sin NaN, SIN_CUPO, NO_APLICA y sobrecupo", () => {
  // Oráculo de EQ-184: T=100, A=30, R=10, P=60, N=75, C=200 -> 15, 30, 10, 40, 60, 75
  const oraculo = calcularSeisMetricas({
    conteos: {
      total: 100,
      aceptadas: 30,
      rechazadas: 10,
      pendientes: 60,
      concluidas: 40,
      notificados: 75,
      desconocidos: 0,
    },
    cupoTotal: 200,
  });
  assert.deepEqual(
    oraculo.map((m) => [m.id, m.porcentaje, m.estado]),
    [
      ["M01", 15, "DISPONIBLE"],
      ["M02", 30, "DISPONIBLE"],
      ["M03", 10, "DISPONIBLE"],
      ["M04", 40, "DISPONIBLE"],
      ["M05", 60, "DISPONIBLE"],
      ["M06", 75, "DISPONIBLE"],
    ]
  );

  // cupoTotal = 0 -> M01 SIN_CUPO con porcentaje null
  const sinCupo = calcularSeisMetricas({
    conteos: { total: 5, aceptadas: 0, rechazadas: 0, pendientes: 5, concluidas: 0, notificados: 1 },
    cupoTotal: 0,
  });
  assert.equal(sinCupo[0].estado, "SIN_CUPO");
  assert.equal(sinCupo[0].porcentaje, null);

  // Sobrecupo (120 de 100) conserva porcentaje > 100
  const sobrecupo = calcularSeisMetricas({
    conteos: { total: 130, aceptadas: 120, rechazadas: 10, pendientes: 0, concluidas: 130, notificados: 100 },
    cupoTotal: 100,
  });
  assert.equal(sobrecupo[0].porcentaje, 120);
  assert.equal(sobrecupo[0].estado, "DISPONIBLE");

  // total = 0 y cupo positivo -> M01 = 0 %, M02-M06 = SIN_DATOS (porcentaje null, sin NaN)
  const sinDatos = calcularSeisMetricas({
    conteos: { total: 0, aceptadas: 0, rechazadas: 0, pendientes: 0, concluidas: 0, notificados: 0 },
    cupoTotal: 22,
  });
  assert.equal(sinDatos[0].porcentaje, 0);
  assert.equal(sinDatos[0].estado, "DISPONIBLE");
  for (const m of sinDatos.slice(1)) {
    assert.equal(m.porcentaje, null);
    assert.equal(m.estado, "SIN_DATOS");
  }

  // Colaborador filtrado -> M01 NO_APLICA
  const porColab = calcularSeisMetricas({
    conteos: { total: 10, aceptadas: 4, rechazadas: 1, pendientes: 5, concluidas: 5, notificados: 3 },
    cupoTotal: 200,
    filtradoPorColaborador: true,
  });
  assert.equal(porColab[0].estado, "NO_APLICA");
  assert.equal(porColab[0].porcentaje, null);
  assert.equal(porColab[1].porcentaje, 40);
});

test("[EQ-188] Seguridad HTTP: 401 sin sesión, 403 colaborador y 400 sin periodo en /indicadores y alias", async () => {
  await conServidor({}, async ({ puerto, baseUrl }) => {
    for (const ruta of [
      "/api/v1/metricas/indicadores?periodo=2027-1",
      "/api/v1/metricas?periodo=2027-1",
      "/api/metricas/indicadores?periodo=2027-1",
    ]) {
      assert.equal((await fetch(`${baseUrl}${ruta}`)).status, 401);
    }

    const cookieColab = await iniciarSesion(puerto, "00000252115", "Password123!");
    for (const ruta of [
      "/api/v1/metricas/indicadores?periodo=2027-1",
      "/api/v1/metricas?periodo=2027-1",
    ]) {
      assert.equal(
        (await fetch(`${baseUrl}${ruta}`, { headers: { Cookie: cookieColab } })).status,
        403
      );
    }

    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");
    const sinPeriodo = await fetch(`${baseUrl}/api/v1/metricas/indicadores`, {
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(sinPeriodo.status, 400);
    assert.equal((await sinPeriodo.json()).codigo, "PERIODO_OBLIGATORIO");

    const filtroMalo = await fetch(
      `${baseUrl}/api/v1/metricas/indicadores?periodo=2027-1&campus=NoExiste`,
      { headers: { Cookie: cookieAdmin } }
    );
    assert.equal(filtroMalo.status, 400);
    assert.equal((await filtroMalo.json()).codigo, "FILTRO_INVALIDO");
  });
});

test("[EQ-188] HTTP GET /indicadores y alias: 6 métricas, NO_APLICA en colaborador/sin-asignar y oferta sin aspirantes", async () => {
  await conServidor({}, async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");

    // Periodo completo 2027-1 y alias GET /api/v1/metricas?periodo=2027-1
    const respInd = await fetch(`${baseUrl}/api/v1/metricas/indicadores?periodo=2027-1`, {
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(respInd.status, 200);
    const bodyInd = await respInd.json();
    assert.equal(bodyInd.metricas.length, 6);
    assert.equal(bodyInd.conteos.total, 69);
    assert.ok(bodyInd.cupoTotal > 0);
    assert.equal(bodyInd.metricas[0].id, "M01");
    assert.equal(bodyInd.metricas[0].denominador, bodyInd.cupoTotal);
    assert.equal(bodyInd.metricas[0].estado, "DISPONIBLE");

    const respAlias = await fetch(`${baseUrl}/api/v1/metricas?periodo=2027-1`, {
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(respAlias.status, 200);
    const bodyAlias = await respAlias.json();
    assert.deepEqual(bodyAlias.metricas, bodyInd.metricas);

    // Con colaboradorId y con sin-asignar: M01 debe ser NO_APLICA
    for (const colab of ["00000252115", "sin-asignar"]) {
      const respColab = await fetch(
        `${baseUrl}/api/v1/metricas/indicadores?periodo=2027-1&colaboradorId=${colab}`,
        { headers: { Cookie: cookieAdmin } }
      );
      assert.equal(respColab.status, 200);
      const bodyColab = await respColab.json();
      assert.equal(bodyColab.cupoTotal, null);
      assert.equal(bodyColab.metricas[0].estado, "NO_APLICA");
      assert.equal(bodyColab.metricas[0].porcentaje, null);
    }

    // Oferta con cupo positivo sin aspirantes (2026-2 + Náinari + Psicología: cupo 22, total 0)
    const respVacia = await fetch(
      `${baseUrl}/api/v1/metricas/indicadores?periodo=2026-2&campus=Campus%20Obreg%C3%B3n%20N%C3%A1inari&carrera=Licenciatura%20en%20Psicolog%C3%ADa`,
      { headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respVacia.status, 200);
    const bodyVacia = await respVacia.json();
    assert.equal(bodyVacia.conteos.total, 0);
    assert.equal(bodyVacia.cupoTotal, 22);
    assert.equal(bodyVacia.metricas[0].estado, "DISPONIBLE");
    assert.equal(bodyVacia.metricas[0].porcentaje, 0);
    for (const m of bodyVacia.metricas.slice(1)) {
      assert.equal(m.estado, "SIN_DATOS");
      assert.equal(m.porcentaje, null);
    }
  });
});
