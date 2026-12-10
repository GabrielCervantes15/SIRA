/**
 * Pruebas unitarias, de adaptador PostgreSQL e integración HTTP para EQ-153 / HU10-8:
 * Generación de mensajes predefinidos hacia el catálogo de HU 8, sin duplicados y con regeneración.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";
import {
  PATRON_ID,
  RepositorioCatalogoPostgres,
} from "../src/modulos/mensajes-ia/index.js";
import {
  ENLACE_CATALOGO_HU8,
  generarIdMensajeHu8Documento,
  generarIdMensajeHu8Faq,
} from "../src/modulos/conocimiento/index.js";

async function iniciarSesion(baseUrl, identificador, password) {
  const r = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identificador, password }),
  });
  assert.equal(r.status, 200);
  const cookie = r.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

async function conServidor(fn) {
  const servidor = crearServidor();
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${servidor.address().port}`;
  try {
    await fn({ servidor, baseUrl });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

// =============================================================================
// 1. FAQ -> HU 8: alta, consulta ambos roles, edición sin duplicar y baja
// =============================================================================

test("[EQ-153] FAQ: alta genera mensaje RESPUESTA en HU 8, edición actualiza sin duplicar y eliminación lo desactiva", async () => {
  await conServidor(async ({ baseUrl }) => {
    const cookieAdmin = await iniciarSesion(baseUrl, "00000100001", "AdminPassword2026!");
    const cookieColab = await iniciarSesion(baseUrl, "00000252115", "Password123!");

    const antesResp = await (
      await fetch(`${baseUrl}/api/v1/mensajes-ia?categoria=RESPUESTA&tamano=50`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    const totalAntes = antesResp.totalCategoria;

    // 1. Alta de FAQ específica -> 201 con llaveHu8, mensajeHu8Id y resumen mensajesHu8
    const respAlta = await fetch(`${baseUrl}/api/v1/conocimiento/faq/preguntas`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        categoriaId: "cat-proceso",
        pregunta: "¿Dónde consulto la guía temática de Ingeniería en Biotecnología?",
        respuesta: "La guía temática está publicada en el portal oficial de admisiones de ITSON.",
        alcance: "ESPECIFICO",
        programaOProceso: "Ingeniería en Biotecnología",
      }),
    });
    assert.equal(respAlta.status, 201);
    const cuerpoAlta = await respAlta.json();
    const faqCreada = cuerpoAlta.pregunta;
    assert.ok(faqCreada.mensajeHu8Id && PATRON_ID.test(faqCreada.mensajeHu8Id));
    assert.ok(faqCreada.llaveHu8?.includes("Ingeniería en Biotecnología"));
    assert.deepEqual(cuerpoAlta.mensajesHu8, {
      creados: 1,
      actualizados: 0,
      desactivados: 0,
      ids: [faqCreada.mensajeHu8Id],
      enlaceCatalogo: ENLACE_CATALOGO_HU8,
    });

    // 2. Visible en solo lectura en /api/v1/mensajes-ia para Administrador y Colaborador
    for (const cookie of [cookieAdmin, cookieColab]) {
      const lista = await (
        await fetch(`${baseUrl}/api/v1/mensajes-ia?categoria=RESPUESTA&tamano=50`, {
          headers: { Cookie: cookie },
        })
      ).json();
      assert.equal(lista.totalCategoria, totalAntes + 1);
      assert.ok(lista.datos.some((m) => m.id === faqCreada.mensajeHu8Id));

      const det = await fetch(`${baseUrl}/api/v1/mensajes-ia/${faqCreada.mensajeHu8Id}`, {
        headers: { Cookie: cookie },
      });
      assert.equal(det.status, 200);
      const { mensaje } = await det.json();
      assert.equal(mensaje.categoria, "RESPUESTA");
      assert.equal(mensaje.disparador, "RESPUESTA");
      assert.equal(mensaje.soloLectura, true);
      assert.equal(mensaje.pregunta, faqCreada.pregunta);
      assert.equal(mensaje.mensaje, faqCreada.respuesta);
      assert.ok(mensaje.llaves.some((l) => l.tipo === "Programa o proceso" && l.valor === "Ingeniería en Biotecnología"));
    }

    // 3. Edición de la misma FAQ actualiza el mismo id sin duplicar registros
    const respEdicion = await fetch(
      `${baseUrl}/api/v1/conocimiento/faq/preguntas/${faqCreada.id}`,
      {
        method: "PUT",
        headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
        body: JSON.stringify({
          respuesta: "Descarga la guía actualizada desde Mi Admisión sección Guías 2027.",
        }),
      }
    );
    assert.equal(respEdicion.status, 200);
    const cuerpoEdicion = await respEdicion.json();
    assert.equal(cuerpoEdicion.pregunta.mensajeHu8Id, faqCreada.mensajeHu8Id);
    assert.equal(cuerpoEdicion.mensajesHu8.creados, 0);
    assert.equal(cuerpoEdicion.mensajesHu8.actualizados, 1);

    const listaTrasEditar = await (
      await fetch(`${baseUrl}/api/v1/mensajes-ia?categoria=RESPUESTA&tamano=50`, {
        headers: { Cookie: cookieColab },
      })
    ).json();
    assert.equal(listaTrasEditar.totalCategoria, totalAntes + 1);
    const idsCoincidentes = listaTrasEditar.datos.filter((m) => m.id === faqCreada.mensajeHu8Id);
    assert.equal(idsCoincidentes.length, 1);
    assert.equal(
      idsCoincidentes[0].mensaje,
      "Descarga la guía actualizada desde Mi Admisión sección Guías 2027."
    );

    // 4. Eliminación de la FAQ desactiva su mensaje en HU 8 (404 en detalle y ausente en lista)
    const respDel = await fetch(
      `${baseUrl}/api/v1/conocimiento/faq/preguntas/${faqCreada.id}`,
      { method: "DELETE", headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respDel.status, 200);

    const listaTrasBorrar = await (
      await fetch(`${baseUrl}/api/v1/mensajes-ia?categoria=RESPUESTA&tamano=50`, {
        headers: { Cookie: cookieColab },
      })
    ).json();
    assert.equal(listaTrasBorrar.totalCategoria, totalAntes);
    assert.equal(listaTrasBorrar.datos.some((m) => m.id === faqCreada.mensajeHu8Id), false);

    const detDesactivado = await fetch(
      `${baseUrl}/api/v1/mensajes-ia/${faqCreada.mensajeHu8Id}`,
      { headers: { Cookie: cookieColab } }
    );
    assert.equal(detDesactivado.status, 404);
  });
});

// =============================================================================
// 2. Documentos de preparatoria -> HU 8: alta, edición, retiro y baja de plantel
// =============================================================================

test("[EQ-153] Preparatorias: documentos con instrucciones crean, actualizan y desactivan mensajes RESPUESTA en HU 8", async () => {
  await conServidor(async ({ baseUrl }) => {
    const cookieAdmin = await iniciarSesion(baseUrl, "00000100001", "AdminPassword2026!");
    const cookieColab = await iniciarSesion(baseUrl, "00000252115", "Password123!");

    // 1. Alta de preparatoria con 2 documentos (incluyendo horario de ventanilla 08:00 a 14:00)
    const respAlta = await fetch(`${baseUrl}/api/v1/conocimiento/preparatorias`, {
      method: "POST",
      headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
      body: JSON.stringify({
        alias: "Plantel Sincronizado HU8",
        nombreCompleto: "Preparatoria Sincronizada con Catálogo HU8",
        cct: "26ECB0712K",
        documentos: [
          {
            tipoDocumentoId: "constancia-calificaciones",
            instrucciones: "Acudir a ventanilla escolar de 08:00 a 14:00 con credencial vigente.",
            areaResponsable: "Servicios Escolares",
          },
          {
            tipoDocumentoId: "certificado",
            instrucciones: "Descargar certificado electrónico desde el portal estatal.",
          },
        ],
      }),
    });
    assert.equal(respAlta.status, 201);
    const { preparatoria, mensajesHu8: resumenAlta } = await respAlta.json();
    assert.equal(resumenAlta.creados, 2);
    assert.equal(resumenAlta.ids.length, 2);

    const idMsgConstancia = generarIdMensajeHu8Documento(preparatoria.id, "constancia-calificaciones");
    const idMsgCertificado = generarIdMensajeHu8Documento(preparatoria.id, "certificado");

    const detConstancia = await (
      await fetch(`${baseUrl}/api/v1/mensajes-ia/${idMsgConstancia}`, {
        headers: { Cookie: cookieColab },
      })
    ).json();
    assert.match(detConstancia.mensaje.mensaje, /08:00 a 14:00/);
    assert.deepEqual(detConstancia.mensaje.llaves, [
      { tipo: "Preparatoria", valor: "Plantel Sincronizado HU8" },
      { tipo: "Documento", valor: "Constancia de Calificaciones" },
    ]);

    // 2. Edición actualizando constancia y retirando certificado -> 1 actualizado, 1 desactivado
    const respPut = await fetch(
      `${baseUrl}/api/v1/conocimiento/preparatorias/${preparatoria.id}`,
      {
        method: "PUT",
        headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
        body: JSON.stringify({
          alias: "Plantel Sincronizado HU8",
          nombreCompleto: "Preparatoria Sincronizada con Catálogo HU8",
          cct: "26ECB0712K",
          documentos: [
            {
              tipoDocumentoId: "constancia-calificaciones",
              instrucciones: "Solicitar constancia actualizada en el módulo digital del plantel.",
            },
          ],
        }),
      }
    );
    assert.equal(respPut.status, 200);
    const { mensajesHu8: resumenPut } = await respPut.json();
    assert.equal(resumenPut.creados, 0);
    assert.equal(resumenPut.actualizados, 1);
    assert.equal(resumenPut.desactivados, 1);

    assert.equal(
      (await fetch(`${baseUrl}/api/v1/mensajes-ia/${idMsgCertificado}`, { headers: { Cookie: cookieColab } })).status,
      404
    );
    const detActualizado = await (
      await fetch(`${baseUrl}/api/v1/mensajes-ia/${idMsgConstancia}`, { headers: { Cookie: cookieColab } })
    ).json();
    assert.match(detActualizado.mensaje.mensaje, /módulo digital/);

    // 3. Eliminar preparatoria sin aspirantes desactiva los mensajes restantes
    const respDel = await fetch(
      `${baseUrl}/api/v1/conocimiento/preparatorias/${preparatoria.id}`,
      { method: "DELETE", headers: { Cookie: cookieAdmin } }
    );
    assert.equal(respDel.status, 200);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/mensajes-ia/${idMsgConstancia}`, { headers: { Cookie: cookieColab } })).status,
      404
    );
  });
});

// =============================================================================
// 3. Regeneración completa idempotente y autorización + solo lectura en HU 8
// =============================================================================

test("[EQ-153] POST /mensajes-hu8/regenerar exige administrador (401/403), es 100% idempotente y HU 8 sigue respondiendo 405 en escritura", async () => {
  await conServidor(async ({ baseUrl }) => {
    // 401 sin sesión
    const rAnon = await fetch(`${baseUrl}/api/v1/conocimiento/mensajes-hu8/regenerar`, {
      method: "POST",
    });
    assert.equal(rAnon.status, 401);

    // 403 colaborador
    const cookieColab = await iniciarSesion(baseUrl, "00000252115", "Password123!");
    const rColab = await fetch(`${baseUrl}/api/v1/conocimiento/mensajes-hu8/regenerar`, {
      method: "POST",
      headers: { Cookie: cookieColab },
    });
    assert.equal(rColab.status, 403);

    // 200 administrador: primera ejecución sincroniza todo
    const cookieAdmin = await iniciarSesion(baseUrl, "00000100001", "AdminPassword2026!");
    const r1 = await fetch(`${baseUrl}/api/v1/conocimiento/mensajes-hu8/regenerar`, {
      method: "POST",
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(r1.status, 200);
    const sync1 = await r1.json();
    assert.ok(sync1.regenerados > 0);
    assert.equal(sync1.enlaceCatalogo, ENLACE_CATALOGO_HU8);

    const catalogo1 = await (
      await fetch(`${baseUrl}/api/v1/mensajes-ia?categoria=RESPUESTA&tamano=50`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();

    // Segunda ejecución consecutiva: 0 creados, mismo total exacto, cero duplicados
    const r2 = await fetch(`${baseUrl}/api/conocimiento/mensajes-hu8/regenerar`, {
      method: "POST",
      headers: { Cookie: cookieAdmin },
    });
    assert.equal(r2.status, 200);
    const sync2 = await r2.json();
    assert.equal(sync2.creados, 0);
    assert.equal(sync2.actualizados, sync1.total);
    assert.equal(sync2.total, sync1.total);

    const catalogo2 = await (
      await fetch(`${baseUrl}/api/v1/mensajes-ia?categoria=RESPUESTA&tamano=50`, {
        headers: { Cookie: cookieAdmin },
      })
    ).json();
    assert.equal(catalogo2.totalGeneral, catalogo1.totalGeneral);
    assert.equal(catalogo2.totalCategoria, catalogo1.totalCategoria);
    assert.deepEqual(
      catalogo2.datos.map((m) => m.id),
      catalogo1.datos.map((m) => m.id)
    );

    // RN-146-15: HU 8 sigue rechazando con 405 cualquier intento de escritura HTTP
    for (const [method, ruta] of [
      ["POST", "/api/v1/mensajes-ia"],
      ["PUT", "/api/v1/mensajes-ia/res-001"],
      ["DELETE", "/api/v1/mensajes-ia/res-001"],
    ]) {
      const resp = await fetch(`${baseUrl}${ruta}`, {
        method,
        headers: { Cookie: cookieAdmin, "Content-Type": "application/json" },
        body: "{}",
      });
      assert.equal(resp.status, 405, `Esperado 405 en ${method} ${ruta}`);
    }
  });
});

// =============================================================================
// 4. RepositorioCatalogoPostgres (db simulado) + IDs largos deterministas
// =============================================================================

test("[EQ-153] RepositorioCatalogoPostgres ejecuta upsert transaccional y desactivación idempotente, e IDs largos cumplen PATRON_ID", async () => {
  // IDs largos se acotan determinísticamente a <= 60 caracteres cumpliendo PATRON_ID
  const idLargo1 = generarIdMensajeHu8Documento(
    "prep-nombre-extremadamente-largo-de-plantel-sonora-campus-norte-sur",
    "constancia-calificaciones-con-promedio-general-certificado"
  );
  const idLargo2 = generarIdMensajeHu8Documento(
    "prep-nombre-extremadamente-largo-de-plantel-sonora-campus-norte-sur",
    "constancia-calificaciones-con-promedio-general-certificado"
  );
  assert.equal(idLargo1, idLargo2);
  assert.ok(idLargo1.length <= 60);
  assert.ok(PATRON_ID.test(idLargo1));

  const idFaqEstable = generarIdMensajeHu8Faq({ id: "faq-001", mensajeHu8Id: "res-001" });
  assert.equal(idFaqEstable, "res-001");

  // Pool PostgreSQL simulado
  const sqls = [];
  let existeEnBd = false;
  let liberaciones = 0;

  const clienteSimulado = {
    async query(sql, params) {
      sqls.push({ sql: sql.trim(), params });
      if (sql.includes("SELECT id, orden FROM mensajes.catalogo_mensaje")) {
        return existeEnBd ? { rows: [{ id: "hu10-faq-demo", orden: 15 }] } : { rows: [] };
      }
      if (sql.includes("MAX(orden)")) {
        return { rows: [{ siguiente: 15 }] };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {
      liberaciones += 1;
    },
  };

  let filasActivas = 1;
  const poolSimulado = {
    async connect() {
      return clienteSimulado;
    },
    async query(sql, params) {
      sqls.push({ sql: sql.trim(), params });
      const rowCount = filasActivas;
      filasActivas = 0;
      return { rows: [], rowCount };
    },
  };

  const repoPg = new RepositorioCatalogoPostgres({ db: poolSimulado });

  const entrada = {
    id: "hu10-faq-demo",
    nombre: "¿Dónde entrego documentos?",
    grupo: "Sobre los documentos",
    pregunta: "¿Dónde entrego documentos?",
    texto: "En Registro Escolar de tu campus con {aspirante}.",
    llaves: [{ tipo: "FAQ", valor: "¿Dónde entrego documentos?" }],
    reglas: ["Categoría: Sobre los documentos."],
  };

  // Primera vez -> CREADO con orden 15 y transacción BEGIN..COMMIT
  const creado = await repoPg.guardarMensajeGenerado(entrada);
  assert.equal(creado.accion, "CREADO");
  assert.equal(creado.mensaje.orden, 15);
  assert.deepEqual(creado.mensaje.variables, ["aspirante"]);
  assert.equal(sqls[0].sql, "BEGIN");
  assert.equal(sqls.at(-1).sql, "COMMIT");
  assert.ok(sqls.some((s) => s.sql.includes("ON CONFLICT (id) DO UPDATE")));
  assert.ok(sqls.some((s) => s.sql.includes("INSERT INTO mensajes.catalogo_variable")));
  assert.ok(sqls.some((s) => s.sql.includes("INSERT INTO mensajes.catalogo_llave")));
  assert.ok(sqls.some((s) => s.sql.includes("INSERT INTO mensajes.catalogo_regla")));
  assert.equal(liberaciones, 1);

  // Segunda vez -> ACTUALIZADO conservando orden 15
  existeEnBd = true;
  sqls.length = 0;
  const actualizado = await repoPg.guardarMensajeGenerado({
    ...entrada,
    texto: "Texto actualizado sin variables.",
  });
  assert.equal(actualizado.accion, "ACTUALIZADO");
  assert.equal(actualizado.mensaje.orden, 15);
  assert.deepEqual(actualizado.mensaje.variables, []);
  assert.equal(liberaciones, 2);

  // Desactivación idempotente: primera vez DESACTIVADO, segunda OMITIDO
  const des1 = await repoPg.desactivarMensajeGenerado("hu10-faq-demo");
  const des2 = await repoPg.desactivarMensajeGenerado("hu10-faq-demo");
  assert.equal(des1.accion, "DESACTIVADO");
  assert.equal(des2.accion, "OMITIDO");
});
