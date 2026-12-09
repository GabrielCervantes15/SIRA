import test from 'node:test';
import assert from 'node:assert/strict';
import { calcular, indicador } from '../prototipos/metricas/reglas.js';

const PERIODO = '2027-1';
const PERIODO_ALTERNO = '2027-2';
const filtros = { periodo: PERIODO };

// Fixture sintético controlado conforme al oráculo de EQ-184.
// No representa datos institucionales ni sustituye la aceptación del PO.
const expedientes = Array.from({ length: 100 }, (_, i) => ({
  id: `asp-${String(i + 1).padStart(3, '0')}`,
  periodo: PERIODO,
  campus: i < 80 ? 'Obregón' : 'Guaymas',
  carrera: i < 80 ? 'Ingeniería en Software' : 'Ingeniería Industrial',
  colaboradorId: i < 20 ? 'c1' : i < 50 ? 'c2' : i < 75 ? 'c3' : i < 90 ? 'c4' : null,
  estado: i < 30 ? 'ACEPTADA'
    : i < 40 ? 'RECHAZADA'
      : i < 60 ? 'RECIBIDA'
        : i < 90 ? 'EN_REVISION'
          : 'CONSTANCIA_RECHAZADA',
  // 75 aspirantes notificados; algunos tienen varios envíos, pero cuentan una vez.
  vecesNotificado: i < 75 ? 1 + (i % 3) : 0,
}));

const expedientesPeriodoAlterno = Array.from({ length: 5 }, (_, i) => ({
  id: `alt-${i + 1}`,
  periodo: PERIODO_ALTERNO,
  campus: 'Guaymas',
  carrera: 'Ingeniería Industrial',
  colaboradorId: 'c4',
  estado: 'RECIBIDA',
  vecesNotificado: 0,
}));

const todasLasOfertas = [
  { periodo: PERIODO, campus: 'Obregón', carrera: 'Ingeniería en Software', cupo: 100 },
  { periodo: PERIODO, campus: 'Guaymas', carrera: 'Ingeniería Industrial', cupo: 50 },
  // Oferta sin aspirantes: debe seguir sumando al cupo del periodo.
  { periodo: PERIODO, campus: 'Navojoa', carrera: 'Ingeniería en Software', cupo: 50 },
  { periodo: PERIODO_ALTERNO, campus: 'Guaymas', carrera: 'Ingeniería Industrial', cupo: 20 },
];

const conjunto = [...expedientes, ...expedientesPeriodoAlterno];
const calcularPeriodo = (registros = conjunto, ofertas = todasLasOfertas, filtrosConsulta = filtros, opciones) =>
  calcular(registros, ofertas, filtrosConsulta, opciones);
const metricas = resultado => Object.fromEntries(resultado.metricas.map(m => [m.id, m]));

test('[EQ-190 CP-HU11-01] reproduce el oráculo de seis métricas de EQ-184', () => {
  const r = calcularPeriodo();
  const m = metricas(r);
  assert.equal(r.total, 100);
  assert.equal(r.aceptadas, 30);
  assert.equal(r.rechazadas, 10);
  assert.equal(r.pendientes, 60);
  assert.equal(r.concluidas, 40);
  assert.equal(r.notificados, 75);
  assert.deepEqual(['M01', 'M02', 'M03', 'M04', 'M05', 'M06'].map(id => m[id].porcentaje), [15, 30, 10, 40, 60, 75]);
  assert.deepEqual(['M01', 'M02', 'M03', 'M04', 'M05', 'M06'].map(id => [m[id].numerador, m[id].denominador]), [
    [30, 200], [30, 100], [10, 100], [40, 100], [60, 100], [75, 100],
  ]);
});

test('[EQ-190 CP-HU11-02] cuenta cada expediente una sola vez aunque existan eventos o envíos repetidos', () => {
  const normal = calcularPeriodo();
  const repetidos = calcularPeriodo([...conjunto, ...expedientes, ...expedientesPeriodoAlterno]);
  assert.deepEqual(repetidos, normal);
});

test('[EQ-190 CP-HU11-03] combina periodo, campus y carrera mediante intersección', () => {
  const r = calcularPeriodo(conjunto, todasLasOfertas, {
    periodo: PERIODO,
    campus: 'Obregón',
    carrera: 'Ingeniería en Software',
  });
  assert.equal(r.total, 80);
  assert.equal(r.aceptadas, 30);
  assert.equal(r.rechazadas, 10);
  assert.equal(r.pendientes, 40);
});

test('[EQ-190 CP-HU11-04] filtra por colaborador y declara M01 como no aplicable', () => {
  const r = calcularPeriodo(conjunto, todasLasOfertas, {
    periodo: PERIODO,
    campus: 'Guaymas',
    carrera: 'Ingeniería Industrial',
    colaboradorId: 'c4',
  });
  const m = metricas(r);
  assert.equal(r.total, 10);
  assert.equal(r.pendientes, 10);
  assert.equal(m.M01.estado, 'NO_APLICA');
  assert.equal(m.M01.porcentaje, null);
  assert.equal(m.M05.porcentaje, 100);
});

test('[EQ-190 CP-HU11-05] el filtro sin asignar incluye solo expedientes sin colaborador', () => {
  const r = calcularPeriodo(conjunto, todasLasOfertas, { ...filtros, colaboradorId: 'sin-asignar' });
  assert.equal(r.total, 10);
  assert.equal(r.pendientes, 10);
  assert.equal(metricas(r).M01.estado, 'NO_APLICA');
});

test('[EQ-190 CP-HU11-06] suma ofertas con cupo aunque no tengan aspirantes', () => {
  const r = calcularPeriodo(conjunto, todasLasOfertas, {
    periodo: PERIODO,
    campus: 'Navojoa',
    carrera: 'Ingeniería en Software',
  });
  const m = metricas(r);
  assert.equal(r.total, 0);
  assert.equal(m.M01.numerador, 0);
  assert.equal(m.M01.denominador, 50);
  assert.equal(m.M01.porcentaje, 0);
  assert.equal(m.M02.estado, 'SIN_DATOS');
});

test('[EQ-190 CP-HU11-07] CONSTANCIA_RECHAZADA permanece pendiente y no es rechazo definitivo', () => {
  const soloConstancias = expedientes.filter(e => e.estado === 'CONSTANCIA_RECHAZADA');
  const r = calcularPeriodo(soloConstancias, todasLasOfertas, filtros);
  assert.equal(r.total, 10);
  assert.equal(r.rechazadas, 0);
  assert.equal(r.pendientes, 10);
  assert.equal(r.concluidas, 0);
  assert.equal(metricas(r).M03.porcentaje, 0);
  assert.equal(metricas(r).M05.porcentaje, 100);
});

test('[EQ-190 CP-HU11-08] M06 cuenta personas notificadas, no el total de envíos', () => {
  const r = calcularPeriodo();
  const m = metricas(r).M06;
  const sumaEnvios = expedientes.reduce((total, e) => total + e.vecesNotificado, 0);
  assert.ok(sumaEnvios > r.notificados);
  assert.equal(m.numerador, 75);
  assert.equal(m.denominador, 100);
  assert.equal(m.porcentaje, 75);
});

test('[EQ-190 CP-HU11-09] cupo faltante, incompleto o catálogo no confirmado deja M01 como N/D', () => {
  const ofertaNavojoa = todasLasOfertas.find(o => o.periodo === PERIODO && o.campus === 'Navojoa');
  const variantes = [
    { ofertas: todasLasOfertas.filter(o => o !== ofertaNavojoa), opciones: { catalogoCompleto: false } },
    { ofertas: todasLasOfertas.map(o => o === ofertaNavojoa ? { ...o, cupo: null } : o), opciones: undefined },
    { ofertas: [...todasLasOfertas, ofertaNavojoa], opciones: undefined },
  ];
  for (const variante of variantes) {
    const m = metricas(calcularPeriodo(conjunto, variante.ofertas, filtros, variante.opciones)).M01;
    assert.equal(m.estado, 'CUPO_SIN_CONFIGURAR');
    assert.equal(m.porcentaje, null);
  }
  const noConfirmado = metricas(calcularPeriodo(conjunto, todasLasOfertas, filtros, { catalogoCompleto: false })).M01;
  assert.equal(noConfirmado.estado, 'CUPO_SIN_CONFIGURAR');
  assert.equal(noConfirmado.porcentaje, null);
});

test('[EQ-190 CP-HU11-10] cupo explícitamente cero no se confunde con cupo faltante', () => {
  const ofertas = todasLasOfertas.map(o => o.periodo === PERIODO ? { ...o, cupo: 0 } : o);
  const m = metricas(calcularPeriodo(conjunto, ofertas)).M01;
  assert.equal(m.estado, 'CUPO_CERO');
  assert.equal(m.denominador, 0);
  assert.equal(m.porcentaje, null);
});

test('[EQ-190 CP-HU11-11] conserva porcentajes superiores a 100 cuando existe sobrecupo', () => {
  const ofertas = todasLasOfertas.map(o => o.periodo === PERIODO ? { ...o, cupo: 10 } : o);
  const m = metricas(calcularPeriodo(conjunto, ofertas)).M01;
  assert.equal(m.numerador, 30);
  assert.equal(m.denominador, 30);
  assert.equal(m.porcentaje, 100);
  const sobrecupo = todasLasOfertas.map(o => o.periodo === PERIODO ? { ...o, cupo: 5 } : o);
  const mSobre = metricas(calcularPeriodo(conjunto, sobrecupo)).M01;
  assert.equal(mSobre.porcentaje, 200);
  assert.equal(mSobre.motivo, 'Cupo superado');
});

test('[EQ-190 CP-HU11-12] denominador cero produce N/D y evita NaN o infinito', () => {
  const r = calcularPeriodo([], todasLasOfertas, filtros);
  const m = metricas(r);
  assert.equal(m.M01.porcentaje, 0);
  for (const id of ['M02', 'M03', 'M04', 'M05', 'M06']) {
    assert.equal(m[id].porcentaje, null);
    assert.equal(m[id].estado, 'SIN_DATOS');
    assert.ok(!Number.isNaN(m[id].porcentaje));
  }
});

test('[EQ-190 CP-HU11-13] un estado desconocido invalida las tasas de estado, no el conteo bruto ni M06', () => {
  const datos = [...conjunto];
  datos[40] = { ...datos[40], estado: 'ESTADO_NO_CATALOGADO' };
  const r = calcularPeriodo(datos);
  const m = metricas(r);
  assert.equal(r.estadosDesconocidos, 1);
  for (const id of ['M02', 'M03', 'M04', 'M05']) {
    assert.equal(m[id].estado, 'DATOS_INCONSISTENTES');
    assert.equal(m[id].porcentaje, null);
  }
  assert.equal(m.M06.porcentaje, 75);
});

test('[EQ-190 CP-HU11-14] el periodo alterno no mezcla aspirantes ni cupos de otro periodo', () => {
  const r = calcularPeriodo(conjunto, todasLasOfertas, { periodo: PERIODO_ALTERNO });
  const m = metricas(r);
  assert.equal(r.total, 5);
  assert.equal(r.pendientes, 5);
  assert.equal(m.M01.denominador, 20);
  assert.equal(m.M01.porcentaje, 0);
  assert.equal(m.M05.porcentaje, 100);
});

test('[EQ-190 CP-HU11-15] los porcentajes se redondean a dos decimales al final', () => {
  const m = indicador('TEST', 1, 3);
  assert.equal(m.porcentaje, 33.33);
});
