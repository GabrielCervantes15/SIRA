/**
 * Pruebas unitarias, HTTP y de integración para EQ-152 / [HU10-7]:
 * Endpoints de preguntas frecuentes (categoría con al menos una pregunta, integridad sin deadlocks
 * y autorización exclusiva de administrador).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";
import {
  ErrorConocimiento,
  crearModuloConocimiento,
} from "../src/modulos/conocimiento/index.js";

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

async function iniciarAdmin(puerto) {
  return iniciarSesion(puerto, "00000100001", "AdminPassword2026!");
}

async function iniciarColaborador(puerto) {
  return iniciarSesion(puerto, "00000252115", "Password123!");
}

async function conServidor(fn, opciones = {}) {
  const servidor = crearServidor(opciones);
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const puerto = servidor.address().port;
  try {
    await fn({ servidor, puerto, baseUrl: `http://127.0.0.1:${puerto}` });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

// =============================================================================
// 1. Control de acceso (CA-146-13 / HU10-C06) y convivencia con HU 8 solo lectura
// =============================================================================

test("[EQ-152] Seguridad: 401 sin sesión, 403 colaborador en lectura/escritura de FAQ, y /api/v1/mensajes-ia sigue en solo lectura para colaborador", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const rutas = [
      { method: "GET", path: "/api/v1/conocimiento/faq/categorias" },
      { method: "GET", path: "/api/conocimiento/faq/preguntas" },
      {
        method: "POST",
        path: "/api/v1/conocimiento/faq/categorias",
        body: {
          nombre: "Categoría No Autorizada",
          preguntas: [{ pregunta: "¿P?", respuesta: "R.", alcance: "GENERAL" }],
        },
      },
      {
        method: "PUT",
        path: "/api/v1/conocimiento/faq/categorias/cat-documentos",
        body: { nombre: "Renombrada" },
      },
      { method: "DELETE", path: "/api/v1/conocimiento/faq/categorias/cat-documentos" },
      {
        method: "POST",
        path: "/api/v1/conocimiento/faq/preguntas",
        body: { categoriaId: "cat-documentos", pregunta: "¿P?", respuesta: "R." },
      },
      {
        method: "PUT",
        path: "/api/v1/conocimiento/faq/preguntas/faq-001",
        body: { pregunta: "¿Modificada?", respuesta: "R." },
      },
      { method: "DELETE", path: "/api/v1/conocimiento/faq/preguntas/faq-001" },
    ];

    // Sin sesión -> 401 SESION_NO_VALIDA
    for (const r of rutas) {
      const resp = await fetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: r.body ? { "Content-Type": "application/json" } : {},
        body: r.body ? JSON.stringify(r.body) : undefined,
      });
      const json = await resp.json();
      assert.equal(resp.status, 401, `Esperado 401 en ${r.method} ${r.path}`);
      assert.equal(json.codigo, "SESION_NO_VALIDA");
    }

    // Colaborador -> 403 SIN_PERMISO en todo /conocimiento/faq/...
    const cookieColab = await iniciarColaborador(puerto);
    for (const r of rutas) {
      const resp = await fetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: {
          Cookie: cookieColab,
          ...(r.body ? { "Content-Type": "application/json" } : {}),
        },
        body: r.body ? JSON.stringify(r.body) : undefined,
      });
      const json = await resp.json();
      assert.equal(resp.status, 403, `Esperado 403 en ${r.method} ${r.path}`);
      assert.equal(json.codigo, "SIN_PERMISO");
    }

    // RN-146-15: HU 8 (/api/v1/mensajes-ia) sigue accesible en solo lectura para colaborador.
    const respHu8 = await fetch(`${baseUrl}/api/v1/mensajes-ia`, {
      headers: { Cookie: cookieColab },
    });
    assert.equal(respHu8.status, 200);
    const dataHu8 = await respHu8.json();
    assert.ok(Array.isArray(dataHu8.datos));
    assert.ok(dataHu8.datos.length > 0);

    const respHu8Write = await fetch(`${baseUrl}/api/v1/mensajes-ia`, {
      method: "POST",
      headers: { Cookie: cookieColab, "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(respHu8Write.status, 405);
  });
});

// =============================================================================
// 2. HU10-C03 y CA-146-08: Integridad de categorías y preguntas (sin deadlocks)
// =============================================================================

test("[EQ-152] HU10-C03 y CA-146-08: rechaza categoría vacía/duplicada, borrado con preguntas y borrado de la última pregunta", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(puerto);

    // 1. Crear categoría sin preguntas -> 400 CATEGORIA_SIN_PREGUNTAS
    const respVacia = await fetch(`${baseUrl}/api/v1/conocimiento/faq/categorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({ nombre: "Categoría Vacía", preguntas: [] }),
    });
    assert.equal(respVacia.status, 400);
    const errVacia = await respVacia.json();
    assert.equal(errVacia.codigo, "CATEGORIA_SIN_PREGUNTAS");
    assert.ok(errVacia.errores?.preguntas);

    // 2. Crear categoría con pregunta inválida -> 400 DATOS_INVALIDOS y no persiste categoría
    const respPregInvalida = await fetch(`${baseUrl}/api/v1/conocimiento/faq/categorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: "Categoría Rollback",
        preguntas: [{ pregunta: "¿Sin programa?", respuesta: "Resp.", alcance: "ESPECIFICO" }],
      }),
    });
    assert.equal(respPregInvalida.status, 400);
    assert.equal((await respPregInvalida.json()).codigo, "DATOS_INVALIDOS");

    // 3. Crear categoría válida con 1 pregunta inicial en transacción -> 201
    const respCreada = await fetch(`${baseUrl}/api/v1/conocimiento/faq/categorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: "Pagos e Inscripción",
        orden: 3,
        preguntas: [
          {
            pregunta: "¿Dónde descargo mi ficha de pago?",
            respuesta: "Desde el portal Mi Admisión en la sección de pagos.",
            alcance: "GENERAL",
          },
        ],
      }),
    });
    assert.equal(respCreada.status, 201);
    const { categoria: catPagos } = await respCreada.json();
    assert.equal(catPagos.nombre, "Pagos e Inscripción");
    assert.equal(catPagos.totalPreguntas, 1);
    assert.equal(catPagos.preguntas.length, 1);

    // 4. Duplicado insensible a acentos y mayúsculas -> 409 CATEGORIA_DUPLICADA
    const respDup = await fetch(`${baseUrl}/api/v1/conocimiento/faq/categorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: "  pagos e inscripcion ",
        preguntas: [{ pregunta: "¿Otra?", respuesta: "Otra.", alcance: "GENERAL" }],
      }),
    });
    assert.equal(respDup.status, 409);
    assert.equal((await respDup.json()).codigo, "CATEGORIA_DUPLICADA");

    // 5. Editar categoría dejando arreglo de preguntas vacío -> 400 CATEGORIA_SIN_PREGUNTAS
    const respPutVacio = await fetch(
      `${baseUrl}/api/v1/conocimiento/faq/categorias/${catPagos.id}`,
      {
        method: "PUT",
        headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: "Pagos e Inscripción", preguntas: [] }),
      }
    );
    assert.equal(respPutVacio.status, 400);
    assert.equal((await respPutVacio.json()).codigo, "CATEGORIA_SIN_PREGUNTAS");

    // 6. Intentar eliminar categoría mientras conserva preguntas -> 409 CATEGORIA_CON_PREGUNTAS
    const respDelCatConPregs = await fetch(
      `${baseUrl}/api/v1/conocimiento/faq/categorias/${catPagos.id}`,
      { method: "DELETE", headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respDelCatConPregs.status, 409);
    assert.equal((await respDelCatConPregs.json()).codigo, "CATEGORIA_CON_PREGUNTAS");

    // 7. Intentar eliminar directamente la única pregunta de la categoría -> 409 ULTIMA_PREGUNTA_DE_CATEGORIA
    const unicaPreguntaId = catPagos.preguntas[0].id;
    const respDelUltima = await fetch(
      `${baseUrl}/api/v1/conocimiento/faq/preguntas/${unicaPreguntaId}`,
      { method: "DELETE", headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respDelUltima.status, 409);
    assert.equal((await respDelUltima.json()).codigo, "ULTIMA_PREGUNTA_DE_CATEGORIA");

    // 8. Reasignar la última pregunta a otra categoría existente (cat-proceso) -> 200
    const respReasignar = await fetch(
      `${baseUrl}/api/v1/conocimiento/faq/preguntas/${unicaPreguntaId}`,
      {
        method: "PUT",
        headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
        body: JSON.stringify({ categoriaId: "cat-proceso" }),
      }
    );
    assert.equal(respReasignar.status, 200);
    const reasignada = (await respReasignar.json()).pregunta;
    assert.equal(reasignada.categoriaId, "cat-proceso");

    // 9. Ahora la categoría origen ya no tiene preguntas y puede eliminarse -> 200
    const respDelCatOk = await fetch(
      `${baseUrl}/api/v1/conocimiento/faq/categorias/${catPagos.id}`,
      { method: "DELETE", headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respDelCatOk.status, 200);
    assert.deepEqual(await respDelCatOk.json(), { eliminada: true, id: catPagos.id });

    // 10. Eliminar la pregunta reasignada de cat-proceso (tiene más de 1) -> 200
    const respDelPregOk = await fetch(
      `${baseUrl}/api/v1/conocimiento/faq/preguntas/${unicaPreguntaId}`,
      { method: "DELETE", headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respDelPregOk.status, 200);
    assert.deepEqual(await respDelPregOk.json(), { eliminada: true, id: unicaPreguntaId });
  });
});

// =============================================================================
// 3. CA-146-09 y CA-146-10: Alcances GENERAL y ESPECIFICO, edición y filtros
// =============================================================================

test("[EQ-152] CA-146-09 y CA-146-10: alta/edición con alcance GENERAL y ESPECIFICO, edición en bloque y filtros sin acentos", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(puerto);

    // 1. Alta de pregunta ESPECIFICO sin programaOProceso -> 400 DATOS_INVALIDOS
    const respEspecSinProg = await fetch(`${baseUrl}/api/v1/conocimiento/faq/preguntas`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        categoriaId: "cat-proceso",
        pregunta: "¿Cuándo es el examen de Medicina Veterinaria?",
        respuesta: "En julio.",
        alcance: "ESPECIFICO",
      }),
    });
    assert.equal(respEspecSinProg.status, 400);
    const errEspec = await respEspecSinProg.json();
    assert.equal(errEspec.codigo, "DATOS_INVALIDOS");
    assert.ok(errEspec.errores?.programaOProceso);

    // 2. Alta de pregunta con categoriaId inexistente -> 404 CATEGORIA_NO_ENCONTRADA
    const respCatNoExiste = await fetch(`${baseUrl}/api/v1/conocimiento/faq/preguntas`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        categoriaId: "cat-inexistente",
        pregunta: "¿Existe?",
        respuesta: "No.",
        alcance: "GENERAL",
      }),
    });
    assert.equal(respCatNoExiste.status, 404);
    assert.equal((await respCatNoExiste.json()).codigo, "CATEGORIA_NO_ENCONTRADA");

    // 3. Alta válida de pregunta ESPECIFICO -> 201
    const respAltaEspec = await fetch(`${baseUrl}/api/v1/conocimiento/faq/preguntas`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        categoriaId: "cat-proceso",
        pregunta: "¿Qué promedio requiere Medicina Veterinaria?",
        respuesta: "Consulta la convocatoria vigente en Oferta Educativa.",
        alcance: "ESPECIFICO",
        programaOProceso: "Medicina Veterinaria y Zootecnia",
      }),
    });
    assert.equal(respAltaEspec.status, 201);
    const { pregunta: pregVet } = await respAltaEspec.json();
    assert.equal(pregVet.alcance, "ESPECIFICO");
    assert.equal(pregVet.programaOProceso, "Medicina Veterinaria y Zootecnia");

    // 4. Filtro por alcance=ESPECIFICO en GET /faq/preguntas y GET /faq/categorias
    const listaEspec = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/faq/preguntas?alcance=ESPECIFICO`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    assert.equal(listaEspec.total, 2);
    assert.ok(listaEspec.preguntas.every((p) => p.alcance === "ESPECIFICO"));

    const catsEspec = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/faq/categorias?alcance=ESPECIFICO`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    assert.equal(catsEspec.categorias.length, 1);
    assert.equal(catsEspec.categorias[0].id, "cat-proceso");
    assert.equal(catsEspec.categorias[0].totalPreguntas, 2);

    // 5. Búsqueda insensible a acentos y mayúsculas
    const busqueda = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/faq/preguntas?busqueda=ingenieria`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    assert.equal(busqueda.total, 1);
    assert.equal(busqueda.preguntas[0].programaOProceso, "Ingeniería en Software");

    // 6. Cambiar pregunta ESPECIFICO a GENERAL limpia programaOProceso -> 200
    const respAGeneral = await fetch(
      `${baseUrl}/api/v1/conocimiento/faq/preguntas/${pregVet.id}`,
      {
        method: "PUT",
        headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
        body: JSON.stringify({ alcance: "GENERAL" }),
      }
    );
    assert.equal(respAGeneral.status, 200);
    const editada = (await respAGeneral.json()).pregunta;
    assert.equal(editada.alcance, "GENERAL");
    assert.equal(editada.programaOProceso, null);

    // 7. Edición en bloque de categoría (PUT /faq/categorias/:id con nombre + preguntas)
    const respBloque = await fetch(
      `${baseUrl}/api/v1/conocimiento/faq/categorias/cat-documentos`,
      {
        method: "PUT",
        headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: "Documentación de ingreso",
          preguntas: [
            {
              id: "faq-001",
              pregunta: "¿Dónde entrego mi certificado de bachillerato?",
              respuesta: "En Registro Escolar, Campus Náinari.",
              alcance: "GENERAL",
            },
            {
              pregunta: "¿Aceptan constancia provisional?",
              respuesta: "Sí, mientras tramitas tu certificado oficial.",
              alcance: "GENERAL",
            },
          ],
        }),
      }
    );
    assert.equal(respBloque.status, 200);
    const { categoria: catEditada } = await respBloque.json();
    assert.equal(catEditada.nombre, "Documentación de ingreso");
    assert.equal(catEditada.totalPreguntas, 2);
  });
});

// =============================================================================
// 4. Hook opcional sincronizadorHu8 (preparación para EQ-153) y validación en casos de uso
// =============================================================================

test("[EQ-152] Casos de uso invocan el hook opcional sincronizadorHu8 y validan autorización en aplicación", async () => {
  const eventos = [];
  const sincronizadorHu8 = {
    alCrearCategoria: async (cat) => eventos.push(`crearCat:${cat.nombre}`),
    alActualizarCategoria: async (cat) => eventos.push(`actCat:${cat.nombre}`),
    alEliminarCategoria: async ({ id }) => eventos.push(`delCat:${id}`),
    alCrearPregunta: async (p) => eventos.push(`crearPreg:${p.id}`),
    alActualizarPregunta: async (p) => eventos.push(`actPreg:${p.id}`),
    alEliminarPregunta: async (p) => eventos.push(`delPreg:${p.id}`),
  };

  const modulo = crearModuloConocimiento({ sincronizadorHu8 });
  const admin = { usuario: { idInstitucional: "00000100001", rol: "administrador" } };
  const colab = { usuario: { idInstitucional: "00000252115", rol: "colaborador" } };

  await assert.rejects(
    () => modulo.listarFaqCasoUso.listarCategorias({}, colab),
    (err) => err instanceof ErrorConocimiento && err.status === 403 && err.codigo === "SIN_PERMISO"
  );

  const { categoria } = await modulo.gestionarCategoriasFaqCasoUso.crearCategoria(
    {
      nombre: "Becas",
      preguntas: [{ pregunta: "¿Hay becas?", respuesta: "Sí.", alcance: "GENERAL" }],
    },
    admin
  );
  await modulo.gestionarCategoriasFaqCasoUso.actualizarCategoria(
    categoria.id,
    { nombre: "Becas ITSON" },
    admin
  );
  const { pregunta } = await modulo.gestionarPreguntasFaqCasoUso.crearPregunta(
    { categoriaId: categoria.id, pregunta: "¿Requisitos?", respuesta: "Promedio 8.5.", alcance: "GENERAL" },
    admin
  );
  await modulo.gestionarPreguntasFaqCasoUso.actualizarPregunta(
    pregunta.id,
    { respuesta: "Promedio mínimo 8.5." },
    admin
  );
  await modulo.gestionarPreguntasFaqCasoUso.eliminarPregunta(pregunta.id, admin);
  await modulo.gestionarPreguntasFaqCasoUso.actualizarPregunta(
    categoria.preguntas[0].id,
    { categoriaId: "cat-proceso" },
    admin
  );
  await modulo.gestionarCategoriasFaqCasoUso.eliminarCategoria(categoria.id, admin);

  assert.deepEqual(eventos, [
    "crearCat:Becas",
    "actCat:Becas ITSON",
    `crearPreg:${pregunta.id}`,
    `actPreg:${pregunta.id}`,
    `delPreg:${pregunta.id}`,
    `actPreg:${categoria.preguntas[0].id}`,
    `delCat:${categoria.id}`,
  ]);
});
