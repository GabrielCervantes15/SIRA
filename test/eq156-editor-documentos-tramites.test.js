/**
 * Pruebas para EQ-156 / [HU10-11]: editor de documentos y trámites de la preparatoria.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { crearServidor } from "../src/servidor.js";
import {
  moverTramiteEnLista,
  normalizarTextoComparacion,
  validarDocumentosPreparatoriaCliente,
  validarTramitesPreparatoriaCliente,
} from "../frontend/conocimiento/validaciones.js";

const TIPOS = [
  { id: "constancia-calificaciones", nombre: "Constancia de Calificaciones" },
  { id: "certificado", nombre: "Certificado" },
];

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

test("[EQ-156] normalizarTextoComparacion ignora acentos, mayúsculas y espacios", () => {
  assert.equal(normalizarTextoComparacion("  Carta   de CONDUCTA "), "carta de conducta");
  assert.equal(normalizarTextoComparacion("Certificación"), "certificacion");
});

test("[EQ-156] Documentos: instrucciones obligatorias, tipo dentro del catálogo y sin repetidos", () => {
  const ok = validarDocumentosPreparatoriaCliente(
    [
      { tipoDocumentoId: "certificado", instrucciones: "  Ventanilla 2  ", areaResponsable: " Control Escolar " },
      { tipoDocumentoId: "constancia-calificaciones", activo: false, instrucciones: "" },
    ],
    TIPOS
  );
  assert.equal(ok.valido, true);
  assert.equal(ok.datos.length, 1);
  assert.equal(ok.datos[0].instrucciones, "Ventanilla 2");
  assert.equal(ok.datos[0].areaResponsable, "Control Escolar");
  assert.equal(ok.datos[0].requisitos, null);

  const vacio = validarDocumentosPreparatoriaCliente(
    [{ tipoDocumentoId: "certificado", instrucciones: "   " }],
    TIPOS
  );
  assert.equal(vacio.valido, false);
  assert.ok(vacio.errores[0].instrucciones);

  const inventado = validarDocumentosPreparatoriaCliente(
    [{ tipoDocumentoId: "tipo-inventado", instrucciones: "algo" }],
    TIPOS
  );
  assert.equal(inventado.valido, false);
  assert.ok(inventado.errores[0].tipoDocumentoId);

  const repetido = validarDocumentosPreparatoriaCliente(
    [
      { tipoDocumentoId: "certificado", instrucciones: "a" },
      { tipoDocumentoId: "certificado", instrucciones: "b" },
    ],
    TIPOS
  );
  assert.equal(repetido.valido, false);
});

test("[EQ-156] Trámites: obligatorios, duplicados sin acentos/mayúsculas y orden consecutivo", () => {
  const ok = validarTramitesPreparatoriaCliente([
    { id: "tram-1", nombre: "Carta de conducta", descripcion: "En orientación" },
    { nombre: "Pago de cuota", descripcion: "En caja" },
  ]);
  assert.equal(ok.valido, true);
  assert.deepEqual(ok.datos.map((t) => t.orden), [1, 2]);
  assert.equal(ok.datos[0].id, "tram-1");
  assert.equal("id" in ok.datos[1], false);

  const vacios = validarTramitesPreparatoriaCliente([{ nombre: " ", descripcion: "" }]);
  assert.equal(vacios.valido, false);
  assert.equal(vacios.codigo, "TRAMITE_INVALIDO");

  const duplicados = validarTramitesPreparatoriaCliente([
    { nombre: "Certificación", descripcion: "a" },
    { nombre: "  certificacion ", descripcion: "b" },
  ]);
  assert.equal(duplicados.valido, false);
  assert.equal(duplicados.codigo, "TRAMITE_DUPLICADO");
});

test("[EQ-156] moverTramiteEnLista reordena sin mutar y actualiza orden", () => {
  const original = [
    { nombre: "A", orden: 1 },
    { nombre: "B", orden: 2 },
    { nombre: "C", orden: 3 },
  ];
  const subido = moverTramiteEnLista(original, 2, "subir");
  assert.deepEqual(subido.map((t) => t.nombre), ["A", "C", "B"]);
  assert.deepEqual(subido.map((t) => t.orden), [1, 2, 3]);

  const bajado = moverTramiteEnLista(original, 0, "bajar");
  assert.deepEqual(bajado.map((t) => t.nombre), ["B", "A", "C"]);

  const limite = moverTramiteEnLista(original, 0, "subir");
  assert.deepEqual(limite.map((t) => t.nombre), ["A", "B", "C"]);
  assert.deepEqual(original.map((t) => t.nombre), ["A", "B", "C"]);
});

test("[EQ-156] Estructura: controles en index.html, endpoints reales y cero innerHTML", () => {
  const raiz = process.cwd();
  const html = readFileSync(path.join(raiz, "frontend/conocimiento/index.html"), "utf8");
  const editor = readFileSync(path.join(raiz, "frontend/conocimiento/editor-documentos-tramites.js"), "utf8");
  const prepa = readFileSync(path.join(raiz, "frontend/conocimiento/preparatorias.js"), "utf8");

  for (const id of [
    "seccion-documentos-plantel",
    "seccion-tramites-plantel",
    "editor-documentos-lista",
    "editor-tramites-lista",
    "btn-agregar-tramite",
    "error-seccion-documentos",
    "error-seccion-tramites",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Falta #${id}`);
  }

  assert.equal(editor.includes("innerHTML"), false);
  assert.equal(prepa.includes("innerHTML"), false);
  assert.ok(prepa.includes("/api/v1/conocimiento/tipos-documento"));
  assert.ok(prepa.includes("/tramites`"));
  assert.ok(prepa.includes("documentos: resultadoEditor.documentos"));
  assert.ok(prepa.includes('credentials: "same-origin"'));
  assert.ok(prepa.includes('cache: "no-store"'));
});

test("[EQ-156] HTTP: editor-documentos-tramites.js responde 401, 403 y 200 según rol", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const ruta = "/app/conocimiento/editor-documentos-tramites.js";
    assert.equal((await fetch(`${baseUrl}${ruta}`)).status, 401);

    const cookieColab = await iniciarSesion(puerto, "00000252115", "Password123!");
    assert.equal((await fetch(`${baseUrl}${ruta}`, { headers: { Cookie: cookieColab } })).status, 403);

    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");
    assert.equal((await fetch(`${baseUrl}${ruta}`, { headers: { Cookie: cookieAdmin } })).status, 200);
  });
});
