import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ESTADOS,
  cajaDesbloqueada,
  puedeTomarConversacion,
  estadoAlTomar,
  estadoAlDevolver,
  puedeVerConversacion,
} from "./reglas.js";

test("HTTP 200/aceptación no desbloquea si el webhook sigue en PENDIENTE", () => {
  assert.equal(cajaDesbloqueada({ estado: ESTADOS.ACTIVA, primeraRespuestaBotEstado: "PENDIENTE" }), false);
});

test("la primera respuesta BOT_IA confirmada ENVIADO desbloquea la caja", () => {
  assert.equal(cajaDesbloqueada({ estado: ESTADOS.ACTIVA, primeraRespuestaBotEstado: "ENVIADO" }), true);
});

test("un mensaje FALLIDO no desbloquea la caja", () => {
  assert.equal(cajaDesbloqueada({ estado: ESTADOS.ACTIVA, primeraRespuestaBotEstado: "FALLIDO" }), false);
});

test("un mensaje entrante o de colaborador no sustituye la primera respuesta BOT_IA", () => {
  assert.equal(cajaDesbloqueada({ estado: ESTADOS.ACTIVA, primeraRespuestaBotTipo: "ASPIRANTE", primeraRespuestaBotEstado: "ENVIADO" }), false);
  assert.equal(cajaDesbloqueada({ estado: ESTADOS.ACTIVA, primeraRespuestaBotTipo: "COLABORADOR", primeraRespuestaBotEstado: "ENVIADO" }), false);
});

test("una conversación cerrada nunca habilita el compositor", () => {
  assert.equal(cajaDesbloqueada({ estado: ESTADOS.CERRADA, primeraRespuestaBotEstado: "ENVIADO" }), false);
});

test("un actor no autorizado no puede usar la caja", () => {
  assert.equal(cajaDesbloqueada({ estado: ESTADOS.ACTIVA, primeraRespuestaBotEstado: "ENVIADO", actorAutorizado: false }), false);
});

test("la caja se bloquea si otro actor humano conserva el control", () => {
  assert.equal(cajaDesbloqueada({
    estado: ESTADOS.EN_ATENCION_HUMANA,
    primeraRespuestaBotEstado: "ENVIADO",
    controlHumanoId: "colaborador-02",
    actorId: "colaborador-01",
  }), false);
});

test("el colaborador asignado puede tomar una conversación pendiente", () => {
  assert.equal(puedeTomarConversacion({
    estado: ESTADOS.PENDIENTE_ASESOR,
    actorId: "colaborador-01",
    actorRol: "COLABORADOR",
    colaboradorAsignadoId: "colaborador-01",
  }), true);
});

test("abrir el chat no equivale a tomar la conversación", () => {
  assert.equal(ESTADOS.PENDIENTE_ASESOR, "PENDIENTE_ASESOR");
  assert.equal(estadoAlTomar(), ESTADOS.EN_ATENCION_HUMANA);
});

test("un administrador necesita permiso explícito y mismo campus", () => {
  assert.equal(puedeTomarConversacion({
    estado: ESTADOS.PENDIENTE_ASESOR,
    actorId: "admin-01",
    actorRol: "ADMIN",
    mismoCampus: true,
    permisoIntervencion: true,
  }), true);
  assert.equal(puedeTomarConversacion({
    estado: ESTADOS.PENDIENTE_ASESOR,
    actorId: "admin-02",
    actorRol: "ADMIN",
    mismoCampus: false,
    permisoIntervencion: true,
  }), false);
  assert.equal(puedeTomarConversacion({
    estado: ESTADOS.PENDIENTE_ASESOR,
    actorId: "admin-03",
    actorRol: "ADMIN",
    mismoCampus: true,
    permisoIntervencion: false,
  }), false);
});

test("la bandeja sin asignar no se muestra a un colaborador cualquiera", () => {
  assert.equal(puedeVerConversacion({ actorRol: "COLABORADOR", esPropietario: false, sinAsignar: true }), false);
});

test("un administrador autorizado del mismo campus puede ver una conversación sin asignar", () => {
  assert.equal(puedeVerConversacion({ actorRol: "ADMIN", mismoCampus: true, permisoIntervencion: true, sinAsignar: true }), true);
});

test("la intervención administrativa sin asignación regresa a PENDIENTE_ASESOR", () => {
  assert.equal(estadoAlDevolver({ intervencionAdministrativa: true, colaboradorAsignadoId: null }), ESTADOS.PENDIENTE_ASESOR);
});

test("la intervención administrativa con asignación restaura el estado previo", () => {
  assert.equal(estadoAlDevolver({
    intervencionAdministrativa: true,
    colaboradorAsignadoId: "colaborador-01",
    estadoPrevio: ESTADOS.ACTIVA,
  }), ESTADOS.ACTIVA);
});

test("el colaborador devuelve el control a IA y la conversación queda ACTIVA", () => {
  assert.equal(estadoAlDevolver({ intervencionAdministrativa: false }), ESTADOS.ACTIVA);
});


const htmlPrototipo = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const cssPrototipo = readFileSync(new URL("./estilos.css", import.meta.url), "utf8");
const jsPrototipo = readFileSync(new URL("./app.js", import.meta.url), "utf8");

test("el encabezado de conversación tiene el identificador que controla el acceso visual", () => {
  assert.match(htmlPrototipo, /<header[^>]*id="encabezado-conversacion"/);
});

test("el icono global de Mensajes es el único acceso al centro", () => {
  assert.equal((htmlPrototipo.match(/id="abrir-chat"/g) || []).length, 1);
  assert.match(htmlPrototipo, /aria-label="Abrir centro de mensajería"/);
});

test("el campo de escritura permanece en el DOM para poder mostrarse deshabilitado", () => {
  assert.match(htmlPrototipo, /id="texto-mensaje"/);
  assert.match(jsPrototipo, /input\.disabled = bloqueado/);
});

test("la capa del chat comienza debajo de los controles y la navegación de SIRA", () => {
  assert.match(cssPrototipo, /--alto-controles:\s*72px/);
  assert.match(cssPrototipo, /--alto-barra-superior:\s*54px/);
  assert.match(cssPrototipo, /inset:\s*calc\(var\(--alto-controles\) \+ var\(--alto-barra-superior\)\) 0 0/);
});

test("el dashboard de fondo presenta las tarjetas en una sola columna como en la referencia", () => {
  assert.match(cssPrototipo, /\.dashboard-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/s);
});
