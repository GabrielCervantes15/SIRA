/**
 * EQ-183 / HU7 — pruebas adicionales sobre la línea base disponible.
 *
 * HU7 aún depende de EQ-179..EQ-182 para la reactivación completa. Las pruebas
 * pendientes se registran como TODO y no se presentan como aceptación aprobada.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearServidor } from '../src/servidor.js';
import { crearBusEnMemoria } from '../src/compartido/eventos/bus-en-memoria.js';
import { validarDuracionBaja } from '../src/modulos/colaboradores/dominio/validaciones-baja.js';
import { ConfirmarBajaCasoUso } from '../src/modulos/colaboradores/aplicacion/confirmar-baja.caso-uso.js';
import { RepositorioColaboradoresMemoria } from '../src/modulos/colaboradores/infraestructura/repositorio-colaboradores-memoria.js';

const ADMIN = { identificador: '00000100001', password: 'AdminPassword2026!' };
const NAINARI_1 = '00000252115';

async function conServidor(opciones, ejecutar) {
  const servidor = crearServidor(opciones);
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    await ejecutar({ base });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

async function login(base) {
  const respuesta = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ADMIN),
  });
  assert.equal(respuesta.status, 200);
  return respuesta.headers.get('set-cookie').split(';')[0];
}

function postBaja(base, cookie) {
  return fetch(`${base}/api/v1/colaboradores/${NAINARI_1}/baja`, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ tipo: 'indefinido' }),
  });
}

test('EQ-183 U1: acepta baja por periodo cuyo fin es hoy o posterior y baja indefinida', () => {
  const hoy = '2026-12-09';
  assert.deepEqual(
    validarDuracionBaja({ tipo: 'periodo', inicio: hoy, fin: hoy }, hoy),
    { indefinida: false, desde: hoy, hasta: hoy },
  );
  assert.deepEqual(
    validarDuracionBaja({ tipo: 'periodo', inicio: '2026-12-15', fin: '2026-12-20' }, hoy),
    { indefinida: false, desde: '2026-12-15', hasta: '2026-12-20' },
  );
  assert.deepEqual(
    validarDuracionBaja({ tipo: 'indefinido' }, hoy),
    { indefinida: true, desde: hoy, hasta: null },
  );
});

test('EQ-183 I1: dos bajas concurrentes del mismo colaborador producen una sola confirmación y un solo evento', async () => {
  const bus = crearBusEnMemoria();
  const eventos = [];
  bus.suscribir('colaboradores.baja.confirmada', (evento) => eventos.push(evento));

  await conServidor({ busEventos: bus }, async ({ base }) => {
    const cookie = await login(base);
    const respuestas = await Promise.all([
      postBaja(base, cookie),
      postBaja(base, cookie),
    ]);
    const estados = respuestas.map((respuesta) => respuesta.status).sort((a, b) => a - b);
    assert.deepEqual(estados, [200, 409]);

    const cuerpos = await Promise.all(respuestas.map((respuesta) => respuesta.json()));
    const conflicto = cuerpos.find((cuerpo) => cuerpo.codigo === 'YA_INACTIVO');
    assert.ok(conflicto, 'el segundo intento debe responder YA_INACTIVO');
    assert.equal(eventos.length, 1, 'solo la baja confirmada publica el evento');
    assert.equal(eventos[0].colaboradorId, NAINARI_1);
  });
});

test('EQ-183 I2: si falla la bitácora, se compensa la cartera y no se publica el evento de baja', async () => {
  const campus = 'Campus EQ-183';
  const idSaliente = '00000000001';
  const idRelevo = '00000000002';
  const repositorio = new RepositorioColaboradoresMemoria({ colaboradores: [
    { idInstitucional: idSaliente, campus, carreras: ['Software'] },
    { idInstitucional: idRelevo, campus, carreras: [] },
  ] });

  let compensaciones = 0;
  let publicaciones = 0;
  const cartera = {
    carteraPorCarrera: async () => [{ campus, carrera: 'Software', aspirantes: 1 }],
    contarPorColaborador: async () => ({ [idSaliente]: 1, [idRelevo]: 0 }),
    reasignarCartera: async () => ({
      transferencias: [{ aspiranteId: 'asp-eq183-1', colaboradorDestino: idRelevo }],
      deshacer: async () => { compensaciones += 1; },
    }),
  };
  repositorio.registrarTransferencias = async () => { throw new Error('fallo controlado de bitácora'); };

  const caso = new ConfirmarBajaCasoUso({
    repositorioColaboradores: repositorio,
    cartera,
    proveedorAutenticacion: { obtenerPorIdInstitucional: async () => null },
    bus: { publicar: async () => { publicaciones += 1; } },
    reloj: () => new Date('2026-12-09T12:00:00.000Z'),
    registrarError: () => {},
  });

  await assert.rejects(
    caso.ejecutar({ idInstitucional: idSaliente, tipo: 'indefinido' }, { administradorId: '00000100001' }),
    /fallo controlado de bitácora/,
  );
  assert.equal(compensaciones, 1);
  assert.equal(publicaciones, 0, 'no debe publicarse baja confirmada si la transacción falla');
  const saliente = await repositorio.obtenerPorId(idSaliente);
  assert.equal(saliente.estado, 'activo');
  assert.deepEqual(saliente.carreras, ['Software']);
});

// Estos casos se activarán cuando EQ-179..EQ-182 estén integrados en main.
test.todo('EQ-183 E1: administrador general reactiva manualmente un colaborador inactivo');
test.todo('EQ-183 E2: un colaborador y un administrador de campus no pueden reactivar manualmente');
test.todo('EQ-183 E3: el proceso automático reactiva una baja temporal al llegar baja_hasta en America/Hermosillo');
test.todo('EQ-183 E4: una baja indefinida con baja_hasta NULL nunca se reactiva automáticamente');
test.todo('EQ-183 E5: la ejecución automática repetida y la reactivación manual concurrente son idempotentes');
test.todo('EQ-183 E6: la reactivación conserva la cartera transferida y habilita solo asignaciones futuras elegibles');
test.todo('EQ-183 E7: se envían los correos de reactivación sin duplicar avisos ni notificar a colaboradores no afectados');
test.todo('EQ-183 E8: el botón Reactivar de la interfaz llama al endpoint, actualiza el listado y muestra errores recuperables');
