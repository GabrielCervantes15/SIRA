/**
 * Pruebas unitarias, HTTP y de integración para EQ-149 / [HU10-4]:
 * Endpoints de preparatorias con búsqueda, paginación, validaciones y autorización exclusiva de administrador.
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
// 1. Control de acceso (CA-146-13 / HU10-C06)
// =============================================================================

test("[EQ-149] Seguridad: rechaza sin sesión (401) y colaborador (403) en GET, POST, PUT y DELETE", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const rutas = [
      { method: "GET", path: "/api/v1/conocimiento/tipos-documento" },
      { method: "GET", path: "/api/v1/conocimiento/preparatorias" },
      { method: "GET", path: "/api/conocimiento/preparatorias/prep-cbtis-37" },
      {
        method: "POST",
        path: "/api/v1/conocimiento/preparatorias",
        body: { alias: "Prepa Intento", nombreCompleto: "Prepa Intento", rol: "administrador" },
      },
      {
        method: "PUT",
        path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37",
        body: { alias: "CBTIS 37", nombreCompleto: "Intento edición", rol: "administrador" },
      },
      { method: "DELETE", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37" },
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

    // Colaborador autenticado -> 403 SIN_PERMISO
    const cookieColab = await iniciarColaborador(puerto);
    for (const r of rutas) {
      const resp = await fetch(`${baseUrl}${r.path}`, {
        method: r.method,
        headers: {
          Cookie: cookieColab,
          "X-Rol": "administrador",
          ...(r.body ? { "Content-Type": "application/json" } : {}),
        },
        body: r.body ? JSON.stringify(r.body) : undefined,
      });
      const json = await resp.json();
      assert.equal(resp.status, 403, `Esperado 403 en ${r.method} ${r.path}`);
      assert.equal(json.codigo, "SIN_PERMISO");
    }
  });
});

test("[EQ-149] Seguridad en capa de aplicación: los casos de uso validan rol administrador", async () => {
  const modulo = crearModuloConocimiento();

  await assert.rejects(
    () => modulo.listarPreparatoriasCasoUso.ejecutar({}, {}),
    (err) => err instanceof ErrorConocimiento && err.status === 401 && err.codigo === "SESION_NO_VALIDA"
  );

  const contextoColab = { usuario: { idInstitucional: "00000252115", rol: "colaborador" } };
  await assert.rejects(
    () =>
      modulo.crearPreparatoriaCasoUso.ejecutar(
        { alias: "Prepa No Autorizada", nombreCompleto: "Prepa No Autorizada" },
        contextoColab
      ),
    (err) => err instanceof ErrorConocimiento && err.status === 403 && err.codigo === "SIN_PERMISO"
  );
  await assert.rejects(
    () => modulo.eliminarPreparatoriaCasoUso.ejecutar("prep-cbtis-37", contextoColab),
    (err) => err instanceof ErrorConocimiento && err.status === 403 && err.codigo === "SIN_PERMISO"
  );
});

// =============================================================================
// 2. Tipos de documento, búsqueda, paginación y ordenamiento
// =============================================================================

test("[EQ-149] GET /tipos-documento y GET /preparatorias con búsqueda sin acentos, paginación y ordenamiento", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(puerto);

    // Catálogo fijo de tipos de documento (incluye alias /api/conocimiento)
    const respTipos = await fetch(`${baseUrl}/api/conocimiento/tipos-documento`, {
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(respTipos.status, 200);
    const dataTipos = await respTipos.json();
    assert.equal(dataTipos.tiposDocumento.length, 2);
    assert.deepEqual(
      dataTipos.tiposDocumento.map((t) => t.id),
      ["constancia-calificaciones", "certificado"]
    );

    // Paginación completa de las 12 preparatorias semilla (5 + 5 + 2)
    const p1 = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias?pagina=1&tamano=5`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    const p2 = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias?pagina=2&tamano=5`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    const p3 = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias?pagina=3&limit=5`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();

    assert.equal(p1.total, 12);
    assert.equal(p1.totalPaginas, 3);
    assert.equal(p1.preparatorias.length, 5);
    assert.equal(p2.preparatorias.length, 5);
    assert.equal(p3.preparatorias.length, 2);
    assert.equal(p1.tiposDocumento.length, 2);

    const idsUnicos = new Set([
      ...p1.preparatorias.map((p) => p.id),
      ...p2.preparatorias.map((p) => p.id),
      ...p3.preparatorias.map((p) => p.id),
    ]);
    assert.equal(idsUnicos.size, 12);

    // Búsqueda insensible a acentos y mayúsculas por alias, nombre, CCT y dirección
    const porAlias = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias?busqueda=obregon`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    assert.ok(porAlias.preparatorias.some((p) => p.alias === "COBACH Obregón 1"));
    assert.ok(porAlias.preparatorias.some((p) => p.alias === "Bachilleres de Sonora Plantel Obregón"));

    const porCct = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias?busqueda=26dct0037g`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    assert.equal(porCct.total, 1);
    assert.equal(porCct.preparatorias[0].alias, "CBTIS 37");
    assert.equal(porCct.preparatorias[0].numeroAspirantes, 17);
    assert.equal(porCct.preparatorias[0].totalDocumentos, 1);
    assert.equal(porCct.preparatorias[0].totalTramites, 1);

    const porDireccion = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias?busqueda=navojoa`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    assert.equal(porDireccion.total, 1);
    assert.equal(porDireccion.preparatorias[0].alias, "CONALEP Navojoa");

    // Ordenamiento por numeroAspirantes DESC
    const porAspirantes = await (
      await fetch(
        `${baseUrl}/api/v1/conocimiento/preparatorias?ordenarPor=numeroAspirantes&ordenDireccion=DESC&tamano=3`,
        { headers: { Cookie: cookieAdmin } }
      )
    ).json();
    assert.equal(porAspirantes.preparatorias[0].alias, "COBACH Guaymas");
    assert.equal(porAspirantes.preparatorias[0].numeroAspirantes, 20);
    assert.ok(
      porAspirantes.preparatorias[0].numeroAspirantes >=
        porAspirantes.preparatorias[1].numeroAspirantes
    );

    // Parámetro inválido -> 400 PARAMETRO_INVALIDO
    const respInvalido = await fetch(
      `${baseUrl}/api/v1/conocimiento/preparatorias?pagina=0`,
      { headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respInvalido.status, 400);
    assert.equal((await respInvalido.json()).codigo, "PARAMETRO_INVALIDO");
  });
});

// =============================================================================
// 3. CA-146-02 y CA-146-03: Alta sin CCT, formato de CCT y duplicados
// =============================================================================

test("[EQ-149] CA-146-02 y CA-146-03: alta sin CCT (201), rechazo CCT mal formada (400), CCT duplicada normalizada (409) y alias duplicado (409)", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(puerto);

    // Alta sin CCT -> 201
    const respSinCct = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Preparatoria Nueva Sin CCT",
        nombreCompleto: "Preparatoria Nueva Sin Clave de Centro de Trabajo",
        cct: null,
        direccion: "Ciudad Obregón, Sonora",
      }),
    });
    assert.equal(respSinCct.status, 201);
    const creada = (await respSinCct.json()).preparatoria;
    assert.equal(creada.cct, null);
    assert.equal(creada.numeroAspirantes, 0);

    // Segunda preparatoria sin CCT también permitida -> 201
    const respSinCct2 = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Otra Prepa Sin CCT",
        nombreCompleto: "Otra Preparatoria Sin CCT",
        cct: "   ",
      }),
    });
    assert.equal(respSinCct2.status, 201);

    // CCT mal formada -> 400 DATOS_INVALIDOS con mapa `errores`
    const respMalaCct = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Prepa CCT Invalida",
        nombreCompleto: "Preparatoria con CCT Inválida",
        cct: "123-NO-VALIDA",
      }),
    });
    assert.equal(respMalaCct.status, 400);
    const errMalaCct = await respMalaCct.json();
    assert.equal(errMalaCct.codigo, "DATOS_INVALIDOS");
    assert.ok(errMalaCct.errores?.cct);

    // CCT duplicada normalizada (espacios + minúsculas) -> 409 CCT_DUPLICADA
    const respDupCct = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Prepa CCT Duplicada",
        nombreCompleto: "Preparatoria con CCT Duplicada",
        cct: "  26dct0037g ",
      }),
    });
    assert.equal(respDupCct.status, 409);
    const errDupCct = await respDupCct.json();
    assert.equal(errDupCct.codigo, "CCT_DUPLICADA");

    // Alias duplicado (sin acentos y minúsculas) -> 409 PREPARATORIA_DUPLICADA
    const respDupAlias = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "cobach obregon 1",
        nombreCompleto: "Intento de duplicado por alias",
      }),
    });
    assert.equal(respDupAlias.status, 409);
    assert.equal((await respDupAlias.json()).codigo, "PREPARATORIA_DUPLICADA");
  });
});

// =============================================================================
// 4. CA-146-04 y CA-146-05: Catálogo común fijo e instrucciones particulares
// =============================================================================

test("[EQ-149] CA-146-04 y CA-146-05: instrucciones particulares distintas para dos planteles y rechazo de tipo de documento inventado", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(puerto);

    const crearPlantel = async (alias, cct, instrucciones) => {
      const resp = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
        method: "POST",
        headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
        body: JSON.stringify({
          alias,
          nombreCompleto: `Plantel ${alias}`,
          cct,
          documentos: [
            {
              tipoDocumentoId: "constancia-calificaciones",
              instrucciones,
              areaResponsable: `Control Escolar ${alias}`,
            },
          ],
        }),
      });
      assert.equal(resp.status, 201);
      return (await resp.json()).preparatoria;
    };

    const pA = await crearPlantel("Prepa Alfa", "26ECB0801A", "Solicitar en ventanilla Norte.");
    const pB = await crearPlantel("Prepa Beta", "26ECB0802B", "Tramitar en línea desde el portal Beta.");

    const detA = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias/${pA.id}`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    const detB = await (
      await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias/${pB.id}`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();

    assert.equal(detA.preparatoria.documentos[0].tipoDocumentoNombre, "Constancia de Calificaciones");
    assert.equal(detA.preparatoria.documentos[0].instrucciones, "Solicitar en ventanilla Norte.");
    assert.equal(detB.preparatoria.documentos[0].instrucciones, "Tramitar en línea desde el portal Beta.");

    // Tipo de documento inventado -> 400 TIPO_DOCUMENTO_INVALIDO
    const respTipoInventado = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Prepa Tipo Inventado",
        nombreCompleto: "Preparatoria Tipo Inventado",
        documentos: [
          {
            tipoDocumentoId: "carta-buena-conducta-inventada",
            instrucciones: "No debería guardarse.",
          },
        ],
      }),
    });
    assert.equal(respTipoInventado.status, 400);
    assert.equal((await respTipoInventado.json()).codigo, "TIPO_DOCUMENTO_INVALIDO");
  });
});

// =============================================================================
// 5. CA-146-06: numeroAspirantes calculado desde SIRA + reflejo en Monitoreo
// =============================================================================

test("[EQ-149] CA-146-06: ignora numeroAspirantes enviado en POST/PUT y refleja el alta inmediatamente en GET /api/monitoreo/filtros", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(puerto);
    const cookieColab = await iniciarColaborador(puerto);

    // POST con numeroAspirantes manipulado -> se ignora y devuelve 0
    const respAlta = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Prepa Reflejo Monitoreo",
        nombreCompleto: "Preparatoria de Prueba Reflejo en Monitoreo",
        cct: "26ECB0888Z",
        numeroAspirantes: 9999,
      }),
    });
    assert.equal(respAlta.status, 201);
    const alta = (await respAlta.json()).preparatoria;
    assert.equal(alta.numeroAspirantes, 0);

    // PUT sobre CBTIS 37 con numeroAspirantes manipulado -> conserva el cálculo real de SIRA (17)
    const respPut = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias/prep-cbtis-37`, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "CBTIS 37",
        nombreCompleto: "Centro de Bachillerato Tecnológico Industrial y de Servicios No. 37",
        cct: "26DCT0037G",
        numeroAspirantes: 1,
      }),
    });
    assert.equal(respPut.status, 200);
    assert.equal((await respPut.json()).preparatoria.numeroAspirantes, 17);

    // Reflejo inmediato en GET /api/monitoreo/filtros para colaborador
    const respFiltros = await fetch(`${baseUrl}/api/monitoreo/filtros`, {
      headers: { Cookie: cookieColab },
    });
    assert.equal(respFiltros.status, 200);
    const filtros = await respFiltros.json();
    assert.ok(filtros.preparatorias.includes("Prepa Reflejo Monitoreo"));
  });
});

// =============================================================================
// 6. Edición (PUT) y Eliminación (DELETE)
// =============================================================================

test("[EQ-149] PUT conserva propia CCT o limpia a null, bloquea CCT ajena y DELETE protege planteles con aspirantes", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(puerto);

    // Crear plantel nuevo sin aspirantes
    const respAlta = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Prepa Editable",
        nombreCompleto: "Preparatoria Editable Inicial",
        cct: "26ecb0555m",
        direccion: "Hermosillo, Sonora",
      }),
    });
    assert.equal(respAlta.status, 201);
    const creada = (await respAlta.json()).preparatoria;
    assert.equal(creada.cct, "26ECB0555M");

    // 1. PUT conservando su propia CCT (normalizada) -> 200
    const respMismaCct = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias/${creada.id}`, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Prepa Editable",
        nombreCompleto: "Preparatoria Editable Actualizada",
        cct: " 26ecb0555m ",
        direccion: "Ciudad Obregón, Sonora",
      }),
    });
    assert.equal(respMismaCct.status, 200);
    const editada1 = (await respMismaCct.json()).preparatoria;
    assert.equal(editada1.cct, "26ECB0555M");
    assert.equal(editada1.nombreCompleto, "Preparatoria Editable Actualizada");

    // 2. PUT limpiando CCT a null -> 200
    const respSinCct = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias/${creada.id}`, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Prepa Editable",
        nombreCompleto: "Preparatoria Editable Sin CCT",
        cct: null,
      }),
    });
    assert.equal(respSinCct.status, 200);
    assert.equal((await respSinCct.json()).preparatoria.cct, null);

    // 3. PUT intentando tomar la CCT de otro plantel (CBTIS 37) -> 409 CCT_DUPLICADA
    const respCctAjena = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias/${creada.id}`, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Prepa Editable",
        nombreCompleto: "Preparatoria Editable Conflicto",
        cct: "26DCT0037G",
      }),
    });
    assert.equal(respCctAjena.status, 409);
    assert.equal((await respCctAjena.json()).codigo, "CCT_DUPLICADA");

    // 4. PUT sobre ID inexistente -> 404 PREPARATORIA_NO_ENCONTRADA
    const respNoExiste = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias/prep-no-existe`, {
      method: "PUT",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Inexistente",
        nombreCompleto: "Preparatoria Inexistente",
      }),
    });
    assert.equal(respNoExiste.status, 404);
    assert.equal((await respNoExiste.json()).codigo, "PREPARATORIA_NO_ENCONTRADA");

    // 5. DELETE sobre preparatoria CON aspirantes (CBTIS 37 tiene 17) -> 409 PREPARATORIA_CON_ASPIRANTES
    const respDeleteBloqueado = await fetch(
      `${baseUrl}/api/v1/conocimiento/preparatorias/prep-cbtis-37`,
      { method: "DELETE", headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respDeleteBloqueado.status, 409);
    assert.equal((await respDeleteBloqueado.json()).codigo, "PREPARATORIA_CON_ASPIRANTES");

    // 6. DELETE sobre preparatoria SIN aspirantes -> 200 y luego 404 en GET
    const respDeleteOk = await fetch(
      `${baseUrl}/api/v1/conocimiento/preparatorias/${creada.id}`,
      { method: "DELETE", headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respDeleteOk.status, 200);
    assert.deepEqual(await respDeleteOk.json(), { eliminada: true, id: creada.id });

    const respGetEliminada = await fetch(
      `${baseUrl}/api/v1/conocimiento/preparatorias/${creada.id}`,
      { headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respGetEliminada.status, 404);
    assert.equal((await respGetEliminada.json()).codigo, "PREPARATORIA_NO_ENCONTRADA");
  });
});
