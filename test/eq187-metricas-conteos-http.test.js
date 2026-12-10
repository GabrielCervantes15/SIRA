/**
 * Pruebas HTTP y de integración para EQ-187 / [HU11-4]:
 * Endpoint de conteos con cuatro filtros y catálogos de métricas.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";
import {
  RepositorioMonitoreoMemoria,
  crearModuloMonitoreo,
} from "../src/modulos/monitoreo/index.js";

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

test("[EQ-187] Seguridad: rechaza 401 sin sesión y 403 colaborador en /filtros y /conteos (incluyendo alias)", async () => {
  await conServidor({}, async ({ puerto, baseUrl }) => {
    const rutas = [
      "/api/v1/metricas/filtros",
      "/api/v1/metricas/conteos?periodo=2027-1",
      "/api/metricas/filtros",
      "/api/metricas/conteos?periodo=2027-1",
    ];

    for (const ruta of rutas) {
      const resp = await fetch(`${baseUrl}${ruta}`);
      assert.equal(resp.status, 401, `Esperado 401 sin sesión en ${ruta}`);
    }

    const cookieColab = await iniciarSesion(puerto, "00000252115", "Password123!");
    for (const ruta of rutas) {
      const resp = await fetch(`${baseUrl}${ruta}`, {
        headers: { Cookie: cookieColab },
      });
      assert.equal(resp.status, 403, `Esperado 403 colaborador en ${ruta}`);
    }
  });
});

test("[EQ-187] Validación de filtros: 400 PERIODO_OBLIGATORIO, 400 FILTRO_INVALIDO y rechazo de literal Todos", async () => {
  await conServidor({}, async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");

    // Sin periodo -> 400 PERIODO_OBLIGATORIO
    const sinPeriodo = await fetch(`${baseUrl}/api/v1/metricas/conteos`, {
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(sinPeriodo.status, 400);
    const bodySinPeriodo = await sinPeriodo.json();
    assert.equal(bodySinPeriodo.codigo, "PERIODO_OBLIGATORIO");
    assert.ok(bodySinPeriodo.errores.periodo);

    // Periodo vacío -> 400 PERIODO_OBLIGATORIO
    const periodoVacio = await fetch(`${baseUrl}/api/v1/metricas/conteos?periodo=%20%20`, {
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(periodoVacio.status, 400);
    assert.equal((await periodoVacio.json()).codigo, "PERIODO_OBLIGATORIO");

    // Filtros fuera de catálogo -> 400 FILTRO_INVALIDO
    const invalidos = await fetch(
      `${baseUrl}/api/v1/metricas/conteos?periodo=2099-9&campus=Campus%20Inventado&carrera=Medicina&colaboradorId=999999`,
      { headers: { Cookie: cookieAdmin } }
    );
    assert.equal(invalidos.status, 400);
    const bodyInvalidos = await invalidos.json();
    assert.equal(bodyInvalidos.codigo, "FILTRO_INVALIDO");
    assert.ok(bodyInvalidos.errores.periodo);
    assert.ok(bodyInvalidos.errores.campus);
    assert.ok(bodyInvalidos.errores.carrera);
    assert.ok(bodyInvalidos.errores.colaboradorId);

    // Literal "Todos" en parámetro opcional -> 400 FILTRO_INVALIDO
    const literalTodos = await fetch(
      `${baseUrl}/api/v1/metricas/conteos?periodo=2027-1&campus=Todos`,
      { headers: { Cookie: cookieAdmin } }
    );
    assert.equal(literalTodos.status, 400);
    assert.equal((await literalTodos.json()).codigo, "FILTRO_INVALIDO");
  });
});

test("[EQ-187] GET /filtros y /conteos: intersección de los 4 filtros y combinación válida sin aspirantes (200 con ceros)", async () => {
  await conServidor({}, async ({ servidor, puerto, baseUrl }) => {
    assert.ok(servidor.modulos.metricas);
    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");

    const respFiltros = await fetch(`${baseUrl}/api/v1/metricas/filtros`, {
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(respFiltros.status, 200);
    const catalogos = await respFiltros.json();
    assert.equal(catalogos.periodoVigente, "2027-1");
    assert.deepEqual(catalogos.periodos, ["2026-1", "2026-2", "2027-1"]);
    assert.ok(catalogos.campus.includes("Campus Obregón Centro"));
    assert.ok(catalogos.carreras.includes("Ingeniería en Software"));
    assert.ok(catalogos.colaboradores.includes("00000252115"));

    // Conteos de periodo completo 2027-1
    const resp2027 = await fetch(`${baseUrl}/api/v1/metricas/conteos?periodo=2027-1`, {
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(resp2027.status, 200);
    const body2027 = await resp2027.json();
    assert.equal(body2027.conteos.total, 69);
    assert.equal(body2027.conteos.aceptadas, 11);
    assert.equal(body2027.conteos.rechazadas, 9);
    assert.equal(body2027.conteos.concluidas, 20);
    assert.equal(body2027.conteos.pendientes, 49);
    assert.deepEqual(body2027.advertencias, []);

    // Intersección de los 4 filtros (usando alias /api/metricas/conteos)
    const resp4Filtros = await fetch(
      `${baseUrl}/api/metricas/conteos?periodo=2027-1&campus=Campus%20Obreg%C3%B3n%20Centro&carrera=Ingenier%C3%ADa%20en%20Software&colaboradorId=00000252115`,
      { headers: { Cookie: cookieAdmin } }
    );
    assert.equal(resp4Filtros.status, 200);
    const body4 = await resp4Filtros.json();
    assert.deepEqual(body4.filtros, {
      periodo: "2027-1",
      campus: "Campus Obregón Centro",
      carrera: "Ingeniería en Software",
      colaboradorId: "00000252115",
    });
    assert.ok(body4.conteos.total > 0);
    assert.equal(
      body4.conteos.concluidas + body4.conteos.pendientes + body4.conteos.desconocidos,
      body4.conteos.total
    );

    // Combinación válida presente en catálogos pero con 0 aspirantes en semilla (2026-2 + Náinari + Psicología) -> 200 ceros
    const respVacia = await fetch(
      `${baseUrl}/api/v1/metricas/conteos?periodo=2026-2&campus=Campus%20Obreg%C3%B3n%20N%C3%A1inari&carrera=Licenciatura%20en%20Psicolog%C3%ADa`,
      { headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respVacia.status, 200);
    const bodyVacia = await respVacia.json();
    assert.deepEqual(bodyVacia.conteos, {
      total: 0,
      aceptadas: 0,
      rechazadas: 0,
      pendientes: 0,
      concluidas: 0,
      notificados: 0,
      desconocidos: 0,
    });
    assert.deepEqual(bodyVacia.advertencias, []);
  });
});

test("[EQ-187] sin-asignar y advertencia ESTADOS_DESCONOCIDOS cuando existen estados inválidos", async () => {
  const repoCustom = new RepositorioMonitoreoMemoria({
    aspirantes: [
      { id: "x1", periodo: "2027-1", campus: "Campus Obregón Centro", carreraSolicitada: "Ingeniería en Software", colaboradorId: null, estadoSolicitud: "RECIBIDA", vecesNotificado: 1 },
      { id: "x2", periodo: "2027-1", campus: "Campus Obregón Centro", carreraSolicitada: "Ingeniería en Software", colaboradorId: null, estadoSolicitud: "ESTADO_DESCONOCIDO", vecesNotificado: 0 },
      { id: "x3", periodo: "2027-1", campus: "Campus Obregón Centro", carreraSolicitada: "Ingeniería en Software", colaboradorId: "00000252115", estadoSolicitud: "ACEPTADA", vecesNotificado: 2 },
    ],
  });
  const moduloMonitoreo = crearModuloMonitoreo({ repositorio: repoCustom });

  await conServidor({ moduloMonitoreo }, async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");

    const respSinAsignar = await fetch(
      `${baseUrl}/api/v1/metricas/conteos?periodo=2027-1&colaboradorId=sin-asignar`,
      { headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respSinAsignar.status, 200);
    const body = await respSinAsignar.json();
    assert.deepEqual(body.conteos, {
      total: 2,
      aceptadas: 0,
      rechazadas: 0,
      pendientes: 1,
      concluidas: 0,
      notificados: 1,
      desconocidos: 1,
    });
    assert.deepEqual(body.advertencias, ["ESTADOS_DESCONOCIDOS"]);
  });
});
