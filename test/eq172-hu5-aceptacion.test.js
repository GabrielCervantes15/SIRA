/** EQ-172: recorridos de aceptación parcial de HU5 sobre módulos reales en memoria. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearServidor } from '../src/servidor.js';
import { crearBusEnMemoria } from '../src/compartido/eventos/bus-en-memoria.js';
import { crearRegistroEscolarSimulado, ESTADOS_SOLICITUD } from '../src/modulos/registro-escolar/index.js';
import { TIPO_ESTADO_CAMBIADO } from '../src/modulos/registro-escolar/eventos.js';
import { crearProveedorWhatsAppSimulado } from '../src/modulos/whatsapp/index.js';
import { crearAlerta, atenderAlerta, descartarAlerta, transferirAlerta, superaUmbralInactividad } from '../src/modulos/alertas/index.js';
import { pendientes, fechaSonora, tiempoRelativo, semillas, actores, descartar, resolver } from '../prototipos/panel-alertas/reglas.js';

const AHORA = Date.parse('2026-12-08T18:00:00Z');
const instante = (minutos = 0) => new Date(AHORA + minutos * 60000).toISOString();
const A = 'eq172-col-a';
const B = 'eq172-col-b';
const CAMPUS = 'Obregón';
const filtroA = { colaboradorId: A, campus: CAMPUS };
function alerta(id, cambios = {}) {
  const motivo = cambios.motivo ?? 'SOLICITUD_HUMANA';
  return crearAlerta({ id, aspiranteId: `asp-${id}`, colaboradorId: A, campus: CAMPUS,
    motivo, conversacionId: `conv-${id}`, cicloId: 'ciclo-1', mensajeId: `msg-${id}`,
    ultimoMensajeEntranteId: `entrante-${id}`, ocurrioEn: instante(-60), creadaEn: instante(-30), ...cambios });
}
function contexto() {
  const bus = crearBusEnMemoria();
  const servidor = crearServidor({ busEventos: bus, reloj: () => AHORA,
    proveedorWhatsApp: crearProveedorWhatsAppSimulado({ reloj: () => AHORA }) });
  return { bus, servidor, repo: servidor.alertas.repositorio };
}

test('[EQ-172 R1] registro, combinación, descarte y nuevo ciclo sin reabrir la ocurrencia anterior', async () => {
  const { repo } = contexto();
  const comun = { aspiranteId: 'asp-ciclo', conversacionId: 'conv-ciclo', mensajeId: 'msg-ciclo' };
  const contingencia = alerta('cont', { ...comun, motivo: 'CONTINGENCIA_BOT' });
  const humana = alerta('hum', comun);
  await repo.registrar(contingencia);
  const fusion = await repo.registrar(humana);
  assert.equal(fusion.alerta.id, contingencia.id);
  assert.equal(fusion.alerta.motivo, 'SOLICITUD_HUMANA');
  assert.deepEqual(fusion.alerta.motivosComplementarios, ['CONTINGENCIA_BOT']);
  assert.equal(await repo.contarPendientes(filtroA), 1);
  const repetida = await repo.registrar(alerta('repetida', { ...comun, mensajeId: 'msg-otra-peticion' }));
  assert.equal(repetida.creada, false);
  const consultada = await repo.obtener(contingencia.id);
  assert.equal(consultada.estado, 'PENDIENTE');
  await repo.guardarTransicion(descartarAlerta(consultada, { por: A, en: instante() }));
  assert.equal(await repo.contarPendientes(filtroA), 0);
  assert.equal((await repo.registrar(humana)).alerta.estado, 'DESCARTADA');
  assert.equal((await repo.registrar(contingencia)).creada, false);
  assert.equal(await repo.contarPendientes(filtroA), 0);
  const nueva = await repo.registrar(alerta('nuevo-ciclo', { ...comun, cicloId: 'ciclo-2', mensajeId: 'msg-nuevo-ciclo', creadaEn: instante(1), ocurrioEn: instante(1) }));
  assert.equal(nueva.creada, true);
  assert.equal(await repo.contarPendientes(filtroA), 1);
  assert.deepEqual((await repo.historial(contingencia.id)).map(h => h.accion), ['CREADA', 'COMBINADA', 'COMBINADA', 'DESCARTADA']);
});

test('[EQ-172 R2] bandejas, prioridad, paginación y transferencia sin duplicar', async () => {
  const { repo } = contexto();
  const antigua = alerta('hum-antigua', { creadaEn: instante(-50) });
  const reciente = alerta('hum-reciente');
  const bot = alerta('bot', { motivo: 'CONTINGENCIA_BOT', creadaEn: instante(-55) });
  const inactiva = alerta('inactiva', { motivo: 'INACTIVIDAD', creadaEn: instante(-59) });
  const ajena = alerta('ajena', { colaboradorId: B });
  const otroCampus = alerta('otro-campus', { colaboradorId: B, campus: 'Guaymas' });
  const sinAsignar = alerta('sin-asignar', { colaboradorId: null });
  for (const a of [inactiva, reciente, ajena, bot, antigua, otroCampus, sinAsignar]) await repo.registrar(a);
  const pagina = await repo.listarPendientes({ ...filtroA, limite: 2, desde: 0 });
  assert.equal(pagina.total, 4);
  assert.deepEqual(pagina.alertas.map(a => a.id), [antigua.id, reciente.id]);
  assert.deepEqual((await repo.listarPendientes({ ...filtroA, limite: 2, desde: 2 })).alertas.map(a => a.id), [bot.id, inactiva.id]);
  assert.equal(await repo.contarPendientes({ colaboradorId: B, campus: CAMPUS }), 1);
  assert.deepEqual((await repo.listarPendientes({ colaboradorId: null, campus: CAMPUS })).alertas.map(a => a.id), [sinAsignar.id]);
  await repo.guardarTransicion(transferirAlerta(antigua, { colaboradorNuevo: B, en: instante(), operacionId: 'eq172-transferencia' }));
  assert.equal(await repo.contarPendientes(filtroA), 3);
  assert.equal(await repo.contarPendientes({ colaboradorId: B, campus: CAMPUS }), 2);
  assert.equal((await repo.obtener(antigua.id)).colaboradorId, B);
  assert.deepEqual((await repo.historial(antigua.id)).map(h => h.accion), ['CREADA', 'TRANSFERIDA']);
  assert.equal((await repo.registrar(antigua)).creada, false);
  assert.equal((await repo.obtener(antigua.id)).colaboradorId, B);
});

test('[EQ-172 R3] Registro Escolar → bus → cierre de pendientes y conservación de historial', async () => {
  const { bus, repo } = contexto();
  const aceptada = 'asp-aceptada';
  const rechazada = 'asp-rechazada';
  const otras = 'asp-otra';
  const h = alerta('h', { aspiranteId: aceptada });
  const c = alerta('c', { aspiranteId: aceptada, motivo: 'CONTINGENCIA_BOT' });
  const i = alerta('i', { aspiranteId: aceptada, motivo: 'INACTIVIDAD' });
  const r = alerta('r', { aspiranteId: rechazada });
  const o = alerta('o', { aspiranteId: otras });
  for (const a of [h,c,i,r,o]) await repo.registrar(a);
  await repo.guardarTransicion(atenderAlerta(h, { accion: 'TOMAR_CONVERSACION', por: A, en: instante(-5) }));
  const escolar = crearRegistroEscolarSimulado({ bus, ahora: () => new Date(AHORA), solicitudes: [aceptada,rechazada,otras].map(aspiranteId => ({ aspiranteId, estado: ESTADOS_SOLICITUD.EN_REVISION, fechaEstado: instante(-100) })) });
  await escolar.simularCambioDeEstado({ aspiranteId: aceptada, estadoNuevo: ESTADOS_SOLICITUD.CONSTANCIA_RECHAZADA, motivoRechazo: 'documento incompleto' });
  assert.equal((await repo.pendientesDeAspirante(aceptada)).length, 2);
  await escolar.simularCambioDeEstado({ aspiranteId: aceptada, estadoNuevo: ESTADOS_SOLICITUD.ACEPTADA });
  const evento = bus.publicados().filter(e => e.routingKey === TIPO_ESTADO_CAMBIADO).at(-1).evento;
  for (const a of [c,i]) {
    const final = await repo.obtener(a.id);
    assert.equal(final.estado, 'CERRADA_AUTOMATICAMENTE');
    assert.equal(final.causaCierre, 'SOLICITUD_ACEPTADA');
    assert.equal(final.eventoCierreId, evento.eventId);
    assert.equal(final.cerradaEn, instante());
  }
  await bus.publicar(TIPO_ESTADO_CAMBIADO, evento);
  assert.equal((await repo.historial(c.id)).length, 2);
  await escolar.simularCambioDeEstado({ aspiranteId: rechazada, estadoNuevo: ESTADOS_SOLICITUD.RECHAZADA, motivoRechazo: 'rechazo definitivo' });
  assert.equal((await repo.obtener(r.id)).causaCierre, 'SOLICITUD_RECHAZADA');
  assert.equal((await repo.obtener(h.id)).estado, 'ATENDIDA');
  assert.equal((await repo.obtener(o.id)).estado, 'PENDIENTE');
  assert.equal(await repo.contarPendientes(filtroA), 1);
});

test('[EQ-172 R4] umbral de 168 h, atención por motivo y consistencia de reglas del prototipo', async () => {
  const { repo } = contexto();
  const siete = 7 * 24 * 60 * 60 * 1000;
  assert.equal(superaUmbralInactividad(new Date(AHORA - siete + 1), new Date(AHORA)), false);
  assert.equal(superaUmbralInactividad(new Date(AHORA - siete), new Date(AHORA)), true);
  assert.equal(superaUmbralInactividad(null, new Date(AHORA)), false);
  const inactiva = alerta('episodio', { motivo: 'INACTIVIDAD' });
  await repo.registrar(inactiva);
  assert.equal((await repo.registrar(alerta('episodio-duplicado', { aspiranteId: inactiva.aspiranteId, motivo: 'INACTIVIDAD', ultimoMensajeEntranteId: inactiva.ultimoMensajeEntranteId }))).creada, false);
  assert.throws(() => atenderAlerta(inactiva, { accion: 'TOMAR_CONVERSACION', por: A, en: instante() }), { codigo: 'ACCION_NO_VALIDA' });
  assert.equal((await repo.obtener(inactiva.id)).estado, 'PENDIENTE');
  await repo.guardarTransicion(atenderAlerta(inactiva, { accion: 'RESPUESTA_ENVIADA', por: A, en: instante() }));
  assert.equal(await repo.contarPendientes(filtroA), 0);
  const siguiente = alerta('episodio-nuevo', { aspiranteId: inactiva.aspiranteId, motivo: 'INACTIVIDAD', ultimoMensajeEntranteId: 'entrante-nuevo' });
  assert.equal((await repo.registrar(siguiente)).creada, true);
  const demo = semillas();
  assert.deepEqual(pendientes(demo, actores.A).map(a => a.id), ['a4','a1','a2','a3']);
  assert.equal(descartar(demo, 'b1', actores.A, true), demo);
  assert.equal(descartar(demo, 'a1', actores.A, false), demo);
  assert.equal(resolver(demo, 'a2', actores.A, 'FALLIDO'), demo);
  assert.equal(pendientes(resolver(demo, 'a2', actores.A, 'ENVIADO'), actores.A).length, 3);
  assert.equal(tiempoRelativo(instante(-60), instante()), 'Hace 1 hora');
  assert.equal(fechaSonora(instante()), new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Hermosillo' }).format(new Date(AHORA)));
});
