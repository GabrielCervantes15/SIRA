import { test } from "node:test";
import assert from "node:assert/strict";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { crearServicioCorreoSimulado } from "../src/modulos/notificaciones/servicio-correo-simulado.js";
import { crearConsumidorAlertaCreada, PATRON_ALERTA_CREADA } from "../src/modulos/notificaciones/consumidor-alerta.js";
import { crearServidor } from "../src/servidor.js";
import { crearDeteccionInactividad } from "../src/modulos/alertas/aplicacion/detectar-inactividad.js";
import { RepositorioAlertasMemoria } from "../src/modulos/alertas/infraestructura/repositorio-alertas-memoria.js";

const AHORA = new Date("2026-12-10T18:00:00.000Z");
const eventoAlerta = (overrides = {}) => ({
  eventId: "alerta-1:creada", tipo: PATRON_ALERTA_CREADA, version: 1,
  publicadoEn: AHORA.toISOString(),
  datos: {
    alertaId: "alerta-1", aspiranteId: "asp-001", colaboradorId: "00000252115",
    campus: "Campus Obregón Náinari", motivo: "SOLICITUD_HUMANA", motivosComplementarios: [],
    creadaEn: AHORA.toISOString(), ocurrioEn: AHORA.toISOString(), ...overrides,
  },
});

function crearConsumidor({ colaborador = { idInstitucional: "00000252115", nombreCompleto: "Sebastián Bórquez", correoInstitucional: "sebastian.borquez252115@potros.itson.edu.mx" }, aspirante = { id: "asp-001", nombreCompleto: "Carlos Mendoza Armenta" } } = {}) {
  const bus = crearBusEnMemoria();
  const servicioCorreo = crearServicioCorreoSimulado();
  const consumidor = crearConsumidorAlertaCreada({
    bus, servicioCorreo, resolverColaborador: async () => colaborador, obtenerAspirante: async () => aspirante,
    esperaBaseMs: 0, registrar: () => {},
  });
  return { bus, servicioCorreo, consumidor };
}

test("HU5 correo: una alerta nueva notifica al colaborador responsable", async () => {
  const { bus, servicioCorreo, consumidor } = crearConsumidor();
  await bus.publicar(PATRON_ALERTA_CREADA, eventoAlerta());
  await consumidor.esperarPendientes();
  const [correo] = servicioCorreo.bandeja();
  assert.equal(servicioCorreo.bandeja().length, 1);
  assert.equal(correo.para, "sebastian.borquez252115@potros.itson.edu.mx");
  assert.match(correo.asunto, /nueva alerta para Carlos Mendoza Armenta/i);
  assert.match(correo.texto, /Solicitud de atención humana/);
  assert.match(correo.texto, /Abrir SIRA/);
});

test("HU5 correo: reentregar el mismo evento no duplica el correo", async () => {
  const { servicioCorreo, consumidor } = crearConsumidor();
  await consumidor.manejar(eventoAlerta());
  const segundo = await consumidor.manejar(eventoAlerta());
  assert.equal(segundo.duplicado, true);
  assert.equal(servicioCorreo.bandeja().length, 1);
});

test("HU5 correo: una alerta de bandeja por campus sin responsable individual no se envía a todos", async () => {
  const { servicioCorreo, consumidor } = crearConsumidor();
  const resultado = await consumidor.manejar(eventoAlerta({ colaboradorId: null }));
  assert.deepEqual(resultado, { ok: false, motivo: "SIN_COLABORADOR_ASIGNADO" });
  assert.equal(servicioCorreo.bandeja().length, 0);
});

test("HU5 correo: sin correo institucional se registra el fallo sin afectar la alerta", async () => {
  const { servicioCorreo, consumidor } = crearConsumidor({ colaborador: { idInstitucional: "00000252115", correoInstitucional: null } });
  const resultado = await consumidor.manejar(eventoAlerta());
  assert.deepEqual(resultado, { ok: false, motivo: "SIN_CORREO" });
  assert.equal(servicioCorreo.bandeja().length, 0);
  assert.equal(consumidor.fallidos().length, 1);
});

test("HU5 integración: crear una solicitud humana genera alerta y correo al responsable", async () => {
  const servicioCorreo = crearServicioCorreoSimulado();
  const servidor = crearServidor({ reloj: () => AHORA, servicioCorreo });
  try {
    await servidor.modulos.bus.publicar("mensajeria.solicitud_humana_registrada", {
      eventId: "solicitud-humana-correo-1", tipo: "mensajeria.solicitud_humana_registrada", version: 1,
      publicadoEn: AHORA.toISOString(),
      datos: {
        aspiranteId: "asp-001", mensajeId: "mensaje-correo-1", conversacionId: "conv-correo-1",
        cicloId: "ciclo-correo-1", colaboradorId: "00000252115", ocurrioEn: AHORA.toISOString(),
        expresion: "Quiero hablar con un asesor", origen: "WHATSAPP",
      },
    });
    await servidor.modulos.notificaciones.consumidorAlerta.esperarPendientes();
    const correos = servicioCorreo.bandeja();
    assert.equal(correos.length, 1);
    assert.equal(correos[0].para, "sebastian.borquez252115@potros.itson.edu.mx");
    assert.match(correos[0].asunto, /Carlos Mendoza Armenta/);
    const pendientes = await servidor.alertas.repositorio.listarPendientes({ colaboradorId: "00000252115" });
    assert.equal(pendientes.total, 1);
    assert.equal(pendientes.alertas[0].estado, "PENDIENTE");
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
});

test("HU5 correo: una alerta nueva de inactividad también notifica al responsable", async () => {
  const servicioCorreo = crearServicioCorreoSimulado();
  const bus = crearBusEnMemoria();
  const consumidor = crearConsumidorAlertaCreada({
    bus, servicioCorreo,
    resolverColaborador: async () => ({ idInstitucional: "00000252115", nombreCompleto: "Sebastián Bórquez", correoInstitucional: "sebastian.borquez252115@potros.itson.edu.mx" }),
    obtenerAspirante: async () => ({ id: "asp-001", nombreCompleto: "Carlos Mendoza Armenta" }),
    esperaBaseMs: 0, registrar: () => {},
  });
  const repositorio = new RepositorioAlertasMemoria();
  const notificaciones = [];
  const deteccion = crearDeteccionInactividad({
    repositorio,
    reloj: () => AHORA,
    buscarUltimosEntrantes: async () => [{
      aspiranteId: "asp-001", conversacionId: "conv-inactividad-1", mensajeId: "mensaje-inactividad-1",
      fechaEnvio: new Date(AHORA.getTime() - 8 * 24 * 60 * 60 * 1000).toISOString(),
    }],
    resolverDestino: async () => ({ colaboradorId: "00000252115", campus: "Campus Obregón Náinari" }),
    alCrearAlerta: async (alerta) => bus.publicar(PATRON_ALERTA_CREADA, {
      eventId: `${alerta.id}:creada`, tipo: PATRON_ALERTA_CREADA, version: 1, publicadoEn: alerta.creadaEn,
      datos: { alertaId: alerta.id, aspiranteId: alerta.aspiranteId, colaboradorId: alerta.colaboradorId, motivo: alerta.motivo, creadaEn: alerta.creadaEn },
    }),
    registrarError: () => {},
  });
  try {
    const resumen = await deteccion.ejecutar();
    await consumidor.esperarPendientes();
    assert.equal(resumen.creadas, 1);
    assert.equal(servicioCorreo.bandeja().length, 1);
    assert.match(servicioCorreo.bandeja()[0].texto, /siete días sin enviar mensajes/i);
  } finally { consumidor.detener(); }
});
