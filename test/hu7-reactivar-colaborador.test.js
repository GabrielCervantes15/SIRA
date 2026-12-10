/** HU7: reactivación de colaborador por administrador (HTTP, acceso, notificación y UI). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearServidor } from '../src/servidor.js';
import { crearBusEnMemoria } from '../src/compartido/eventos/bus-en-memoria.js';
import { crearServicioCorreoSimulado } from '../src/modulos/notificaciones/index.js';
import {
  EVENTO_REACTIVACION_CONFIRMADA,
  validarEventoReactivacionConfirmada,
  RepositorioColaboradoresPostgres,
} from '../src/modulos/colaboradores/index.js';

const ADMIN = { identificador: '00000100001', password: 'AdminPassword2026!' };
const COLAB_1 = { identificador: '00000252115', password: 'Password123!' };
const COLAB_2 = { identificador: '00000252390', password: 'Password123!' };
const NAINARI_1 = '00000252115';
const NAINARI_2 = '00000252390';

async function conServidor(opciones, ejecutar) {
  const servidor = crearServidor(opciones);
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    await ejecutar({ base });
  } finally {
    await new Promise((r) => servidor.close(r));
  }
}

async function login(base, credenciales) {
  const r = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credenciales),
  });
  return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? null, body: await r.json() };
}

const post = (base, ruta, cookie, cuerpo = {}) => fetch(`${base}${ruta}`, {
  method: 'POST',
  headers: { ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json' },
  body: JSON.stringify(cuerpo),
});

const listar = async (base, cookie) => {
  const r = await fetch(`${base}/api/v1/colaboradores?incluir_inactivos=true`, { headers: { Cookie: cookie } });
  return (await r.json()).colaboradores;
};

test('reactivar colaborador inactivo: calcula y reasigna aspirantes, recupera acceso, publica evento y envía correo', async () => {
  const bus = crearBusEnMemoria();
  const servicioCorreo = crearServicioCorreoSimulado();
  const eventos = [];
  bus.suscribir(EVENTO_REACTIVACION_CONFIRMADA, (e) => eventos.push(e));

  await conServidor({ busEventos: bus, servicioCorreo }, async ({ base }) => {
    const admin = await login(base, ADMIN);
    assert.equal(admin.status, 200);

    // 1. Dar de baja a NAINARI_1 (su cartera pasa a NAINARI_2)
    const baja = await post(base, `/api/v1/colaboradores/${NAINARI_1}/baja`, admin.cookie, { tipo: 'indefinido' });
    assert.equal(baja.status, 200);
    const trasBaja = await listar(base, admin.cookie);
    const receptorTrasBaja = trasBaja.find((c) => c.idInstitucional === NAINARI_2);
    const aspirantesReceptorTrasBaja = receptorTrasBaja.totalAspirantes;
    assert.ok(aspirantesReceptorTrasBaja > 0);

    // Mientras está inactivo, no puede iniciar sesión
    const loginInactivo = await login(base, COLAB_1);
    assert.equal(loginInactivo.status, 403);
    assert.equal(loginInactivo.body.codigo, 'USUARIO_SIN_ACCESO');

    // Vista previa calcula distribución equilibrada sin modificar nada
    const vpRes = await post(base, `/api/v1/colaboradores/${NAINARI_1}/reactivar/vista-previa`, admin.cookie, {});
    assert.equal(vpRes.status, 200);
    const vp = await vpRes.json();
    assert.ok(vp.totalAspirantes > 0, 'la vista previa debe calcular aspirantes a reasignar');
    assert.ok(vp.carrerasSeleccionadas.length > 0);

    // 2. Reactivar con cálculo automático (sin carreras en el body)
    const reactivar = await post(base, `/api/v1/colaboradores/${NAINARI_1}/reactivar`, admin.cookie, {});
    assert.equal(reactivar.status, 200);
    const resultado = await reactivar.json();
    assert.equal(resultado.confirmado, true);
    assert.equal(resultado.colaborador.activo, true);
    assert.equal(resultado.colaborador.periodoBaja, null);
    assert.ok(resultado.colaborador.carreras.length > 0);
    assert.equal(resultado.asignacion.totalAspirantesAsignados, vp.totalAspirantes);

    // Verifica evento válido y correo enviado
    assert.equal(eventos.length, 1);
    assert.deepEqual(validarEventoReactivacionConfirmada(eventos[0]), { valido: true, errores: [] });
    await new Promise((r) => setTimeout(r, 30));
    const correosReactivacion = servicioCorreo.bandeja().filter((c) => c.asunto.includes('reactivada'));
    assert.equal(correosReactivacion.length, 1);

    // 3. El listado refleja estado activo y la cartera reasignada equitativamente
    const trasReactivar = await listar(base, admin.cookie);
    const reactivado = trasReactivar.find((c) => c.idInstitucional === NAINARI_1);
    const receptorDespues = trasReactivar.find((c) => c.idInstitucional === NAINARI_2);
    const cargaReceptor = vp.cargas.find((c) => c.colaboradorId === NAINARI_2);
    assert.equal(reactivado.activo, true);
    assert.equal(reactivado.periodoBaja, null);
    assert.equal(reactivado.totalAspirantes, vp.totalAspirantes);
    if (cargaReceptor) assert.equal(receptorDespues.totalAspirantes, cargaReceptor.despues);

    // 4. Puede volver a iniciar sesión
    const loginActivo = await login(base, COLAB_1);
    assert.equal(loginActivo.status, 200);
  });
});

test('reactivar permite asignar carreras válidas del campus y rechaza carreras de otro campus', async () => {
  await conServidor({}, async ({ base }) => {
    const admin = await login(base, ADMIN);
    const catalogo = await (await fetch(`${base}/api/v1/colaboradores/registro/catalogo`, { headers: { Cookie: admin.cookie } })).json();
    const carreraValida = catalogo.carrerasPorCampus['Campus Obregón Náinari'][0];
    assert.ok(carreraValida);

    assert.equal((await post(base, `/api/v1/colaboradores/${NAINARI_1}/baja`, admin.cookie, { tipo: 'indefinido' })).status, 200);

    // Carrera inexistente / fuera de campus → 400
    const invalida = await post(base, `/api/v1/colaboradores/${NAINARI_1}/reactivar`, admin.cookie, {
      carreras: ['Carrera Que No Existe'],
    });
    assert.equal(invalida.status, 400);
    assert.equal((await invalida.json()).codigo, 'CARRERAS_INVALIDAS');

    // Carrera válida del campus → 200 y queda asignada
    const ok = await post(base, `/api/v1/colaboradores/${NAINARI_1}/reactivar`, admin.cookie, {
      carreras: [carreraValida],
    });
    assert.equal(ok.status, 200);
    const cuerpo = await ok.json();
    assert.deepEqual(cuerpo.colaborador.carreras, [carreraValida]);
  });
});

test('reactivaciones concurrentes y estado ya activo responden 409 YA_ACTIVO y publican un solo evento', async () => {
  const bus = crearBusEnMemoria();
  const eventos = [];
  bus.suscribir(EVENTO_REACTIVACION_CONFIRMADA, (e) => eventos.push(e));

  await conServidor({ busEventos: bus }, async ({ base }) => {
    const admin = await login(base, ADMIN);

    // Intentar reactivar a alguien que ya está activo
    const yaActivo = await post(base, `/api/v1/colaboradores/${NAINARI_1}/reactivar`, admin.cookie, {});
    assert.equal(yaActivo.status, 409);
    assert.equal((await yaActivo.json()).codigo, 'YA_ACTIVO');

    // Dar de baja y lanzar dos reactivaciones simultáneas
    assert.equal((await post(base, `/api/v1/colaboradores/${NAINARI_1}/baja`, admin.cookie, { tipo: 'indefinido' })).status, 200);
    const respuestas = await Promise.all([
      post(base, `/api/v1/colaboradores/${NAINARI_1}/reactivar`, admin.cookie, {}),
      post(base, `/api/v1/colaboradores/${NAINARI_1}/reactivar`, admin.cookie, {}),
    ]);
    assert.deepEqual(respuestas.map((r) => r.status).sort((a, b) => a - b), [200, 409]);
    assert.equal(eventos.length, 1);
  });
});

test('permisos y validaciones: solo administrador, ID inválido (400) y no encontrado (404)', async () => {
  await conServidor({}, async ({ base }) => {
    // Sin sesión → 401
    assert.equal((await post(base, `/api/v1/colaboradores/${NAINARI_1}/reactivar`, null, {})).status, 401);

    // Colaborador → 403
    const colab = await login(base, COLAB_2);
    assert.equal(colab.status, 200);
    assert.equal((await post(base, `/api/v1/colaboradores/${NAINARI_1}/reactivar`, colab.cookie, {})).status, 403);

    // Administrador: ID inválido y no existente
    const admin = await login(base, ADMIN);
    assert.equal((await post(base, '/api/v1/colaboradores/abc/reactivar', admin.cookie, {})).status, 400);
    assert.equal((await post(base, '/api/v1/colaboradores/00000999999/reactivar', admin.cookie, {})).status, 404);
  });
});

test('UI colaboradores: sirve reactivar.js, incluye modal #capa-reactivar y elimina leyenda del directorio simulado', async () => {
  await conServidor({}, async ({ base }) => {
    const admin = await login(base, ADMIN);
    const colab = await login(base, COLAB_2);

    const js = await fetch(`${base}/app/colaboradores/reactivar.js`, { headers: { Cookie: admin.cookie } });
    assert.equal(js.status, 200);
    assert.match(await js.text(), /iniciarReactivacion/);

    const regHtml = await (await fetch(`${base}/app/colaboradores/registro.html`, { headers: { Cookie: admin.cookie } })).text();
    assert.match(regHtml, /id="capa-reactivar"/);
    assert.doesNotMatch(regHtml, /Nombre, correo y teléfono provienen del directorio institucional/i);

    const listHtml = await (await fetch(`${base}/app/colaboradores/listado.html`, { headers: { Cookie: colab.cookie } })).text();
    assert.doesNotMatch(listHtml, /Nombre, correo y teléfono provienen del directorio institucional/i);
  });
});

test('RepositorioColaboradoresPostgres.aplicarReactivacion limpia periodo de baja y registra carreras opcionales', async () => {
  const consultas = [];
  const db = {
    async query(sql, params) {
      consultas.push({ sql, params });
      if (sql.includes("estado = 'activo'")) {
        return { rows: params[0] === '00000252115' ? [{ id: 'uuid-1' }] : [] };
      }
      return { rows: [] };
    },
  };
  const repo = new RepositorioColaboradoresPostgres({
    db,
    catalogoIds: { idCarrera: async () => 7 },
  });

  const ok = await repo.aplicarReactivacion({ idInstitucional: '00000252115', carreras: ['Ingeniería en Software'] });
  assert.equal(ok, true);
  assert.equal(consultas.length, 2);
  assert.match(consultas[0].sql, /baja_desde = NULL, baja_hasta = NULL/);
  assert.match(consultas[1].sql, /INSERT INTO usuarios\.colaborador_carrera/);

  const noAplicada = await repo.aplicarReactivacion({ idInstitucional: '00000999999' });
  assert.equal(noAplicada, false);
});
