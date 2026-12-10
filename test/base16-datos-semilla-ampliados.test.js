/**
 * Pruebas unitarias, de contrato e integración para EQ-125 / BASE-16:
 * Datos semilla ampliados — conversaciones, horarios, inactivos, aceptados, preparatorias y FAQ.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  aplicarSemillaAmpliada,
  cargarSemillaAmpliada,
  semillaAmpliadaActiva,
  validarIntegridadSemillaAmpliada,
} from "../src/compartido/semilla/semilla-ampliada.js";
import { crearRelojControlable } from "../src/compartido/tiempo/reloj.js";
import { crearServidor } from "../src/servidor.js";
import { crearModuloMensajes } from "../src/modulos/mensajes/index.js";
import {
  MOTIVOS_CAJA,
  RESULTADOS_DETECCION,
  RepositorioMensajeriaMemoria,
  detectarSolicitudHumana,
  evaluarCaja,
} from "../src/modulos/mensajeria/index.js";
import {
  RepositorioAlertasMemoria,
  crearDeteccionInactividad,
} from "../src/modulos/alertas/index.js";
import {
  ConsultarFaqBotCasoUso,
  RepositorioConocimientoMemoria,
  validarPreguntaFaq,
  validarPreparatoria,
} from "../src/modulos/conocimiento/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

async function iniciarColaborador(puerto, idInstitucional = "00000252115") {
  const resp = await fetch(`http://127.0.0.1:${puerto}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identificador: idInstitucional, password: "Password123!" }),
  });
  assert.equal(resp.status, 200);
  const cookie = resp.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

// =============================================================================
// 1. Integridad referencial e idempotencia
// =============================================================================

test("[BASE-16] Integridad referencial completa de sprint3-semilla-ampliada.json e idempotencia al aplicar dos veces", async () => {
  const resultado = validarIntegridadSemillaAmpliada();
  assert.deepEqual(resultado.errores, []);
  assert.equal(resultado.valida, true);
  assert.ok(resultado.resumen.conversaciones >= 14);
  assert.ok(resultado.resumen.mensajes >= 25);
  assert.ok(resultado.resumen.alertas >= 7);
  assert.ok(resultado.resumen.escenariosReloj >= 8);

  const repoMensajeria = new RepositorioMensajeriaMemoria();
  const repoAlertas = new RepositorioAlertasMemoria();
  const repoConocimiento = new RepositorioConocimientoMemoria();

  const primera = await aplicarSemillaAmpliada({
    repositorioMensajeria: repoMensajeria,
    repositorioAlertas: repoAlertas,
    repositorioConocimiento: repoConocimiento,
  });
  assert.equal(primera.conversaciones, resultado.resumen.conversaciones);
  assert.equal(primera.mensajes, resultado.resumen.mensajes);
  assert.equal(primera.alertas, resultado.resumen.alertas);

  // Segunda aplicación es 100% idempotente (no duplica conversaciones, mensajes, alertas ni FAQ).
  const segunda = await aplicarSemillaAmpliada({
    repositorioMensajeria: repoMensajeria,
    repositorioAlertas: repoAlertas,
    repositorioConocimiento: repoConocimiento,
  });
  assert.equal(segunda.conversaciones, 0);
  assert.equal(segunda.mensajes, 0);
  assert.equal(segunda.intervenciones, 0);
  assert.equal(segunda.solicitudesHumanas, 0);
  assert.equal(segunda.alertas, 0);
  assert.equal(segunda.tramites, 0);
  assert.equal(segunda.categoriasFaq, 0);
  assert.equal(segunda.preguntasFaq, 0);
});

// =============================================================================
// 2. Conversaciones, estados, intervenciones, solicitudes humanas y evaluarCaja (HU 4)
// =============================================================================

test("[BASE-16] Conversaciones cubren todos los estados de HU 4 y todos los motivos de evaluarCaja", async () => {
  const semilla = cargarSemillaAmpliada();
  const repo = new RepositorioMensajeriaMemoria();
  await aplicarSemillaAmpliada({ repositorioMensajeria: repo, semillaAmpliada: semilla });

  const estadosPresentes = new Set([...repo.conversaciones.values()].map((c) => c.estado));
  for (const estado of ["ACTIVA", "PENDIENTE_ASESOR", "EN_ATENCION_HUMANA", "CERRADA"]) {
    assert.ok(estadosPresentes.has(estado), `Falta estado de conversación ${estado}`);
  }

  const porEscenario = new Map(semilla.conversaciones.map((c) => [c.escenario, c.id]));
  const actorColab1 = { ids: ["00000252115", "colab-001"], rol: "colaborador", esDuenoCartera: true };

  const evaluarEscenario = async (escenario, actor = actorColab1) => {
    const id = porEscenario.get(escenario);
    const conversacion = await repo.obtenerConversacionPorId(id);
    const mensajes = await repo.listarMensajes(id);
    const intervenciones = await repo.listarIntervenciones(id);
    return evaluarCaja({ conversacion, mensajes, intervenciones, actor });
  };

  const cSinResp = await evaluarEscenario("sin_respuesta_del_aspirante");
  assert.equal(cSinResp.habilitada, false);
  assert.equal(cSinResp.motivo, MOTIVOS_CAJA.SIN_RESPUESTA_DEL_ASPIRANTE);

  const cPendiente = await evaluarEscenario("primera_respuesta_pendiente");
  assert.equal(cPendiente.habilitada, false);
  assert.equal(cPendiente.motivo, MOTIVOS_CAJA.PRIMERA_RESPUESTA_PENDIENTE);

  const cFallida = await evaluarEscenario("primera_respuesta_fallida");
  assert.equal(cFallida.habilitada, false);
  assert.equal(cFallida.motivo, MOTIVOS_CAJA.PRIMERA_RESPUESTA_FALLIDA);

  const cCerrada = await evaluarEscenario("conversacion_cerrada");
  assert.equal(cCerrada.habilitada, false);
  assert.equal(cCerrada.motivo, MOTIVOS_CAJA.CONVERSACION_CERRADA);

  const cHabilitada = await evaluarEscenario("activa_caja_habilitada_ventana_abierta");
  assert.equal(cHabilitada.habilitada, true);
  assert.equal(cHabilitada.motivo, null);

  // Ciclo EN_ATENCION_HUMANA con TOMAR + ENVIAR
  const intvHumana = await repo.listarIntervenciones(porEscenario.get("en_atencion_humana_con_intervencion"));
  assert.deepEqual(intvHumana.map((i) => i.accion), ["TOMAR", "ENVIAR"]);

  // Ciclo devuelto a IA (TOMAR -> ENVIAR -> DEVOLVER_IA)
  const intvDevuelta = await repo.listarIntervenciones(porEscenario.get("devuelta_a_ia_activa"));
  assert.deepEqual(intvDevuelta.map((i) => i.accion), ["TOMAR", "ENVIAR", "DEVOLVER_IA"]);

  // Solicitudes humanas coinciden con detector-solicitud-humana.js
  for (const sol of semilla.solicitudesHumanas) {
    const lista = await repo.listarSolicitudesHumanas(sol.conversacionId);
    assert.ok(lista.some((s) => s.id === sol.id));
    const msg = (await repo.listarMensajes(sol.conversacionId)).find((m) => m.id === sol.mensajeId);
    const deteccion = detectarSolicitudHumana(msg.contenido);
    assert.equal(deteccion.resultado, RESULTADOS_DETECCION.SOLICITUD);
    assert.equal(deteccion.expresion, sol.expresion);
  }
});

// =============================================================================
// 3. Horarios en America/Hermosillo (HU 9 + BASE-17) y ventana WhatsApp 24 h
// =============================================================================

test("[BASE-16] Escenarios de reloj validan horario permitido, bordes 08:00/18:00, fin de semana y ventana 24 h", () => {
  const semilla = cargarSemillaAmpliada();
  const reloj = crearRelojControlable({ inicio: semilla.fechaReferencia, avanza: false });
  const moduloMensajes = crearModuloMensajes({
    configuracionInicial: semilla.horarios.configuracionJornadaInicial,
    reloj: () => reloj.ahora(),
  });

  const VENTANA_24H_MS = 24 * 60 * 60 * 1000;

  for (const esc of semilla.horarios.escenariosReloj) {
    reloj.fijar(esc.instante, { avanza: false });

    if (typeof esc.permitidoEsperado === "boolean") {
      const permitido = moduloMensajes.interfazLectura.estaDentroDeHorarioPermitido(reloj.ahora());
      assert.equal(permitido, esc.permitidoEsperado, `Fallo en escenario ${esc.id}`);

      if (!esc.permitidoEsperado && esc.siguienteAperturaEsperada) {
        const siguiente = moduloMensajes.interfazLectura.calcularSiguienteApertura(reloj.ahora());
        assert.equal(
          siguiente.getTime(),
          new Date(esc.siguienteAperturaEsperada).getTime(),
          `Siguiente apertura inesperada en ${esc.id}`
        );
      }
    }

    if (typeof esc.ventanaAbiertaEsperada === "boolean") {
      const transcurridoMs = reloj.ahora().getTime() - Date.parse(esc.ultimoEntrante);
      const abierta = transcurridoMs < VENTANA_24H_MS;
      assert.equal(abierta, esc.ventanaAbiertaEsperada, `Ventana WhatsApp inesperada en ${esc.id}`);
    }
  }
});

// =============================================================================
// 4. Inactivos (>= 168 h) vs recientes, sin entrante, aceptados y rechazados (HU 5)
// =============================================================================

test("[BASE-16] Detección de inactividad genera alertas solo para inactivos en trámite >= 168 h y omite recientes, sin entrante y estados finales", async () => {
  const semilla = cargarSemillaAmpliada();
  const aspirantesJson = JSON.parse(
    readFileSync(path.join(ROOT, "datos-semilla/aspirantes.json"), "utf8")
  );
  const mapaAspirantes = new Map(aspirantesJson.aspirantes.map((a) => [a.id, a]));
  const aliasAId = {
    "colab-001": "00000252115",
    "colab-002": "00000233231",
    "colab-003": "00000247933",
    "colab-004": "00000235352",
    "colab-005": "00000252390",
  };

  const repoMensajeria = new RepositorioMensajeriaMemoria();
  const repoAlertas = new RepositorioAlertasMemoria();
  await aplicarSemillaAmpliada({
    repositorioMensajeria: repoMensajeria,
    repositorioAlertas: repoAlertas,
    semillaAmpliada: semilla,
  });

  const reloj = crearRelojControlable({ inicio: semilla.fechaReferencia, avanza: false });
  const deteccion = crearDeteccionInactividad({
    repositorio: repoAlertas,
    buscarUltimosEntrantes: (filtro) => repoMensajeria.ultimosEntrantesPorAspirante(filtro),
    resolverDestino: async (aspiranteId) => {
      const a = mapaAspirantes.get(aspiranteId);
      if (!a) return null;
      return {
        colaboradorId: a.colaboradorId ? (aliasAId[a.colaboradorId] ?? a.colaboradorId) : null,
        campus: a.campus ?? null,
        estadoSolicitud: a.estadoSolicitud,
      };
    },
    reloj: () => reloj.ahora(),
  });

  const resumen = await deteccion.ejecutar();
  assert.equal(resumen.creadas, semilla.inactivos.debenGenerarAlerta.length);
  assert.equal(resumen.errores, 0);

  // Cada inactivo en trámite debe tener una alerta INACTIVIDAD pendiente.
  for (const esperado of semilla.inactivos.debenGenerarAlerta) {
    const pendientes = await repoAlertas.pendientesDeAspirante(esperado.aspiranteId);
    assert.ok(
      pendientes.some((a) => a.motivo === "INACTIVIDAD"),
      `Debía generar alerta INACTIVIDAD para ${esperado.aspiranteId}`
    );
  }

  // Recientes (< 168 h), sin entrante, aceptados y rechazados NO generan alerta INACTIVIDAD.
  const omitidos = [
    ...semilla.inactivos.noDebenGenerarAlerta.map((x) => x.aspiranteId),
    ...semilla.aceptados.aspirantesAceptados.map((x) => x.aspiranteId),
    ...semilla.aceptados.aspirantesRechazados.map((x) => x.aspiranteId),
  ];
  for (const aspiranteId of omitidos) {
    const pendientes = await repoAlertas.pendientesDeAspirante(aspiranteId);
    assert.equal(
      pendientes.some((a) => a.motivo === "INACTIVIDAD"),
      false,
      `NO debía generar alerta INACTIVIDAD para ${aspiranteId}`
    );
  }
});

// =============================================================================
// 5. Preparatorias y FAQ ampliadas + ConsultarFaqBotCasoUso (HU 10 / HU 4-11)
// =============================================================================

test("[BASE-16] Preparatorias y FAQ ampliadas pasan validadores de dominio y casos de consulta del bot", async () => {
  const conocimientoBase = JSON.parse(
    readFileSync(path.join(ROOT, "datos-semilla/conocimiento.json"), "utf8")
  );
  const semilla = cargarSemillaAmpliada();

  for (const prep of conocimientoBase.preparatorias) {
    assert.doesNotThrow(() => validarPreparatoria(prep));
  }
  for (const preg of semilla.conocimientoAmpliado.preguntasFaq) {
    assert.doesNotThrow(() => validarPreguntaFaq(preg));
  }

  const repoConocimiento = new RepositorioConocimientoMemoria();
  await aplicarSemillaAmpliada({
    repositorioConocimiento: repoConocimiento,
    semillaAmpliada: semilla,
  });

  const consultarBot = new ConsultarFaqBotCasoUso({ repositorio: repoConocimiento });
  for (const caso of semilla.conocimientoAmpliado.consultasPruebaBot) {
    const resp = await consultarBot.ejecutar({
      pregunta: caso.pregunta,
      programaOProceso: caso.programaOProceso,
    });
    assert.equal(resp.respuestaUtilizable, caso.esperado.respuestaUtilizable, `Fallo en ${caso.id}`);
    assert.equal(resp.motivo, caso.esperado.motivo, `Motivo inesperado en ${caso.id}`);
    if (caso.esperado.preguntaId) {
      assert.equal(resp.coincidencia?.preguntaId, caso.esperado.preguntaId, `Pregunta inesperada en ${caso.id}`);
    }
  }
});

// =============================================================================
// 6. Arranque HTTP con crearServidor({ semillaAmpliada: true }) y bloqueo en producción
// =============================================================================

test("[BASE-16] crearServidor({ semillaAmpliada: true }) expone conversaciones y alertas ampliadas, y bloquea env var en producción", async () => {
  assert.equal(semillaAmpliadaActiva({ SIRA_SEMILLA_AMPLIADA: "true", NODE_ENV: "development" }), true);
  assert.equal(semillaAmpliadaActiva({ SIRA_SEMILLA_AMPLIADA: "true", NODE_ENV: "production" }), false);
  assert.equal(semillaAmpliadaActiva({ SIRA_SEMILLA_AMPLIADA: "false", NODE_ENV: "development" }), false);

  // Con NODE_ENV=production y solo env var, crearServidor() no aplica la semilla ampliada.
  const prevNodeEnv = process.env.NODE_ENV;
  const prevFlag = process.env.SIRA_SEMILLA_AMPLIADA;
  process.env.NODE_ENV = "production";
  process.env.SIRA_SEMILLA_AMPLIADA = "true";
  try {
    const servidorProd = crearServidor();
    assert.equal(servidorProd.semillaAmpliadaPromesa, null);
    servidorProd.close();
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevFlag === undefined) delete process.env.SIRA_SEMILLA_AMPLIADA;
    else process.env.SIRA_SEMILLA_AMPLIADA = prevFlag;
  }

  // Con opciones.semillaAmpliada = true, arranca y sirve conversaciones y alertas por HTTP.
  const reloj = crearRelojControlable({ inicio: "2026-12-07T10:00:00-07:00", avanza: false });
  const servidor = crearServidor({ semillaAmpliada: true, relojControlable: reloj });
  await servidor.semillaAmpliadaPromesa;
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const puerto = servidor.address().port;

  try {
    const cookie = await iniciarColaborador(puerto, "00000252115");

    const respChat = await fetch(`http://127.0.0.1:${puerto}/api/v1/chat/conversaciones`, {
      headers: { Cookie: cookie },
    });
    assert.equal(respChat.status, 200);
    const dataChat = await respChat.json();
    const idsChat = new Set((dataChat.conversaciones || []).map((c) => c.id));
    assert.ok(idsChat.has("11111111-1111-4111-8111-000000000005"));
    assert.ok(idsChat.has("11111111-1111-4111-8111-000000000006"));

    const respAlertas = await fetch(`http://127.0.0.1:${puerto}/api/v1/alertas`, {
      headers: { Cookie: cookie },
    });
    assert.equal(respAlertas.status, 200);
    const dataAlertas = await respAlertas.json();
    const combinada = (dataAlertas.alertas || []).find(
      (a) => a.id === "55555555-5555-4555-8555-000000000001"
    );
    assert.ok(combinada, "Debe aparecer la alerta combinada pendiente del colaborador");
    assert.equal(combinada.motivo, "SOLICITUD_HUMANA");
    assert.deepEqual(
      combinada.motivosComplementarios.map((m) => (typeof m === "string" ? m : m.motivo)),
      ["CONTINGENCIA_BOT"]
    );
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
});

// =============================================================================
// 7. Validación estructural del script SQL 13_semilla_ampliada_sprint3.sql
// =============================================================================

test("[BASE-16] datos-semilla/13_semilla_ampliada_sprint3.sql es idempotente, cubre los 3 esquemas y no usa DROP/TRUNCATE", () => {
  const sql = readFileSync(
    path.join(ROOT, "datos-semilla/13_semilla_ampliada_sprint3.sql"),
    "utf8"
  );

  const sqlSinComentarios = sql.replace(/^--.*$/gm, "");
  assert.match(sqlSinComentarios, /\bBEGIN;/);
  assert.match(sqlSinComentarios, /\bCOMMIT;/);
  assert.doesNotMatch(sqlSinComentarios, /\b(DROP|TRUNCATE)\b/i);

  for (const tabla of [
    "mensajeria.conversacion",
    "mensajeria.mensaje",
    "mensajeria.intervencion",
    "alertas.alerta",
    "alertas.alerta_llave",
    "alertas.alerta_historial",
    "conocimiento.preparatoria_documento",
    "conocimiento.preparatoria_tramite",
    "conocimiento.faq_categoria",
    "conocimiento.faq_pregunta",
  ]) {
    assert.ok(sql.includes(`INSERT INTO ${tabla}`), `Falta INSERT INTO ${tabla}`);
  }

  assert.ok((sql.match(/ON CONFLICT[\s\S]*?DO NOTHING;/g) || []).length >= 9);
  assert.match(sql, /WHERE NOT EXISTS/);
});
