/**
 * Pruebas para EQ-157 / [HU10-12]: Frontend de la pestaña Preguntas frecuentes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { crearServidor } from "../src/servidor.js";
import {
  puedeEliminarCategoriaCliente,
  puedeEliminarPreguntaCliente,
  validarCategoriaFaqCliente,
  validarPreguntaFaqCliente,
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
    await fn({ puerto, baseUrl: `http://127.0.0.1:${puerto}` });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

test("[EQ-157] validarPreguntaFaqCliente: obligatorios, alcance y programa o proceso", () => {
  const ok = validarPreguntaFaqCliente({
    categoriaId: "cat-1",
    pregunta: "  ¿Dónde entrego mis documentos? ",
    respuesta: " En ventanilla ",
    alcance: "general",
    programaOProceso: "ignorado",
  });
  assert.equal(ok.valido, true);
  assert.equal(ok.datos.alcance, "GENERAL");
  assert.equal(ok.datos.programaOProceso, null);
  assert.equal(ok.datos.pregunta, "¿Dónde entrego mis documentos?");

  const vacia = validarPreguntaFaqCliente({ categoriaId: "", pregunta: " ", respuesta: "" });
  assert.equal(vacia.valido, false);
  assert.ok(vacia.errores.categoriaId && vacia.errores.pregunta && vacia.errores.respuesta);

  const sinPrograma = validarPreguntaFaqCliente({
    categoriaId: "cat-1",
    pregunta: "¿Y la carrera?",
    respuesta: "Depende",
    alcance: "ESPECIFICO",
    programaOProceso: "   ",
  });
  assert.equal(sinPrograma.valido, false);
  assert.ok(sinPrograma.errores.programaOProceso);

  const largo = validarPreguntaFaqCliente({
    categoriaId: "cat-1",
    pregunta: "p",
    respuesta: "r",
    alcance: "ESPECIFICO",
    programaOProceso: "x".repeat(151),
  });
  assert.equal(largo.valido, false);

  const especificoOk = validarPreguntaFaqCliente({
    categoriaId: "cat-1",
    pregunta: "p",
    respuesta: "r",
    alcance: "ESPECIFICO",
    programaOProceso: " Ingeniería en Software ",
  });
  assert.equal(especificoOk.valido, true);
  assert.equal(especificoOk.datos.programaOProceso, "Ingeniería en Software");

  const alcanceInvalido = validarPreguntaFaqCliente({
    categoriaId: "c",
    pregunta: "p",
    respuesta: "r",
    alcance: "OTRO",
  });
  assert.equal(alcanceInvalido.valido, false);
});

test("[EQ-157] validarCategoriaFaqCliente: nombre obligatorio y al menos una pregunta válida al crear", () => {
  const sinNada = validarCategoriaFaqCliente({ nombre: "  ", preguntas: [] });
  assert.equal(sinNada.valido, false);
  assert.ok(sinNada.errores.nombre);
  assert.ok(sinNada.errores.preguntas);

  const sinPreguntas = validarCategoriaFaqCliente({ nombre: "Sobre el proceso", preguntas: [] });
  assert.equal(sinPreguntas.valido, false);
  assert.ok(sinPreguntas.errores.preguntas);

  const preguntaInvalida = validarCategoriaFaqCliente({
    nombre: "Sobre el proceso",
    preguntas: [{ pregunta: "¿?", respuesta: "" }],
  });
  assert.equal(preguntaInvalida.valido, false);
  assert.equal(preguntaInvalida.erroresPreguntas.length, 1);

  const ok = validarCategoriaFaqCliente({
    nombre: " Sobre el proceso ",
    preguntas: [{ pregunta: "¿Cuándo?", respuesta: "Pronto", alcance: "GENERAL" }],
  });
  assert.equal(ok.valido, true);
  assert.equal(ok.datos.nombre, "Sobre el proceso");
  assert.equal(ok.datos.preguntas.length, 1);

  const edicion = validarCategoriaFaqCliente({ nombre: "Solo nombre" }, { requerirPreguntas: false });
  assert.equal(edicion.valido, true);
  assert.equal("preguntas" in edicion.datos, false);
});

test("[EQ-157] Protección: última pregunta y categoría con preguntas no se eliminan", () => {
  const unica = puedeEliminarPreguntaCliente({ id: "a" }, [{ id: "a" }]);
  assert.equal(unica.permitido, false);
  assert.equal(unica.codigo, "ULTIMA_PREGUNTA_DE_CATEGORIA");

  const varias = puedeEliminarPreguntaCliente({ id: "a" }, [{ id: "a" }, { id: "b" }]);
  assert.equal(varias.permitido, true);

  const conPreguntas = puedeEliminarCategoriaCliente({ totalPreguntas: 2 });
  assert.equal(conPreguntas.permitido, false);
  assert.equal(conPreguntas.codigo, "CATEGORIA_CON_PREGUNTAS");

  assert.equal(puedeEliminarCategoriaCliente({ preguntas: [] }).permitido, true);
});

test("[EQ-157] Estructura: controles habilitados, endpoints reales y cero innerHTML", () => {
  const raiz = process.cwd();
  const html = readFileSync(path.join(raiz, "frontend/conocimiento/index.html"), "utf8");
  const faq = readFileSync(path.join(raiz, "frontend/conocimiento/faq.js"), "utf8");

  for (const id of [
    "faq-filtro-categoria",
    "faq-filtro-alcance",
    "faq-buscar",
    "faq-btn-agregar-categoria",
    "faq-btn-agregar-pregunta",
    "faq-pag-anterior",
    "faq-pag-siguiente",
    "faq-lista",
    "capa-modal-categoria",
    "capa-modal-pregunta",
    "capa-confirmar-faq",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Falta #${id}`);
  }
  const panel = html.slice(html.indexOf('id="panel-faq"'), html.indexOf('id="capa-modal-preparatoria"'));
  assert.equal(/\bdisabled\b/.test(panel.split("capa-modal-categoria")[0]), false);
  assert.ok(html.includes('src="/app/conocimiento/faq.js"'));

  assert.equal(faq.includes("innerHTML"), false);
  assert.ok(faq.includes("/api/v1/conocimiento/faq"));
  assert.ok(faq.includes("/categorias"));
  assert.ok(faq.includes("/preguntas"));
  assert.ok(faq.includes('credentials: "same-origin"'));
  assert.ok(faq.includes('cache: "no-store"'));
});

test("[EQ-157] HTTP: faq.js responde 401, 403 y 200 según rol", async () => {
  await conServidor(async ({ puerto, baseUrl }) => {
    const ruta = "/app/conocimiento/faq.js";
    assert.equal((await fetch(`${baseUrl}${ruta}`)).status, 401);

    const cookieColab = await iniciarSesion(puerto, "00000252115", "Password123!");
    assert.equal((await fetch(`${baseUrl}${ruta}`, { headers: { Cookie: cookieColab } })).status, 403);

    const cookieAdmin = await iniciarSesion(puerto, "00000100001", "AdminPassword2026!");
    const resp = await fetch(`${baseUrl}${ruta}`, { headers: { Cookie: cookieAdmin } });
    assert.equal(resp.status, 200);
  });
});
