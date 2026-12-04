/**
 * BASE-17 (EQ-126) · Reloj controlable y zona horaria única (Sonora).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ZONA_HORARIA_INSTITUCIONAL, crearRelojControlable, crearRelojDesdeEntorno, crearRelojSistema,
  duracionEnMs, formatearEnZona, partesEnZona,
} from "../src/compartido/tiempo/reloj.js";
import { ZONA_HORARIA_INSTITUCIONAL as ZONA_HU9 } from "../src/modulos/mensajes/dominio/repositorio-configuracion.js";
import { TIPO_EVENTO_RELOJ_CAMBIADO } from "../src/compartido/tiempo/rutas-reloj.js";
import { crearServidor } from "../src/servidor.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";

const LUNES_0759_SONORA = "2026-12-07T07:59:00-07:00";

/** Reloj real falso que avanzamos a mano. */
function baseManual(inicio = Date.parse("2026-12-04T21:00:00Z")) {
  let ms = inicio;
  const base = () => ms;
  base.pasar = (delta) => { ms += delta; };
  return base;
}

// ---------------------------------------------------------------------------
// Zona horaria
// ---------------------------------------------------------------------------
test("[BASE-17] Zona única: America/Hermosillo, la misma que usa HU 9", () => {
  assert.equal(ZONA_HORARIA_INSTITUCIONAL, "America/Hermosillo");
  assert.equal(ZONA_HU9, ZONA_HORARIA_INSTITUCIONAL);
});

test("[BASE-17] partesEnZona convierte a hora de Sonora (UTC-7 todo el año, sin horario de verano)", () => {
  const invierno = partesEnZona("2026-12-07T15:00:00Z");
  assert.deepEqual([invierno.fecha, invierno.horaTexto, invierno.nombreDia], ["2026-12-07", "08:00", "lunes"]);
  const verano = partesEnZona("2026-07-06T15:00:00Z");
  assert.equal(verano.horaTexto, "08:00", "en julio sigue siendo UTC-7");
  const cambioDeDia = partesEnZona("2026-12-08T03:30:00Z");
  assert.deepEqual([cambioDeDia.fecha, cambioDeDia.horaTexto, cambioDeDia.diaSemana], ["2026-12-07", "20:30", 1]);
  assert.equal(formatearEnZona("2026-12-07T15:00:00Z"), "lunes 07/12/2026 08:00 (America/Hermosillo)");
});

// ---------------------------------------------------------------------------
// Reloj controlable
// ---------------------------------------------------------------------------
test("[BASE-17] Reloj del sistema: no es controlable y da la hora real", () => {
  const reloj = crearRelojSistema();
  const antes = Date.now();
  const ahora = reloj.ahora().getTime();
  assert.ok(ahora >= antes && ahora <= Date.now());
  assert.deepEqual([reloj.controlable, reloj.estado().simulado], [false, false]);
});

test("[BASE-17] Fijar, avanzar, pausar, reanudar y restablecer", () => {
  const base = baseManual();
  const reloj = crearRelojControlable({ base });
  assert.equal(reloj.ahora().getTime(), base());

  reloj.fijar(LUNES_0759_SONORA);
  assert.equal(partesEnZona(reloj.ahora()).horaTexto, "07:59");
  base.pasar(60_000);
  assert.equal(partesEnZona(reloj.ahora()).horaTexto, "08:00", "con avanza=true el tiempo simulado sigue corriendo");

  reloj.avanzar({ dias: 7 });
  assert.equal(partesEnZona(reloj.ahora()).fecha, "2026-12-14");
  reloj.avanzar({ horas: -1, minutos: -30 });
  assert.equal(partesEnZona(reloj.ahora()).horaTexto, "06:30");

  reloj.pausar();
  const congelado = reloj.ahora().getTime();
  base.pasar(3_600_000);
  assert.equal(reloj.ahora().getTime(), congelado, "en pausa no corre");
  reloj.avanzar({ minutos: 5 });
  assert.equal(reloj.ahora().getTime(), congelado + 300_000, "en pausa se puede avanzar a mano");

  reloj.reanudar();
  base.pasar(1_000);
  assert.equal(reloj.ahora().getTime(), congelado + 301_000);

  reloj.restablecer();
  assert.equal(reloj.ahora().getTime(), base());
  assert.deepEqual([reloj.estado().simulado, reloj.estado().avanza], [false, true]);
});

test("[BASE-17] fijar con avanza=false congela; el estado lo informa con hora local", () => {
  const reloj = crearRelojControlable({ base: baseManual() });
  reloj.fijar(LUNES_0759_SONORA, { avanza: false });
  const estado = reloj.estado();
  assert.deepEqual([estado.controlable, estado.simulado, estado.avanza], [true, true, false]);
  assert.equal(estado.ahora, "2026-12-07T14:59:00.000Z");
  assert.equal(estado.horaLocal, "lunes 07/12/2026 07:59 (America/Hermosillo)");
  assert.equal(estado.zonaHoraria, "America/Hermosillo");
});

test("[BASE-17] Cada cambio avisa a los oyentes (para tareas programadas) y ahora() devuelve copias", () => {
  const reloj = crearRelojControlable({ base: baseManual(), inicio: LUNES_0759_SONORA, avanza: false });
  const cambios = [];
  const dejar = reloj.alCambiar((c) => cambios.push(c));
  reloj.alCambiar(() => { throw new Error("un oyente que falla no detiene a los demás"); });
  reloj.avanzar({ dias: 7 });
  dejar();
  reloj.avanzar({ dias: 1 });
  assert.equal(cambios.length, 1);
  assert.deepEqual(cambios[0], { motivo: "AVANZAR", anterior: "2026-12-07T14:59:00.000Z", ahora: "2026-12-14T14:59:00.000Z" });

  const fecha = reloj.ahora();
  fecha.setFullYear(1990);
  assert.equal(reloj.ahora().getUTCFullYear(), 2026);
});

test("[BASE-17] Entradas inválidas se rechazan con un código claro", () => {
  const reloj = crearRelojControlable({ base: baseManual() });
  for (const malo of ["mañana", "", null, undefined, "2026-13-45"]) {
    assert.throws(() => reloj.fijar(malo), { codigo: "INSTANTE_INVALIDO" }, String(malo));
  }
  for (const mala of [{}, { horas: 0 }, { semanas: 1 }, { horas: "2" }, { dias: Infinity }, { dias: 400 }, [], null]) {
    assert.throws(() => duracionEnMs(mala), { codigo: "DURACION_INVALIDA" }, JSON.stringify(mala));
  }
  assert.equal(duracionEnMs({ dias: 1, horas: 2, minutos: 3, segundos: 4 }), 93_784_000);
});

test("[BASE-17] Por entorno: solo es controlable con SIRA_RELOJ_CONTROLABLE=true y fuera de producción", () => {
  const base = baseManual();
  assert.equal(crearRelojDesdeEntorno({}).controlable, false);
  assert.equal(crearRelojDesdeEntorno({ SIRA_RELOJ_CONTROLABLE: "true", NODE_ENV: "production" }).controlable, false);
  const dev = crearRelojDesdeEntorno({ SIRA_RELOJ_CONTROLABLE: "true", SIRA_RELOJ_INICIO: LUNES_0759_SONORA, SIRA_RELOJ_AVANZA: "false" }, { base });
  assert.equal(dev.controlable, true);
  base.pasar(10_000);
  assert.equal(dev.ahora().toISOString(), "2026-12-07T14:59:00.000Z");
  assert.throws(() => crearRelojDesdeEntorno({ SIRA_RELOJ_CONTROLABLE: "true", SIRA_RELOJ_INICIO: "ayer" }), { codigo: "INSTANTE_INVALIDO" });
});

// ---------------------------------------------------------------------------
// Servidor: API del reloj y efecto en las reglas de horario
// ---------------------------------------------------------------------------
async function conServidor(opciones, fn) {
  const bus = crearBusEnMemoria();
  const eventos = [];
  bus.suscribir("sistema.#", (evento, routingKey) => { eventos.push({ routingKey, evento }); });
  const servidor = crearServidor({ port: 0, bus, colaEnvioWhatsApp: { mensajesPorSegundo: 10_000 }, ...opciones });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const login = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: "00000252115", password: "Password123!" }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const llamar = async (metodo, ruta, cuerpo, conSesion = true) => {
    const r = await fetch(base + ruta, {
      method: metodo,
      headers: { ...(conSesion ? { Cookie: cookie } : {}), ...(cuerpo !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: cuerpo === undefined ? undefined : (typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo)),
    });
    return { status: r.status, json: await r.json() };
  };
  try { await fn({ llamar, eventos, servidor }); } finally { await new Promise((resolve) => servidor.close(resolve)); }
}

test("[BASE-17] API: sin reloj controlable se puede consultar la hora, pero no moverla", async () => {
  await conServidor({ relojControlable: crearRelojSistema() }, async ({ llamar }) => {
    assert.equal((await llamar("GET", "/api/v1/reloj", undefined, false)).status, 401);
    const estado = await llamar("GET", "/api/v1/reloj");
    assert.deepEqual([estado.status, estado.json.controlable, estado.json.zonaHoraria], [200, false, "America/Hermosillo"]);
    for (const [metodo, ruta, cuerpo] of [["PUT", "/api/v1/reloj", { instante: LUNES_0759_SONORA }], ["POST", "/api/v1/reloj/avanzar", { dias: 1 }], ["DELETE", "/api/v1/reloj"]]) {
      const r = await llamar(metodo, ruta, cuerpo);
      assert.deepEqual([r.status, r.json.codigo], [404, "RELOJ_NO_CONTROLABLE"], `${metodo} ${ruta}`);
    }
  });
});

test("[BASE-17] API: fijar la hora cambia el horario de HU 9 al instante y publica el evento", async () => {
  const reloj = crearRelojControlable({ inicio: LUNES_0759_SONORA, avanza: false });
  await conServidor({ relojControlable: reloj }, async ({ llamar, eventos }) => {
    const vistaPrevia = "/api/v1/disparo-mensajes/vista-previa?semaforos=ROJO,NARANJA&carreras=Ingeniería%20en%20Software&inactividadValor=1&inactividadUnidad=DIAS";
    assert.equal((await llamar("GET", vistaPrevia)).json.dentroDeHorario, false, "07:59: antes de abrir");

    const avanzado = await llamar("POST", "/api/v1/reloj/avanzar", { minutos: 1 });
    assert.deepEqual([avanzado.status, avanzado.json.horaLocal, avanzado.json.motivo], [200, "lunes 07/12/2026 08:00 (America/Hermosillo)", "AVANZAR"]);
    assert.equal((await llamar("GET", vistaPrevia)).json.dentroDeHorario, true, "08:00: abierto");

    const sabado = await llamar("PUT", "/api/v1/reloj", { instante: "2026-12-12T10:00:00-07:00" });
    assert.equal(sabado.json.horaLocal, "sábado 12/12/2026 10:00 (America/Hermosillo)");
    assert.equal((await llamar("GET", vistaPrevia)).json.dentroDeHorario, false, "sábado: cerrado");

    assert.equal(eventos.length, 2);
    assert.equal(eventos[0].routingKey, TIPO_EVENTO_RELOJ_CAMBIADO);
    assert.deepEqual(eventos[1].evento.datos, {
      motivo: "FIJAR", anterior: "2026-12-07T15:00:00.000Z", ahora: "2026-12-12T17:00:00.000Z",
      zonaHoraria: "America/Hermosillo", cambiadoPor: "00000252115",
    });

    const real = await llamar("DELETE", "/api/v1/reloj");
    assert.deepEqual([real.status, real.json.simulado], [200, false]);
  });
});

test("[BASE-17] API: adelantar días no cierra la sesión (las sesiones usan la hora real)", async () => {
  const reloj = crearRelojControlable({ inicio: LUNES_0759_SONORA });
  await conServidor({ relojControlable: reloj, duracionSesionMs: 60_000 }, async ({ llamar }) => {
    assert.equal((await llamar("POST", "/api/v1/reloj/avanzar", { dias: 30 })).status, 200);
    assert.equal((await llamar("GET", "/api/v1/auth/session")).status, 200);
    assert.equal((await llamar("POST", "/api/v1/reloj/pausar", {})).json.avanza, false);
    assert.equal((await llamar("POST", "/api/v1/reloj/reanudar", {})).json.avanza, true);
  });
});

test("[BASE-17] API: entradas inválidas responden 400 sin mover el reloj", async () => {
  const reloj = crearRelojControlable({ inicio: LUNES_0759_SONORA, avanza: false });
  await conServidor({ relojControlable: reloj }, async ({ llamar, eventos }) => {
    const casos = [
      ["PUT", "/api/v1/reloj", { instante: "mañana" }, "INSTANTE_INVALIDO"],
      ["PUT", "/api/v1/reloj", {}, "INSTANTE_INVALIDO"],
      ["PUT", "/api/v1/reloj", { instante: LUNES_0759_SONORA, avanza: "no" }, "AVANZA_INVALIDO"],
      ["POST", "/api/v1/reloj/avanzar", { semanas: 1 }, "DURACION_INVALIDA"],
      ["POST", "/api/v1/reloj/avanzar", { dias: "7" }, "DURACION_INVALIDA"],
      ["POST", "/api/v1/reloj/avanzar", "{no es json", "JSON_INVALIDO"],
      ["POST", "/api/v1/reloj/avanzar", [1, 2], "JSON_INVALIDO"],
    ];
    for (const [metodo, ruta, cuerpo, codigo] of casos) {
      const r = await llamar(metodo, ruta, cuerpo);
      assert.deepEqual([r.status, r.json.codigo], [400, codigo], JSON.stringify(cuerpo));
    }
    assert.equal((await llamar("POST", "/api/v1/reloj/avanzar", { relleno: "x".repeat(5_000) })).status, 413);
    assert.equal((await llamar("PATCH", "/api/v1/reloj", {})).status, 404);
    assert.equal(reloj.ahora().toISOString(), "2026-12-07T14:59:00.000Z");
    assert.equal(eventos.length, 0);
  });
});

test("[BASE-17] Las pruebas existentes que inyectan reloj siguen funcionando igual", async () => {
  const fijo = Date.parse("2026-12-07T15:00:00Z");
  await conServidor({ reloj: () => fijo }, async ({ llamar }) => {
    const estado = await llamar("GET", "/api/v1/reloj");
    assert.deepEqual([estado.json.controlable, estado.json.ahora], [false, "2026-12-07T15:00:00.000Z"]);
  });
});
