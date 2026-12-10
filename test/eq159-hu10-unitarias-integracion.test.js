/**
 * Pruebas unitarias y de integración de HU 10 (EQ-159 / HU10-14):
 *   Bloque 1: Validaciones de dominio y frontend (`validaciones-conocimiento.js` + `frontend/conocimiento/validaciones.js`).
 *   Bloque 2: Generación de mensajes predefinidos hacia el catálogo de HU 8 (`EQ-153`).
 *   Bloque 3: Autorización, control de acceso y seguridad (`CA-146-13` / `HU10-C06`).
 *   Bloque 4: Consulta del bot en unitarias e integración en vivo HU 10 ↔ HU 4 (`EQ-154` / `HU4-11`).
 *   Bloque 5: Transacciones (memoria y PostgreSQL simulado), baja protegida y unificación con Monitoreo.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearServidor } from "../src/servidor.js";
import { crearRelojControlable } from "../src/compartido/tiempo/reloj.js";
import { PATRON_ID } from "../src/modulos/mensajes-ia/index.js";
import { EVENTO_CONTINGENCIA_BOT, TEXTOS_BOT } from "../src/modulos/chat/index.js";
import {
  ALGORITMO_PUNTUACION_FAQ,
  ConsultarFaqBotCasoUso,
  ENLACE_CATALOGO_HU8,
  ErrorConocimiento,
  PATRON_ID_HU8,
  RepositorioConocimientoPostgres,
  TAMANO_MAXIMO_LOGO_BYTES,
  UMBRAL_COINCIDENCIA_FAQ_PREDETERMINADO,
  construirIdEstableHu8,
  construirMensajeHu8DesdeDocumento,
  construirMensajeHu8DesdeFaq,
  detectarTipoImagenPorMagicBytes,
  generarIdMensajeHu8Documento,
  generarIdMensajeHu8Faq,
  generarLlaveHu8Faq,
  normalizarCct,
  puntuarCoincidenciaFaq,
  tokenizarPreguntaFaq,
  validarCategoriaFaq,
  validarCct,
  validarDocumentoPreparatoria,
  validarImagenLogo,
  validarPreguntaFaq,
  validarPreparatoria,
  validarTramitePreparatoria,
  verificarAdministrador,
} from "../src/modulos/conocimiento/index.js";
import { validarDocumentosParaPreparatoria } from "../src/modulos/conocimiento/aplicacion/crear-preparatoria.caso-uso.js";
import {
  TAMANO_MAXIMO_LOGO_BYTES as TAMANO_MAX_FRONTEND,
  formatearAvisoMensajesHu8,
  moverTramiteEnLista,
  puedeEliminarCategoriaCliente,
  puedeEliminarPreguntaCliente,
  sanitizarEnlaceCatalogoHu8,
  validarArchivoLogoCliente,
  validarCategoriaFaqCliente,
  validarCctCliente,
  validarDocumentosPreparatoriaCliente,
  validarFormularioPreparatoria,
  validarPreguntaFaqCliente,
  validarTramitesPreparatoriaCliente,
} from "../frontend/conocimiento/validaciones.js";

const BUFFER_PNG_VALIDO = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const BUFFER_JPEG_VALIDO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const BUFFER_WEBP_VALIDO = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
]);

async function conServidor(opciones, fn) {
  let opcionesReales = opciones;
  let callback = fn;
  if (typeof opciones === "function") {
    callback = opciones;
    opcionesReales = {};
  }

  const directorioLogos = mkdtempSync(path.join(tmpdir(), "sira-eq159-logos-"));
  const servidor = crearServidor({
    directorioLogos,
    ...opcionesReales,
  });

  await new Promise((resolve, reject) => {
    servidor.once("error", reject);
    servidor.listen(0, "127.0.0.1", resolve);
  });

  const puerto = servidor.address().port;
  const baseUrl = `http://127.0.0.1:${puerto}`;

  try {
    await callback({ servidor, puerto, baseUrl, directorioLogos });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
    rmSync(directorioLogos, { recursive: true, force: true });
  }
}

async function iniciarSesion(baseUrl, identificador, password) {
  const resp = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identificador, password }),
  });
  assert.equal(resp.status, 200);
  const cookie = resp.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

const iniciarAdmin = (baseUrl) =>
  iniciarSesion(baseUrl, "00000100001", "AdminPassword2026!");

const iniciarColaborador = (baseUrl) =>
  iniciarSesion(baseUrl, "00000252115", "Password123!");

async function peticionJson(baseUrl, ruta, { method = "GET", cookie, body, headers = {} } = {}) {
  const resp = await fetch(`${baseUrl}${ruta}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
  const texto = await resp.text();
  let json = null;
  try {
    json = JSON.parse(texto);
  } catch {
    json = null;
  }
  return { status: resp.status, headers: resp.headers, texto, json };
}

// =============================================================================
// BLOQUE 1 — Pruebas Unitarias Exhaustivas de Validaciones (Dominio + Frontend)
// =============================================================================

test("[EQ-159][B1] CCT y Preparatorias: normalización, opcionalidad y fronteras de longitud", () => {
  for (const vacia of [null, undefined, "", "   ", "\t\n"]) {
    assert.equal(normalizarCct(vacia), null);
    assert.equal(validarCct(vacia), null);
  }

  assert.equal(normalizarCct(" 26dct0037g "), "26DCT0037G");
  assert.equal(validarCct(" 26dct0037g "), "26DCT0037G");

  for (const invalida of ["26DCT0037", "26DCT0037GG", "AADCT0037G", "261230037G", "26DCT@037G"]) {
    assert.throws(
      () => validarCct(invalida),
      (err) => err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "CCT_INVALIDA"
    );
  }

  assert.throws(
    () => validarPreparatoria({ alias: "   ", nombreCompleto: "Preparatoria Válida" }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.alias)
  );
  assert.throws(
    () => validarPreparatoria({ alias: "A".repeat(121), nombreCompleto: "Preparatoria Válida" }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.alias)
  );
  assert.throws(
    () => validarPreparatoria({ alias: "Alias OK", nombreCompleto: "   " }),
    (err) =>
      err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.nombreCompleto)
  );
  assert.throws(
    () => validarPreparatoria({ alias: "Alias OK", nombreCompleto: "N".repeat(221) }),
    (err) =>
      err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.nombreCompleto)
  );

  const frontera = validarPreparatoria({
    alias: "A".repeat(120),
    nombreCompleto: "N".repeat(220),
    cct: " 26ebh0012k ",
  });
  assert.equal(frontera.alias.length, 120);
  assert.equal(frontera.nombreCompleto.length, 220);
  assert.equal(frontera.cct, "26EBH0012K");
});

test("[EQ-159][B1] Documentos y Trámites: catálogo fijo, campos obligatorios y fronteras de orden", () => {
  assert.throws(
    () => validarDocumentoPreparatoria({ tipoDocumentoId: "   ", instrucciones: "Acudir a caja" }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "DOCUMENTO_INVALIDO"
  );
  assert.throws(
    () => validarDocumentoPreparatoria({ tipoDocumentoId: "certificado", instrucciones: "   " }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "DOCUMENTO_INVALIDO"
  );
  assert.throws(
    () =>
      validarDocumentosParaPreparatoria(
        [{ tipoDocumentoId: "inventado", instrucciones: "Texto válido" }],
        [{ id: "constancia-calificaciones", nombre: "Constancia de Calificaciones" }, { id: "certificado", nombre: "Certificado" }]
      ),
    (err) =>
      err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "TIPO_DOCUMENTO_INVALIDO"
  );

  assert.throws(
    () => validarTramitePreparatoria({ nombre: "  ", descripcion: "Desc", orden: 1 }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "TRAMITE_INVALIDO"
  );
  assert.throws(
    () => validarTramitePreparatoria({ nombre: "T".repeat(151), descripcion: "Desc", orden: 1 }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.nombre)
  );
  assert.throws(
    () => validarTramitePreparatoria({ nombre: "Constancia", descripcion: "  ", orden: 1 }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.descripcion)
  );
  for (const ordenInvalido of [-1, 0, 1.5, "abc"]) {
    assert.throws(
      () => validarTramitePreparatoria({ nombre: "Constancia", descripcion: "Desc", orden: ordenInvalido }),
      (err) => err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.orden)
    );
  }

  const tramiteFrontera = validarTramitePreparatoria({
    nombre: "T".repeat(150),
    descripcion: "Solicitar en ventanilla escolar.",
    orden: 1,
  });
  assert.equal(tramiteFrontera.nombre.length, 150);
  assert.equal(tramiteFrontera.orden, 1);
});

test("[EQ-159][B1] Logos: magic bytes PNG/JPEG/WebP, falsificados, vacío y frontera exacta de 1 MB", () => {
  assert.equal(detectarTipoImagenPorMagicBytes(BUFFER_PNG_VALIDO), "image/png");
  assert.equal(detectarTipoImagenPorMagicBytes(BUFFER_JPEG_VALIDO), "image/jpeg");
  assert.equal(detectarTipoImagenPorMagicBytes(BUFFER_WEBP_VALIDO), "image/webp");

  for (const falso of [
    Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>", "utf8"),
    Buffer.from("<html><body>xss</body></html>", "utf8"),
    Buffer.from("MZ\x90\x00\x03\x00\x00\x00", "latin1"),
  ]) {
    assert.equal(detectarTipoImagenPorMagicBytes(falso), null);
    assert.throws(
      () => validarImagenLogo({ buffer: falso, tipoMime: "image/png" }),
      (err) =>
        err instanceof ErrorConocimiento &&
        err.status === 400 &&
        err.codigo === "ARCHIVO_NO_ES_IMAGEN_VALIDA"
    );
  }

  assert.throws(
    () => validarImagenLogo({ buffer: Buffer.alloc(0), tipoMime: "image/png" }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "LOGO_VACIO"
  );

  // Frontera exacta: 1024 * 1024 bytes válido vs 1024 * 1024 + 1 bytes rechazado con 413
  const alLimite = Buffer.concat([
    BUFFER_PNG_VALIDO,
    Buffer.alloc(TAMANO_MAXIMO_LOGO_BYTES - BUFFER_PNG_VALIDO.length, 0x00),
  ]);
  assert.equal(alLimite.length, TAMANO_MAXIMO_LOGO_BYTES);
  const validadoLimite = validarImagenLogo({ buffer: alLimite, tipoMime: "image/png" });
  assert.equal(validadoLimite.tipoMime, "image/png");
  assert.equal(validadoLimite.extension, "png");

  const excedido = Buffer.concat([alLimite, Buffer.from([0x01])]);
  assert.equal(excedido.length, TAMANO_MAXIMO_LOGO_BYTES + 1);
  assert.throws(
    () => validarImagenLogo({ buffer: excedido, tipoMime: "image/png" }),
    (err) =>
      err instanceof ErrorConocimiento &&
      err.status === 413 &&
      err.codigo === "LOGO_DEMASIADO_GRANDE"
  );
});

test("[EQ-159][B1] Categorías y Preguntas FAQ: alcance GENERAL/ESPECIFICO y validaciones obligatorias", () => {
  assert.throws(
    () => validarCategoriaFaq({ nombre: "  ", preguntas: [{ pregunta: "P", respuesta: "R" }] }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.nombre)
  );
  assert.throws(
    () => validarCategoriaFaq({ nombre: "Admisión", preguntas: [] }, { requerirPreguntas: true }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.preguntas)
  );

  assert.throws(
    () => validarPreguntaFaq({ pregunta: "", respuesta: "R" }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.pregunta)
  );
  assert.throws(
    () => validarPreguntaFaq({ pregunta: "P", respuesta: "   " }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.respuesta)
  );
  assert.throws(
    () => validarPreguntaFaq({ pregunta: "P", respuesta: "R", alcance: "PARCIAL" }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.alcance)
  );
  assert.throws(
    () => validarPreguntaFaq({ pregunta: "P", respuesta: "R", alcance: "ESPECIFICO", programaOProceso: "  " }),
    (err) =>
      err instanceof ErrorConocimiento && err.status === 400 && Boolean(err.errores?.programaOProceso)
  );

  const general = validarPreguntaFaq({
    pregunta: "¿Cuál es el horario de caja?",
    respuesta: "De lunes a viernes de 8:00 a 15:00.",
  });
  assert.equal(general.alcance, "GENERAL");
  assert.equal(general.programaOProceso, null);
});

test("[EQ-159][B1] Paridad de validaciones puras de frontend (conocimiento/validaciones.js)", () => {
  assert.equal(TAMANO_MAX_FRONTEND, TAMANO_MAXIMO_LOGO_BYTES);
  assert.deepEqual(validarCctCliente(" 26dct 0037g "), {
    valida: true,
    normalizada: "26DCT0037G",
    mensaje: "",
  });
  assert.equal(validarCctCliente("INVALIDA").valida, false);

  assert.equal(validarArchivoLogoCliente({ type: "image/webp", size: TAMANO_MAX_FRONTEND }).valido, true);
  assert.equal(validarArchivoLogoCliente({ type: "image/png", size: TAMANO_MAX_FRONTEND + 1 }).codigo, "LOGO_DEMASIADO_GRANDE");
  assert.equal(validarArchivoLogoCliente({ type: "image/svg+xml", size: 512 }).codigo, "TIPO_NO_PERMITIDO");

  const formOk = validarFormularioPreparatoria({
    alias: "CBTA 36",
    nombreCompleto: "Centro de Bachillerato Tecnológico Agropecuario 36",
    cct: "26dta0036x",
  });
  assert.equal(formOk.valido, true);
  assert.equal(formOk.datos.cct, "26DTA0036X");

  const docRes = validarDocumentosPreparatoriaCliente(
    [{ tipoDocumentoId: "inexistente", instrucciones: "Paso 1" }],
    [{ id: "certificado", nombre: "Certificado" }]
  );
  assert.equal(docRes.valido, false);

  const tramRes = validarTramitesPreparatoriaCliente([
    { nombre: "Constancia Escolar", descripcion: "Paso 1" },
    { nombre: "constáncia escolar", descripcion: "Duplicado sin acentos" },
  ]);
  assert.equal(tramRes.valido, false);
  assert.equal(tramRes.codigo, "TRAMITE_DUPLICADO");

  const reordenados = moverTramiteEnLista(
    [{ nombre: "A", orden: 1 }, { nombre: "B", orden: 2 }],
    1,
    "subir"
  );
  assert.deepEqual(reordenados.map((t) => [t.nombre, t.orden]), [["B", 1], ["A", 2]]);

  assert.equal(validarPreguntaFaqCliente({
    categoriaId: "cat-1",
    pregunta: "¿Puedo revalidar?",
    respuesta: "Sí, acude a Servicios Escolares.",
    alcance: "ESPECIFICO",
    programaOProceso: "",
  }).valido, false);

  assert.equal(validarCategoriaFaqCliente({ nombre: "Inscripción", preguntas: [] }).valido, false);
  assert.equal(puedeEliminarPreguntaCliente({ id: "p1" }, [{ id: "p1" }]).permitido, false);
  assert.equal(puedeEliminarPreguntaCliente({ id: "p1" }, [{ id: "p1" }, { id: "p2" }]).permitido, true);
  assert.equal(puedeEliminarCategoriaCliente({ totalPreguntas: 1 }).permitido, false);
  assert.equal(puedeEliminarCategoriaCliente({ totalPreguntas: 0 }).permitido, true);

  assert.equal(sanitizarEnlaceCatalogoHu8("https://evil.test/phish"), ENLACE_CATALOGO_HU8);
  assert.equal(sanitizarEnlaceCatalogoHu8("javascript:alert(1)"), ENLACE_CATALOGO_HU8);
  const aviso = formatearAvisoMensajesHu8({
    creados: 1,
    actualizados: 2,
    desactivados: 1,
    enlaceCatalogo: "https://evil.test",
  });
  assert.equal(aviso.mostrar, true);
  assert.match(aviso.texto, /1 creado, 2 actualizados, 1 desactivado/);
  assert.equal(aviso.enlace, ENLACE_CATALOGO_HU8);
});

// =============================================================================
// BLOQUE 2 — Pruebas Unitarias y de Integración de Generación hacia HU 8
// =============================================================================

test("[EQ-159][B2] Generador HU 8: IDs deterministas <= 60 chars, acentos, caracteres especiales y llaves", () => {
  const largoConAcentos = "Categoría Muy Larga Con Acentos Ñandú y Símbolos !@#$$%^&*() ".repeat(4);
  const idA = construirIdEstableHu8("hu10-faq", largoConAcentos, "semilla-unica-1");
  const idB = construirIdEstableHu8("hu10-faq", largoConAcentos, "semilla-unica-1");
  assert.equal(idA, idB);
  assert.ok(idA.length <= 60);
  assert.match(idA, PATRON_ID_HU8);
  assert.match(idA, PATRON_ID);

  const idDoc = generarIdMensajeHu8Documento(
    "prep-nombre-de-preparatoria-extremadamente-largo-con-acentos",
    "constancia-calificaciones"
  );
  assert.match(idDoc, PATRON_ID_HU8);
  assert.equal(
    idDoc,
    generarIdMensajeHu8Documento(
      "prep-nombre-de-preparatoria-extremadamente-largo-con-acentos",
      "constancia-calificaciones"
    )
  );

  const faqEsp = {
    id: "faq-ing-soft-999",
    pregunta: "¿Cuál es la fecha del examen de ubicación para Ingeniería en Software?",
    respuesta: "Se realiza el viernes 15 de mayo en el edificio AV-1.",
    alcance: "ESPECIFICO",
    programaOProceso: "Ingeniería en Software",
  };
  const llaveEsp = generarLlaveHu8Faq(faqEsp);
  assert.match(llaveEsp, /^FAQ \[Ingeniería en Software\]:/);

  const generadoFaq = construirMensajeHu8DesdeFaq(faqEsp, { categoriaNombre: "Exámenes" });
  assert.match(generadoFaq.id, PATRON_ID_HU8);
  assert.equal(generadoFaq.mensajeCatalogo.categoria, "RESPUESTA");
  assert.equal(generadoFaq.mensajeCatalogo.disparador, "RESPUESTA");
  assert.equal(generadoFaq.mensajeCatalogo.requierePlantillaMeta, false);
  assert.equal(generadoFaq.mensajeCatalogo.llaves.some((l) => l.tipo === "Programa o proceso"), true);

  const faqGen = {
    id: "faq-gen-001",
    pregunta: "¿Dónde descargo mi recibo?",
    respuesta: "En el portal de pagos ITSON.",
    alcance: "GENERAL",
    programaOProceso: null,
  };
  const idFaqGen = generarIdMensajeHu8Faq(faqGen);
  assert.match(idFaqGen, PATRON_ID_HU8);
  const msgGen = construirMensajeHu8DesdeFaq(faqGen, { categoriaNombre: "Pagos" });
  assert.equal(msgGen.mensajeCatalogo.llaves.some((l) => l.tipo === "Programa o proceso"), false);

  const msgDoc = construirMensajeHu8DesdeDocumento(
    { id: "prep-demo", alias: "CBTIS 99" },
    {
      tipoDocumentoId: "certificado",
      instrucciones: "Acudir a Control Escolar con identificación.",
      areaResponsable: "Control Escolar",
    },
    { tipoDocumentoNombre: "Certificado" }
  );
  assert.equal(msgDoc.mensajeCatalogo.categoria, "RESPUESTA");
  assert.equal(msgDoc.mensajeCatalogo.disparador, "RESPUESTA");
  assert.equal(msgDoc.mensajeCatalogo.requierePlantillaMeta, false);
  assert.deepEqual(msgDoc.mensajeCatalogo.llaves, [
    { tipo: "Preparatoria", valor: "CBTIS 99" },
    { tipo: "Documento", valor: "Certificado" },
  ]);
});

test("[EQ-159][B2] Integración Conocimiento ↔ Catálogo HU 8: CRUD FAQ/Preparatoria, regenerar y 405 en /mensajes-ia", async () => {
  await conServidor(async ({ baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(baseUrl);
    const cookieColab = await iniciarColaborador(baseUrl);

    // 1. Crear categoría con 2 preguntas -> mensajesHu8.creados === 2 y visible en HU 8 para ambos roles
    const altaCat = await peticionJson(baseUrl, "/api/v1/conocimiento/faq/categorias", {
      method: "POST",
      cookie: cookieAdmin,
      body: {
        nombre: "Becas EQ-159",
        preguntas: [
          {
            pregunta: "¿Cuándo abre la convocatoria de beca académica?",
            respuesta: "En agosto de cada ciclo escolar.",
            alcance: "GENERAL",
          },
          {
            pregunta: "¿Qué promedio mínimo pide la beca de excelencia?",
            respuesta: "Promedio mínimo de 9.5 sin materias reprobadas.",
            alcance: "ESPECIFICO",
            programaOProceso: "Beca de Excelencia",
          },
        ],
      },
    });
    assert.equal(altaCat.status, 201);
    assert.equal(altaCat.json.mensajesHu8.creados, 2);
    assert.equal(altaCat.json.mensajesHu8.enlaceCatalogo, ENLACE_CATALOGO_HU8);
    const [p1, p2] = altaCat.json.categoria.preguntas;

    for (const cookie of [cookieAdmin, cookieColab]) {
      const catHu8 = await peticionJson(baseUrl, "/api/v1/mensajes-ia?categoria=RESPUESTA&tamano=100", {
        cookie,
      });
      assert.equal(catHu8.status, 200);
      assert.ok(catHu8.json.datos.some((m) => m.id === p1.mensajeHu8Id));
      assert.ok(catHu8.json.datos.some((m) => m.id === p2.mensajeHu8Id));
    }

    // 2. Editar pregunta -> actualiza mismo registro sin duplicar
    const editPreg = await peticionJson(baseUrl, `/api/v1/conocimiento/faq/preguntas/${p1.id}`, {
      method: "PUT",
      cookie: cookieAdmin,
      body: {
        pregunta: "¿En qué mes abre la convocatoria de beca académica?",
        respuesta: "Abre durante los primeros días de septiembre.",
        alcance: "GENERAL",
      },
    });
    assert.equal(editPreg.status, 200);
    assert.equal(editPreg.json.mensajesHu8.actualizados, 1);
    assert.equal(editPreg.json.mensajesHu8.creados, 0);

    const listaDespuesEdit = await peticionJson(
      baseUrl,
      "/api/v1/mensajes-ia?categoria=RESPUESTA&tamano=100",
      { cookie: cookieColab }
    );
    const coincidenciasP1 = listaDespuesEdit.json.datos.filter((m) => m.id === p1.mensajeHu8Id);
    assert.equal(coincidenciasP1.length, 1);
    assert.match(coincidenciasP1[0].mensaje, /septiembre/);
    const detP1 = await peticionJson(baseUrl, `/api/v1/mensajes-ia/${p1.mensajeHu8Id}`, {
      cookie: cookieColab,
    });
    assert.equal(detP1.status, 200);
    assert.match(detP1.json.mensaje.mensaje, /septiembre/);

    // 3. Eliminar p2 (quedan >=1 en categoría) -> desactiva mensaje en HU 8
    const delPreg = await peticionJson(baseUrl, `/api/v1/conocimiento/faq/preguntas/${p2.id}`, {
      method: "DELETE",
      cookie: cookieAdmin,
    });
    assert.equal(delPreg.status, 200);
    assert.equal(delPreg.json.eliminada, true);

    const detDesactivada = await peticionJson(baseUrl, `/api/v1/mensajes-ia/${p2.mensajeHu8Id}`, {
      cookie: cookieColab,
    });
    assert.equal(detDesactivada.status, 404);

    // 4. Preparatoria con documento -> crea en HU 8; PUT sin ese documento -> lo desactiva
    const altaPrep = await peticionJson(baseUrl, "/api/v1/conocimiento/preparatorias", {
      method: "POST",
      cookie: cookieAdmin,
      body: {
        alias: "Prepa HU8 Test",
        nombreCompleto: "Preparatoria Integración HU8",
        documentos: [
          {
            tipoDocumentoId: "certificado",
            instrucciones: "Solicitar duplicado en ventanilla 2.",
          },
        ],
      },
    });
    assert.equal(altaPrep.status, 201);
    assert.equal(altaPrep.json.mensajesHu8.creados, 1);
    const docIdHu8 = altaPrep.json.mensajesHu8.ids[0];

    const quitarDoc = await peticionJson(
      baseUrl,
      `/api/v1/conocimiento/preparatorias/${altaPrep.json.preparatoria.id}`,
      {
        method: "PUT",
        cookie: cookieAdmin,
        body: {
          alias: "Prepa HU8 Test",
          nombreCompleto: "Preparatoria Integración HU8",
          documentos: [],
        },
      }
    );
    assert.equal(quitarDoc.status, 200);
    assert.equal(quitarDoc.json.mensajesHu8.desactivados, 1);
    assert.equal(
      (await peticionJson(baseUrl, `/api/v1/mensajes-ia/${docIdHu8}`, { cookie: cookieColab })).status,
      404
    );

    // 5. Regeneración completa e idempotente (1ra sincroniza, 2da no crea duplicados)
    const regen1 = await peticionJson(baseUrl, "/api/v1/conocimiento/mensajes-hu8/regenerar", {
      method: "POST",
      cookie: cookieAdmin,
    });
    assert.equal(regen1.status, 200);
    assert.ok(regen1.json.regenerados > 0);
    assert.equal(regen1.json.enlaceCatalogo, ENLACE_CATALOGO_HU8);

    const antesRegen2 = (
      await peticionJson(baseUrl, "/api/v1/mensajes-ia?categoria=RESPUESTA&tamano=100", {
        cookie: cookieAdmin,
      })
    ).json.totalCategoria;

    const regen2 = await peticionJson(baseUrl, "/api/v1/conocimiento/mensajes-hu8/regenerar", {
      method: "POST",
      cookie: cookieAdmin,
    });
    assert.equal(regen2.status, 200);
    assert.equal(regen2.json.creados, 0);

    const despuesRegen2 = (
      await peticionJson(baseUrl, "/api/v1/mensajes-ia?categoria=RESPUESTA&tamano=100", {
        cookie: cookieAdmin,
      })
    ).json.totalCategoria;
    assert.equal(despuesRegen2, antesRegen2);

    // 6. /api/v1/mensajes-ia sigue siendo estrictamente solo lectura (405)
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const rCol = await peticionJson(baseUrl, "/api/v1/mensajes-ia", {
        method,
        cookie: cookieColab,
        body: { nombre: "Intento" },
      });
      assert.equal(rCol.status, 405);

      const rAdm = await peticionJson(baseUrl, "/api/v1/mensajes-ia", {
        method,
        cookie: cookieAdmin,
        body: { nombre: "Intento" },
      });
      assert.equal(rAdm.status, 405);
    }
  });
});

// =============================================================================
// BLOQUE 3 — Matriz de Autorización y Seguridad (CA-146-13 / HU10-C06)
// =============================================================================

test("[EQ-159][B3] Matriz completa 401/403, anti-escalación, path traversal e ignorar numeroAspirantes", async () => {
  // Unitario verificarAdministrador
  assert.throws(
    () => verificarAdministrador(null),
    (err) => err instanceof ErrorConocimiento && err.status === 401 && err.codigo === "SESION_NO_VALIDA"
  );
  assert.throws(
    () => verificarAdministrador({ usuario: { rol: "colaborador" } }),
    (err) => err instanceof ErrorConocimiento && err.status === 403 && err.codigo === "SIN_PERMISO"
  );
  assert.doesNotThrow(() => verificarAdministrador({ usuario: { rol: "administrador" } }));

  await conServidor(async ({ baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(baseUrl);
    const cookieColab = await iniciarColaborador(baseUrl);

    const endpoints = [
      { method: "GET", path: "/api/v1/conocimiento/tipos-documento" },
      { method: "GET", path: "/api/conocimiento/tipos-documento" },
      { method: "GET", path: "/api/v1/conocimiento/preparatorias" },
      { method: "GET", path: "/api/conocimiento/preparatorias" },
      { method: "POST", path: "/api/v1/conocimiento/preparatorias", body: { alias: "X", nombreCompleto: "X", rol: "administrador" } },
      { method: "GET", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37" },
      { method: "PUT", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37", body: { alias: "X", nombreCompleto: "X", rol: "administrador" } },
      { method: "DELETE", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37" },
      { method: "GET", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/logo" },
      { method: "PUT", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/logo", body: { tipoMime: "image/png", contenidoBase64: BUFFER_PNG_VALIDO.toString("base64") } },
      { method: "DELETE", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/logo" },
      { method: "GET", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites" },
      { method: "POST", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites", body: { nombre: "T", descripcion: "D" } },
      { method: "PUT", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites", body: { tramites: [] } },
      { method: "PUT", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites/t-1", body: { nombre: "T", descripcion: "D" } },
      { method: "DELETE", path: "/api/v1/conocimiento/preparatorias/prep-cbtis-37/tramites/t-1" },
      { method: "GET", path: "/api/v1/conocimiento/faq/categorias" },
      { method: "GET", path: "/api/conocimiento/faq/categorias" },
      { method: "POST", path: "/api/v1/conocimiento/faq/categorias", body: { nombre: "C", preguntas: [{ pregunta: "P", respuesta: "R" }] } },
      { method: "PUT", path: "/api/v1/conocimiento/faq/categorias/cat-documentos", body: { nombre: "C" } },
      { method: "DELETE", path: "/api/v1/conocimiento/faq/categorias/cat-documentos" },
      { method: "GET", path: "/api/v1/conocimiento/faq/preguntas" },
      { method: "POST", path: "/api/v1/conocimiento/faq/preguntas", body: { categoriaId: "cat-documentos", pregunta: "P", respuesta: "R" } },
      { method: "PUT", path: "/api/v1/conocimiento/faq/preguntas/faq-001", body: { pregunta: "P", respuesta: "R" } },
      { method: "DELETE", path: "/api/v1/conocimiento/faq/preguntas/faq-001" },
      { method: "POST", path: "/api/v1/conocimiento/mensajes-hu8/regenerar" },
      { method: "GET", path: "/app/conocimiento/" },
      { method: "GET", path: "/app/conocimiento/index.html" },
      { method: "GET", path: "/app/conocimiento/preparatorias.js" },
      { method: "GET", path: "/app/conocimiento/faq.js" },
    ];

    for (const ep of endpoints) {
      const sinSesion = await peticionJson(baseUrl, ep.path, { method: ep.method, body: ep.body });
      assert.equal(sinSesion.status, 401, `Se esperaba 401 sin sesión en ${ep.method} ${ep.path}`);

      const colab = await peticionJson(baseUrl, ep.path, {
        method: ep.method,
        cookie: cookieColab,
        body: ep.body,
        headers: { "X-User-Role": "administrador" },
      });
      assert.equal(colab.status, 403, `Se esperaba 403 colaborador en ${ep.method} ${ep.path}`);
    }

    // Colaborador sí mantiene acceso 200 a sus rutas permitidas
    assert.equal(
      (await peticionJson(baseUrl, "/api/v1/mensajes-ia", { cookie: cookieColab })).status,
      200
    );
    assert.equal(
      (await peticionJson(baseUrl, "/api/monitoreo/filtros", { cookie: cookieColab })).status,
      200
    );

    // Path traversal rechazado incluso como administrador
    for (const rutaMala of [
      "/app/conocimiento/%2e%2e/%2e%2e/package.json",
      "/app/conocimiento/../../package.json",
      "/app/conocimiento/no-existe.js",
    ]) {
      const respTraversal = await peticionJson(baseUrl, rutaMala, { cookie: cookieAdmin });
      assert.ok([400, 403, 404].includes(respTraversal.status));
    }

    // `numeroAspirantes` enviado por cliente se ignora por completo (RN-146-04)
    const crearConInyeccion = await peticionJson(baseUrl, "/api/v1/conocimiento/preparatorias", {
      method: "POST",
      cookie: cookieAdmin,
      body: {
        alias: "Prepa Inyectada",
        nombreCompleto: "Preparatoria Sin Aspirantes Reales",
        numeroAspirantes: 99999,
      },
    });
    assert.equal(crearConInyeccion.status, 201);
    assert.equal(crearConInyeccion.json.preparatoria.numeroAspirantes, 0);

    const actualizarConInyeccion = await peticionJson(
      baseUrl,
      `/api/v1/conocimiento/preparatorias/${crearConInyeccion.json.preparatoria.id}`,
      {
        method: "PUT",
        cookie: cookieAdmin,
        body: {
          alias: "Prepa Inyectada",
          nombreCompleto: "Preparatoria Sin Aspirantes Reales",
          numeroAspirantes: 54321,
        },
      }
    );
    assert.equal(actualizarConInyeccion.status, 200);
    assert.equal(actualizarConInyeccion.json.preparatoria.numeroAspirantes, 0);
  });
});

// =============================================================================
// BLOQUE 4 — Consulta del Bot (Unitarias e Integración en Vivo HU 10 ↔ HU 4)
// =============================================================================

test("[EQ-159][B4] Unitarias del motor FAQ del bot: tokenización, puntuación, umbrales y empates", async () => {
  assert.deepEqual(tokenizarPreguntaFaq("¿Dónde entrego mi certificado?"), [
    "donde",
    "entreg",
    "certific",
  ]);
  assert.equal(UMBRAL_COINCIDENCIA_FAQ_PREDETERMINADO, 0.70);
  assert.ok(
    puntuarCoincidenciaFaq("¿Dónde entrego mi certificado?", "donde entregar certificado") >= 0.7
  );

  const casoUso = new ConsultarFaqBotCasoUso({
    repositorio: {
      async listarPreguntasFaq() {
        return [
          {
            id: "faq-a",
            categoriaId: "cat-1",
            pregunta: "¿Horario de ventanilla caja Campus Náinari?",
            respuesta: "Respuesta A",
            alcance: "GENERAL",
            programaOProceso: null,
          },
          {
            id: "faq-b",
            categoriaId: "cat-1",
            pregunta: "¿Horario de ventanilla caja Campus Náinari?",
            respuesta: "Respuesta B",
            alcance: "GENERAL",
            programaOProceso: null,
          },
          {
            id: "faq-c",
            categoriaId: "cat-1",
            pregunta: "¿Requisitos para constancia médica de inscripción?",
            respuesta: "Acude a servicio médico universitario.",
            alcance: "GENERAL",
            programaOProceso: null,
          },
        ];
      },
    },
    umbral: 0.75,
  });

  const insuficiente = await casoUso.ejecutar({ pregunta: "hola" });
  assert.equal(insuficiente.respuestaUtilizable, false);
  assert.equal(insuficiente.motivo, "CONSULTA_INSUFICIENTE");
  assert.equal(insuficiente.algoritmo, ALGORITMO_PUNTUACION_FAQ);

  const empate = await casoUso.ejecutar({ pregunta: "Horario de ventanilla caja Campus Náinari" });
  assert.equal(empate.respuestaUtilizable, false);
  assert.equal(empate.motivo, "COINCIDENCIA_AMBIGUA");

  const bajoUmbral = await casoUso.ejecutar({
    pregunta: "requisitos beca transporte estudiantil foraneo",
  });
  assert.equal(bajoUmbral.respuestaUtilizable, false);
  assert.equal(bajoUmbral.motivo, "UMBRAL_NO_ALCANZADO");
});

test("[EQ-159][B4] Integración en vivo HU 10 ↔ HU 4: aislamiento ESPECIFICO, reflejo de edición/baja y bot-responder", async () => {
  // La ventana de WhatsApp es de 24 h. Fijamos el reloj del escenario para que
  // esta prueba no expire por el paso del calendario real.
  const reloj = crearRelojControlable({ inicio: "2026-12-09T17:00:00.000Z" });
  await conServidor({ esperarBot: async () => {}, relojControlable: reloj }, async ({ servidor, baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(baseUrl);

    // Alta de FAQ específica para Ingeniería en Software
    const altaEsp = await peticionJson(baseUrl, "/api/v1/conocimiento/faq/preguntas", {
      method: "POST",
      cookie: cookieAdmin,
      body: {
        categoriaId: "cat-proceso",
        pregunta: "¿Dónde realizo la evaluación diagnóstica de programación?",
        respuesta: "En el laboratorio L-204 del Campus Obregón Náinari.",
        alcance: "ESPECIFICO",
        programaOProceso: "Ingeniería en Software",
      },
    });
    assert.equal(altaEsp.status, 201);
    const faqId = altaEsp.json.pregunta.id;

    // 1. Aislamiento ESPECIFICO por programaOProceso en consultaBot
    const consultaMismoPrograma = await servidor.modulos.conocimiento.consultaBot.consultar({
      pregunta: "evaluación diagnóstica de programación",
      programaOProceso: "ingenieria en software",
    });
    assert.equal(consultaMismoPrograma.respuestaUtilizable, true);
    assert.equal(consultaMismoPrograma.coincidencia.preguntaId, faqId);

    const consultaOtroPrograma = await servidor.modulos.conocimiento.consultaBot.consultar({
      pregunta: "evaluación diagnóstica de programación",
      programaOProceso: "Licenciatura en Psicología",
    });
    assert.equal(consultaOtroPrograma.respuestaUtilizable, false);

    // 2. Edición inmediata por HTTP reflejada en el bot
    await peticionJson(baseUrl, `/api/v1/conocimiento/faq/preguntas/${faqId}`, {
      method: "PUT",
      cookie: cookieAdmin,
      body: {
        pregunta: "¿Dónde realizo la evaluación diagnóstica de programación?",
        respuesta: "Actualizado: en el aula magna LV-10.",
        alcance: "ESPECIFICO",
        programaOProceso: "Ingeniería en Software",
      },
    });
    const trasEdicion = await servidor.modulos.conocimiento.consultaBot.consultar({
      pregunta: "evaluación diagnóstica de programación",
      programaOProceso: "Ingeniería en Software",
    });
    assert.equal(trasEdicion.respuestaUtilizable, true);
    assert.match(trasEdicion.coincidencia.respuesta, /LV-10/);

    // 3. Flujo real HU4-11 (`whatsapp.webhook.recibido` para asp-001 +526441234567)
    const contingencias = [];
    servidor.modulos.bus.suscribir(EVENTO_CONTINGENCIA_BOT, (ev) => {
      contingencias.push(ev);
    });

    await servidor.modulos.bus.publicar("whatsapp.webhook.recibido", {
      eventId: "wh-eq159-1",
      tipo: "whatsapp.webhook.recibido",
      version: 1,
      publicadoEn: "2026-12-09T17:00:00.000Z",
      datos: {
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [
                    {
                      from: "526441234567",
                      id: "wamid.eq159.ok",
                      timestamp: "1796835600",
                      type: "text",
                      text: { body: "¿Dónde realizo la evaluación diagnóstica de programación?" },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    });

    const cookieColab = await iniciarColaborador(baseUrl);
    const convs = await peticionJson(baseUrl, "/api/v1/chat/conversaciones", { cookie: cookieColab });
    const convAsp1 = convs.json.conversaciones.find((c) => c.aspirante?.id === "asp-001");
    assert.ok(convAsp1, "Debe existir conversación para asp-001 tras el webhook");

    const hist1 = await peticionJson(baseUrl, `/api/v1/chat/conversaciones/${convAsp1.id}/mensajes`, {
      cookie: cookieColab,
    });
    const ultimoBot1 = hist1.json.mensajes.filter((m) => m.remitenteTipo === "BOT_IA").at(-1);
    assert.ok(ultimoBot1);
    assert.match(ultimoBot1.contenido, /LV-10/);
    assert.equal(contingencias.length, 0);

    // 4. Eliminar la FAQ y preguntar de nuevo -> desaparece del bot y dispara contingencia HU4/HU5
    const bajaFaq = await peticionJson(baseUrl, `/api/v1/conocimiento/faq/preguntas/${faqId}`, {
      method: "DELETE",
      cookie: cookieAdmin,
    });
    assert.equal(bajaFaq.status, 200);

    await servidor.modulos.bus.publicar("whatsapp.webhook.recibido", {
      eventId: "wh-eq159-2",
      tipo: "whatsapp.webhook.recibido",
      version: 1,
      publicadoEn: "2026-12-09T17:01:00.000Z",
      datos: {
        entry: [
          {
            changes: [
              {
                value: {
                  messages: [
                    {
                      from: "526441234567",
                      id: "wamid.eq159.cont",
                      timestamp: "1796835660",
                      type: "text",
                      text: { body: "¿Dónde realizo la evaluación diagnóstica de programación?" },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    });

    const hist2 = await peticionJson(baseUrl, `/api/v1/chat/conversaciones/${convAsp1.id}/mensajes`, {
      cookie: cookieColab,
    });
    const ultimoBot2 = hist2.json.mensajes.filter((m) => m.remitenteTipo === "BOT_IA").at(-1);
    assert.equal(ultimoBot2.contenido, TEXTOS_BOT.CONTINGENCIA);
    assert.equal(contingencias.length, 1);
    assert.equal(contingencias[0].datos.aspiranteId, "asp-001");
  });
});

// =============================================================================
// BLOQUE 5 — Transacciones (Memoria y PostgreSQL), Bajas y Monitoreo
// =============================================================================

test("[EQ-159][B5] Unificación con Monitoreo, baja protegida 409/200, atomicidad de rollback y reasignación FAQ", async () => {
  await conServidor(async ({ baseUrl }) => {
    const cookieAdmin = await iniciarAdmin(baseUrl);
    const cookieColab = await iniciarColaborador(baseUrl);

    // 1. Nueva preparatoria se refleja inmediatamente en Monitoreo /filtros
    const nuevaPrep = await peticionJson(baseUrl, "/api/v1/conocimiento/preparatorias", {
      method: "POST",
      cookie: cookieAdmin,
      body: {
        alias: "Preparatoria EQ-159 Integrada",
        nombreCompleto: "Preparatoria Oficial EQ-159",
      },
    });
    assert.equal(nuevaPrep.status, 201);
    const prepId = nuevaPrep.json.preparatoria.id;

    const filtrosMonitoreo = await peticionJson(baseUrl, "/api/monitoreo/filtros", {
      cookie: cookieColab,
    });
    assert.equal(filtrosMonitoreo.status, 200);
    assert.ok(filtrosMonitoreo.json.preparatorias.includes("Preparatoria EQ-159 Integrada"));

    // 2. Baja protegida: prep-cbtis-37 con aspirantes -> 409; nueva sin aspirantes -> 200
    const bajaBloqueada = await peticionJson(
      baseUrl,
      "/api/v1/conocimiento/preparatorias/prep-cbtis-37",
      { method: "DELETE", cookie: cookieAdmin }
    );
    assert.equal(bajaBloqueada.status, 409);
    assert.equal(bajaBloqueada.json.codigo, "PREPARATORIA_CON_ASPIRANTES");

    // 3. Rollback atómico en reemplazo de trámites con duplicado
    await peticionJson(baseUrl, `/api/v1/conocimiento/preparatorias/${prepId}/tramites`, {
      method: "POST",
      cookie: cookieAdmin,
      body: { nombre: "Trámite Base", descripcion: "Paso inicial" },
    });
    const reemplazoMalo = await peticionJson(
      baseUrl,
      `/api/v1/conocimiento/preparatorias/${prepId}/tramites`,
      {
        method: "PUT",
        cookie: cookieAdmin,
        body: {
          tramites: [
            { nombre: "Nuevo Uno", descripcion: "Desc 1" },
            { nombre: "nuevo uno", descripcion: "Desc duplicada" },
          ],
        },
      }
    );
    assert.equal(reemplazoMalo.status, 409);
    assert.equal(reemplazoMalo.json.codigo, "TRAMITE_DUPLICADO");

    const tramitesTrasError = await peticionJson(
      baseUrl,
      `/api/v1/conocimiento/preparatorias/${prepId}/tramites`,
      { cookie: cookieAdmin }
    );
    assert.equal(tramitesTrasError.json.tramites.length, 1);
    assert.equal(tramitesTrasError.json.tramites[0].nombre, "Trámite Base");

    const bajaPermitida = await peticionJson(
      baseUrl,
      `/api/v1/conocimiento/preparatorias/${prepId}`,
      { method: "DELETE", cookie: cookieAdmin }
    );
    assert.equal(bajaPermitida.status, 200);

    // 4. Rollback en POST /faq/categorias si 1ra pregunta es válida y 2da inválida
    const catsAntes = await peticionJson(baseUrl, "/api/v1/conocimiento/faq/categorias", {
      cookie: cookieAdmin,
    });
    const catFallida = await peticionJson(baseUrl, "/api/v1/conocimiento/faq/categorias", {
      method: "POST",
      cookie: cookieAdmin,
      body: {
        nombre: "Categoría Rollback",
        preguntas: [
          { pregunta: "Pregunta válida 1", respuesta: "Respuesta válida 1", alcance: "GENERAL" },
          { pregunta: "Pregunta inválida 2", respuesta: "", alcance: "ESPECIFICO" },
        ],
      },
    });
    assert.equal(catFallida.status, 400);

    const catsDespues = await peticionJson(baseUrl, "/api/v1/conocimiento/faq/categorias", {
      cookie: cookieAdmin,
    });
    assert.equal(catsDespues.json.categorias.length, catsAntes.json.categorias.length);

    // 5. Categoría protegida por 409 hasta reasignar última pregunta hacia otra categoría -> 200
    const catOrigen = await peticionJson(baseUrl, "/api/v1/conocimiento/faq/categorias", {
      cookie: cookieAdmin,
    });
    // Crear origen y destino explícitas
    const origen = await peticionJson(baseUrl, "/api/v1/conocimiento/faq/categorias", {
      method: "POST",
      cookie: cookieAdmin,
      body: {
        nombre: "Origen Reasignable",
        preguntas: [{ pregunta: "¿Pregunta única origen?", respuesta: "R origen", alcance: "GENERAL" }],
      },
    });
    assert.equal(origen.status, 201);
    assert.ok(catOrigen.json.categorias.length > 0);
    const origenId = origen.json.categoria.id;
    const preguntaOrigenId = origen.json.categoria.preguntas[0].id;

    const delOrigenConPreg = await peticionJson(
      baseUrl,
      `/api/v1/conocimiento/faq/categorias/${origenId}`,
      { method: "DELETE", cookie: cookieAdmin }
    );
    assert.equal(delOrigenConPreg.status, 409);
    assert.equal(delOrigenConPreg.json.codigo, "CATEGORIA_CON_PREGUNTAS");

    const reasignar = await peticionJson(
      baseUrl,
      `/api/v1/conocimiento/faq/preguntas/${preguntaOrigenId}`,
      {
        method: "PUT",
        cookie: cookieAdmin,
        body: {
          categoriaId: "cat-proceso",
          pregunta: "¿Pregunta única origen?",
          respuesta: "R origen",
          alcance: "GENERAL",
        },
      }
    );
    assert.equal(reasignar.status, 200);

    const delOrigenVacia = await peticionJson(
      baseUrl,
      `/api/v1/conocimiento/faq/categorias/${origenId}`,
      { method: "DELETE", cookie: cookieAdmin }
    );
    assert.equal(delOrigenVacia.status, 200);
  });
});

test("[EQ-159][B5] RepositorioConocimientoPostgres: BEGIN/COMMIT/ROLLBACK y traducción de códigos 23505/23503", async () => {
  const comandosTx = [];
  let liberado = 0;

  const clienteSimulado = {
    async query(sql) {
      comandosTx.push(sql);
      if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
      if (sql.includes("INTO conocimiento.faq_categoria")) {
        return {
          rows: [
            {
              id: "cat-tx",
              nombre: "Categoría Tx",
              orden: 1,
              createdAt: "2026-12-10T00:00:00.000Z",
              updatedAt: "2026-12-10T00:00:00.000Z",
            },
          ],
        };
      }
      if (sql.includes("INTO conocimiento.faq_pregunta")) {
        return {
          rows: [
            {
              id: "faq-tx",
              categoriaId: "cat-tx",
              pregunta: "¿Horario?",
              respuesta: "De 8:00 a 15:00.",
              alcance: "GENERAL",
              programaOProceso: null,
              llaveHu8: null,
              mensajeHu8Id: null,
              orden: 1,
              createdAt: "2026-12-10T00:00:00.000Z",
              updatedAt: "2026-12-10T00:00:00.000Z",
            },
          ],
        };
      }
      return { rows: [] };
    },
    release() {
      liberado += 1;
    },
  };

  const repoExito = new RepositorioConocimientoPostgres({
    db: {
      query: clienteSimulado.query,
      connect: async () => clienteSimulado,
    },
  });

  const resTx = await repoExito.transaccion(async (tx) =>
    tx.crearCategoriaFaq({
      nombre: "Categoría Tx",
      orden: 1,
      preguntas: [{ pregunta: "¿Horario?", respuesta: "De 8:00 a 15:00.", alcance: "GENERAL" }],
    })
  );
  assert.equal(resTx.id, "cat-tx");
  assert.equal(comandosTx[0], "BEGIN");
  assert.equal(comandosTx.at(-1), "COMMIT");
  assert.equal(liberado, 1);

  const comandosRollback = [];
  let liberadoRollback = 0;
  const clienteRollback = {
    async query(sql) {
      comandosRollback.push(sql);
      return { rows: [] };
    },
    release() {
      liberadoRollback += 1;
    },
  };
  const repoRollback = new RepositorioConocimientoPostgres({
    db: {
      query: clienteRollback.query,
      connect: async () => clienteRollback,
    },
  });
  await assert.rejects(
    () =>
      repoRollback.transaccion(async () => {
        throw new Error("Falla simulada dentro de transacción");
      }),
    /Falla simulada/
  );
  assert.deepEqual(comandosRollback, ["BEGIN", "ROLLBACK"]);
  assert.equal(liberadoRollback, 1);

  // Traducción de errores PostgreSQL 23505 y 23503
  const hacerRepoConError = (errorPg) => {
    const queryFn = async (sql) => {
      if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
      if (sql.startsWith("SELECT")) {
        return {
          rows: [
            {
              id: "cat-1",
              nombre: "Cat",
              orden: 1,
              createdAt: "2026-12-10T00:00:00.000Z",
              updatedAt: "2026-12-10T00:00:00.000Z",
            },
          ],
        };
      }
      const e = new Error("pg error");
      e.code = errorPg.code;
      e.constraint = errorPg.constraint;
      e.detail = errorPg.detail;
      throw e;
    };
    return new RepositorioConocimientoPostgres({
      db: {
        query: queryFn,
        connect: async () => ({ query: queryFn, release() {} }),
      },
    });
  };

  await assert.rejects(
    () =>
      hacerRepoConError({ code: "23505", constraint: "uq_preparatoria_cct" }).crearPreparatoria({
        alias: "Prepa A",
        nombreCompleto: "Prepa A",
        cct: "26DCT0037G",
      }),
    (err) => err instanceof ErrorConocimiento && err.status === 409 && err.codigo === "CCT_DUPLICADA"
  );

  await assert.rejects(
    () =>
      hacerRepoConError({ code: "23505", constraint: "uq_preparatoria_alias" }).crearPreparatoria({
        alias: "Prepa A",
        nombreCompleto: "Prepa A",
      }),
    (err) =>
      err instanceof ErrorConocimiento && err.status === 409 && err.codigo === "PREPARATORIA_DUPLICADA"
  );

  await assert.rejects(
    () =>
      hacerRepoConError({ code: "23505", constraint: "uq_faq_categoria_nombre" }).crearCategoriaFaq({
        nombre: "Cat",
        preguntas: [{ pregunta: "¿P?", respuesta: "R", alcance: "GENERAL" }],
      }),
    (err) =>
      err instanceof ErrorConocimiento && err.status === 409 && err.codigo === "CATEGORIA_FAQ_DUPLICADA"
  );

  await assert.rejects(
    () =>
      hacerRepoConError({
        code: "23503",
        constraint: "faq_pregunta_categoria_id_fkey",
      }).eliminarCategoriaFaq("cat-1"),
    (err) =>
      err instanceof ErrorConocimiento && err.status === 409 && err.codigo === "CATEGORIA_CON_PREGUNTAS"
  );
});
