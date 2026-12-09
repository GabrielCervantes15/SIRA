/**
 * Pruebas unitarias y de contrato para EQ-154 / HU10-9.
 * Consulta interna de FAQ por palabras clave, puntuación y umbral configurable.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALGORITMO_PUNTUACION_FAQ,
  ConsultarFaqBotCasoUso,
  UMBRAL_COINCIDENCIA_FAQ_PREDETERMINADO,
  crearModuloConocimiento,
  puntuarCoincidenciaFaq,
  tokenizarPreguntaFaq,
} from "../src/modulos/conocimiento/index.js";

const PROGRAMA = "Ingeniería en Software";

function crearRepositorio(preguntasFaq) {
  return {
    async listarPreguntasFaq() {
      return preguntasFaq.map((pregunta) => ({ ...pregunta }));
    },
  };
}

test("[EQ-154] El módulo expone una API interna para el bot con umbral predeterminado 0.70", async () => {
  const modulo = crearModuloConocimiento();

  assert.equal(UMBRAL_COINCIDENCIA_FAQ_PREDETERMINADO, 0.70);
  assert.equal(modulo.consultaBot.umbral, 0.70);
  assert.equal(typeof modulo.consultaBot.consultar, "function");

  const resultado = await modulo.consultaBot.consultar({
    pregunta: "¿Dónde entrego mi certificado?",
  });
  assert.equal(resultado.respuestaUtilizable, true);
  assert.equal(resultado.umbral, 0.70);
  assert.equal(resultado.algoritmo, ALGORITMO_PUNTUACION_FAQ);
  assert.equal(resultado.coincidencia.preguntaId, "faq-001");
  assert.match(resultado.coincidencia.respuesta, /Registro Escolar/);
});

test("[EQ-154] Normaliza acentos, mayúsculas, puntuación, palabras comunes y variaciones verbales", () => {
  assert.deepEqual(
    tokenizarPreguntaFaq("¿DÓNDE entrego mi certificado?"),
    ["donde", "entreg", "certific"]
  );
  assert.ok(
    puntuarCoincidenciaFaq(
      "Necesito saber dónde debo entregar mi certificado de preparatoria",
      "¿Dónde entrego mi certificado?"
    ) >= 0.70
  );
  assert.ok(
    puntuarCoincidenciaFaq("¿Dónde entrego mi certificado?", "¿Cuándo entrego mi certificado?") < 0.70,
    "No debe confundir una pregunta de lugar con una pregunta de tiempo."
  );
  assert.ok(
    puntuarCoincidenciaFaq("No puedo cambiar de carrera", "¿Puedo cambiar de carrera después de haber solicitado mi admisión?") < 0.70,
    "La negación no debe desaparecer durante la normalización."
  );
});

test("[EQ-154] La puntuación es determinista y siempre está entre 0 y 1", () => {
  const a = puntuarCoincidenciaFaq(
    "¿Dónde puedo entregar el certificado?",
    "¿Dónde entrego mi certificado?"
  );
  const b = puntuarCoincidenciaFaq(
    "¿Dónde puedo entregar el certificado?",
    "¿Dónde entrego mi certificado?"
  );

  assert.equal(a, b);
  assert.ok(a >= 0 && a <= 1);
  assert.equal(puntuarCoincidenciaFaq("!!!", "¿Dónde entrego mi certificado?"), 0);
});

test("[EQ-154] Una FAQ GENERAL puede responder sin contexto de programa", async () => {
  const modulo = crearModuloConocimiento();
  const resultado = await modulo.consultaBot.consultar({
    pregunta: "¿Cuál es la fecha límite para entregar todos mis documentos?",
  });

  assert.equal(resultado.respuestaUtilizable, true);
  assert.equal(resultado.coincidencia.preguntaId, "faq-002");
  assert.equal(resultado.coincidencia.alcance, "GENERAL");
});

test("[EQ-154] Una FAQ ESPECIFICO solo se considera para el mismo programa/proceso", async () => {
  const modulo = crearModuloConocimiento();
  const pregunta = "¿Dónde consulto los criterios específicos de ingreso de Ingeniería en Software?";

  const correcto = await modulo.consultaBot.consultar({
    pregunta,
    programaOProceso: "INGENIERÍA EN SOFTWARE",
  });
  assert.equal(correcto.respuestaUtilizable, true);
  assert.equal(correcto.coincidencia.preguntaId, "faq-008");
  assert.equal(correcto.coincidencia.alcance, "ESPECIFICO");

  const otroPrograma = await modulo.consultaBot.consultar({
    pregunta,
    programaOProceso: "Licenciatura en Administración",
  });
  assert.equal(otroPrograma.respuestaUtilizable, false);
  assert.equal(otroPrograma.coincidencia, null);
  assert.notEqual(otroPrograma.mejorCandidata?.preguntaId, "faq-008");
  assert.notEqual(otroPrograma.coincidencia?.preguntaId, "faq-008");

  const sinContexto = await modulo.consultaBot.consultar({ pregunta });
  assert.equal(sinContexto.respuestaUtilizable, false);
  assert.equal(sinContexto.coincidencia, null);
  assert.notEqual(sinContexto.mejorCandidata?.preguntaId, "faq-008");
});

test("[EQ-154] Una FAQ específica no se filtra aunque coincida si el contexto no corresponde", async () => {
  const preguntas = [
    {
      id: "faq-especifica",
      categoriaId: "cat-1",
      pregunta: "¿Cuáles son los criterios de ingreso de Ingeniería en Software?",
      respuesta: "Respuesta exclusiva de Ingeniería en Software.",
      alcance: "ESPECIFICO",
      programaOProceso: PROGRAMA,
      orden: 1,
    },
  ];
  const casoUso = new ConsultarFaqBotCasoUso({ repositorio: crearRepositorio(preguntas) });
  const resultado = await casoUso.ejecutar({
    pregunta: "¿Cuáles son los criterios de ingreso de Ingeniería en Software?",
    programaOProceso: "Ingeniería Industrial",
  });

  assert.equal(resultado.respuestaUtilizable, false);
  assert.equal(resultado.coincidencia, null);
  assert.equal(resultado.motivo, "SIN_COINCIDENCIA_APLICABLE");
});

test("[EQ-154] Si la mejor puntuación no alcanza el umbral, no entrega la respuesta", async () => {
  const modulo = crearModuloConocimiento({ umbralCoincidenciaFaq: 0.85 });
  const resultado = await modulo.consultaBot.consultar({
    pregunta: "Necesito saber dónde debo entregar mi certificado de preparatoria",
  });

  assert.equal(resultado.umbral, 0.85);
  assert.equal(resultado.respuestaUtilizable, false);
  assert.equal(resultado.coincidencia, null);
  assert.equal(resultado.motivo, "UMBRAL_NO_ALCANZADO");
  assert.ok(resultado.mejorCandidata.puntuacion < resultado.umbral);
  assert.equal("respuesta" in resultado.mejorCandidata, false);
});

test("[EQ-154] Una consulta sin coincidencias aplicables devuelve contingencia sin respuesta", async () => {
  const modulo = crearModuloConocimiento();
  const resultado = await modulo.consultaBot.consultar({
    pregunta: "¿Cuánto cuesta la residencia universitaria?",
  });

  assert.equal(resultado.respuestaUtilizable, false);
  assert.equal(resultado.coincidencia, null);
  assert.equal(resultado.mejorCandidata, null);
  assert.equal(resultado.puntuacion, 0);
  assert.equal(resultado.motivo, "SIN_COINCIDENCIA_APLICABLE");
});

test("[EQ-154] Una consulta con menos de dos términos útiles no dispara una respuesta", async () => {
  const modulo = crearModuloConocimiento();
  const resultado = await modulo.consultaBot.consultar({ pregunta: "por favor" });

  assert.equal(resultado.respuestaUtilizable, false);
  assert.equal(resultado.motivo, "CONSULTA_INSUFICIENTE");
  assert.equal(resultado.coincidencia, null);
});

test("[EQ-154] Si dos FAQ aplicables empatan con respuestas distintas, el servicio no elige arbitrariamente", async () => {
  const preguntas = [
    {
      id: "faq-a",
      categoriaId: "cat-1",
      pregunta: "¿Dónde entrego mi certificado?",
      respuesta: "Entrega en Registro Escolar.",
      alcance: "GENERAL",
      programaOProceso: null,
      orden: 1,
    },
    {
      id: "faq-b",
      categoriaId: "cat-2",
      pregunta: "¿Dónde entrego mi certificado?",
      respuesta: "Entrega en Control Escolar.",
      alcance: "GENERAL",
      programaOProceso: null,
      orden: 2,
    },
  ];
  const casoUso = new ConsultarFaqBotCasoUso({ repositorio: crearRepositorio(preguntas) });
  const resultado = await casoUso.ejecutar({ pregunta: "¿Dónde entrego mi certificado?" });

  assert.equal(resultado.respuestaUtilizable, false);
  assert.equal(resultado.coincidencia, null);
  assert.equal(resultado.motivo, "COINCIDENCIA_AMBIGUA");
  assert.equal(resultado.candidatasAmbiguas.length, 2);
});

test("[EQ-154] En empate entre FAQ GENERAL y ESPECIFICO aplicable, prioriza la específica", async () => {
  const preguntas = [
    {
      id: "faq-general",
      categoriaId: "cat-1",
      pregunta: "¿Cuáles son los criterios de ingreso de Ingeniería en Software?",
      respuesta: "Respuesta general.",
      alcance: "GENERAL",
      programaOProceso: null,
      orden: 1,
    },
    {
      id: "faq-especifica",
      categoriaId: "cat-2",
      pregunta: "¿Cuáles son los criterios de ingreso de Ingeniería en Software?",
      respuesta: "Respuesta específica.",
      alcance: "ESPECIFICO",
      programaOProceso: PROGRAMA,
      orden: 2,
    },
  ];
  const casoUso = new ConsultarFaqBotCasoUso({ repositorio: crearRepositorio(preguntas) });
  const resultado = await casoUso.ejecutar({
    pregunta: "¿Cuáles son los criterios de ingreso de Ingeniería en Software?",
    programaOProceso: PROGRAMA,
  });

  assert.equal(resultado.respuestaUtilizable, true);
  assert.equal(resultado.coincidencia.preguntaId, "faq-especifica");
  assert.equal(resultado.coincidencia.respuesta, "Respuesta específica.");
});

test("[EQ-154] Valida pregunta, longitud máxima y tipo del contexto", async () => {
  const modulo = crearModuloConocimiento();

  await assert.rejects(
    () => modulo.consultaBot.consultar({ pregunta: "   " }),
    (error) => error.codigo === "PREGUNTA_REQUERIDA" && error.status === 400
  );
  await assert.rejects(
    () => modulo.consultaBot.consultar({ pregunta: "x".repeat(501) }),
    (error) => error.codigo === "PREGUNTA_DEMASIADO_LARGA" && error.status === 400
  );
  await assert.rejects(
    () => modulo.consultaBot.consultar({ pregunta: "¿Dónde entrego mi certificado?", programaOProceso: 12 }),
    (error) => error.codigo === "CONTEXTO_FAQ_INVALIDO" && error.status === 400
  );
});

test("[EQ-154] Rechaza umbrales fuera del rango permitido", () => {
  assert.throws(() => crearModuloConocimiento({ umbralCoincidenciaFaq: -0.01 }), RangeError);
  assert.throws(() => crearModuloConocimiento({ umbralCoincidenciaFaq: 1.01 }), RangeError);
  assert.throws(() => crearModuloConocimiento({ umbralCoincidenciaFaq: "no-es-numero" }), RangeError);
});

test("[EQ-154] La API interna también está disponible desde el servidor ensamblado", async () => {
  const { crearServidor } = await import("../src/servidor.js");
  const servidor = crearServidor();

  assert.equal(typeof servidor.modulos.conocimiento.consultaBot.consultar, "function");
  const resultado = await servidor.modulos.conocimiento.consultaBot.consultar({
    pregunta: "¿Dónde entrego mi certificado?",
  });
  assert.equal(resultado.respuestaUtilizable, true);
  assert.equal(resultado.coincidencia.preguntaId, "faq-001");
});
