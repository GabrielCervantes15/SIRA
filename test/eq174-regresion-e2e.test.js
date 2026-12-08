/** EQ-174: recorridos transversales sobre HTTP real, con adaptadores simulados. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { crearServidor } from '../src/servidor.js';
import { crearProveedorWhatsAppSimulado } from '../src/modulos/whatsapp/index.js';
import { crearServicioCorreoSimulado } from '../src/modulos/notificaciones/servicio-correo-simulado.js';

const AHORA = Date.parse('2026-11-16T17:00:00Z');
const BASE_CONOCIMIENTO = '/api/v1/conocimiento';
const BASE_MONITOREO = '/api/monitoreo';
const BASE_ENVIO = '/api/v1/disparo-mensajes';

async function conServidor(fn) {
  const servidor = crearServidor({
    reloj: () => AHORA,
    proveedorWhatsApp: crearProveedorWhatsAppSimulado({ reloj: () => AHORA }),
    servicioCorreoDisparo: crearServicioCorreoSimulado(),
    colaEnvioWhatsApp: { mensajesPorSegundo: 10000 },
  });
  await new Promise((resolve, reject) => {
    servidor.once('error', reject);
    servidor.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  function cliente() {
    let cookie = '';
    return async (ruta, { method = 'GET', body, headers = {} } = {}) => {
      const r = await fetch(base + ruta, {
        method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
        redirect: 'manual', signal: AbortSignal.timeout(10000),
      });
      const nueva = r.headers.get('set-cookie');
      if (nueva) cookie = nueva.split(';')[0];
      return { status: r.status, body: await r.json() };
    };
  }
  try { await fn({ servidor, cliente }); }
  finally { await new Promise((resolve) => servidor.close(resolve)); }
}

async function login(pedir, rol = 'colaborador') {
  // Credenciales exclusivamente del fixture simulado que ya usa el repositorio.
  const admin = rol === 'administrador';
  const r = await pedir('/api/v1/auth/login', { method: 'POST', body: {
    identificador: admin ? '00000100001' : rol === 'otro' ? '00000233231' : '00000252115',
    password: admin ? 'AdminPassword2026!' : 'Password123!',
  } });
  assert.equal(r.status, 200);
}

test('[EQ-174 R1] HU2/HU3/HU1/HU8/HU9: login, cartera, vista previa, envio, historial, espera y aislamiento', { timeout: 20000 }, async () => {
  await conServidor(async ({ servidor, cliente }) => {
    const pedir = cliente();
    assert.equal((await pedir(`${BASE_MONITOREO}/aspirantes`)).status, 401);
    await login(pedir);
    const lista = await pedir(`${BASE_MONITOREO}/aspirantes?limit=100`);
    assert.equal(lista.status, 200);
    assert.ok(lista.body.aspirantes.length > 0);
    const catalogo = await pedir('/api/v1/mensajes-ia');
    assert.equal(catalogo.status, 200);
    assert.ok(catalogo.body.datos.length > 0);
    const filtros = { semaforos: ['ROJO', 'NARANJA'], carreras: [], inactividadValor: 1, inactividadUnidad: 'DIAS' };
    const vistaPrevia = () => pedir(`${BASE_ENVIO}/vista-previa?${new URLSearchParams({ ...filtros, semaforos: filtros.semaforos.join(','), carreras: filtros.carreras.join(',') })}`);
    const inicial = await vistaPrevia();
    assert.equal(inicial.status, 200);
    filtros.carreras = inicial.body.carrerasDisponibles;
    const previa = await vistaPrevia();
    assert.equal(previa.status, 200);
    assert.ok(previa.body.total > 0);
    const repo = servidor.modulos.monitoreo.repositorio;
    const antes = new Map(repo.aspirantes.map((a) => [a.id, { contador: a.vecesNotificado ?? 0, actividad: a.fechaUltimaActividad }]));
    const envio = await pedir(`${BASE_ENVIO}/enviar`, { method: 'POST', headers: { 'Idempotency-Key': 'eq174-r1' }, body: { ...filtros, enviarPorCorreo: false } });
    assert.equal(envio.status, 200);
    assert.equal(envio.body.totalEnviados, previa.body.total);
    await servidor.esperarEnviosHU1();
    const notificados = repo.aspirantes.filter((a) => (a.vecesNotificado ?? 0) > antes.get(a.id).contador);
    assert.equal(notificados.length, previa.body.total);
    for (const a of notificados) {
      assert.equal(a.fechaUltimaActividad, antes.get(a.id).actividad, 'HU1 no altera la actividad academica');
      assert.equal(a.vecesNotificado, antes.get(a.id).contador + 1);
      const historial = await pedir(`${BASE_MONITOREO}/aspirantes/${a.id}/actividades`);
      assert.equal(historial.status, 200);
      assert.ok(historial.body.actividades.some((e) => e.tipo === 'MENSAJE_AUTOMATICO'));
    }
    assert.equal((await vistaPrevia()).body.total, 0, 'respeta espera HU9 de 48 h');
    const otro = cliente();
    await login(otro, 'otro');
    assert.equal((await otro(`${BASE_MONITOREO}/aspirantes/${notificados[0].id}`)).status, 403);
    assert.equal((await pedir('/api/v1/auth/logout', { method: 'POST' })).status, 200);
    assert.equal((await pedir(`${BASE_MONITOREO}/aspirantes`)).status, 401);
  });
});

test('[EQ-174 R2] HU10/HU2/HU8/HU4: alta administrativa, catalogo compartido y webhook firmado sin romper FAQ', { timeout: 20000 }, async () => {
  const secretoAnterior = process.env.WHATSAPP_APP_SECRET;
  process.env.WHATSAPP_APP_SECRET = 'eq174-secreto-ficticio-local';
  try {
    await conServidor(async ({ servidor, cliente }) => {
      const admin = cliente();
      const colaborador = cliente();
      await login(admin, 'administrador');
      await login(colaborador);
      const alta = await admin(`${BASE_CONOCIMIENTO}/preparatorias`, { method: 'POST', body: { alias: 'Prepa Regresion EQ174', nombreCompleto: 'Preparatoria de prueba EQ174' } });
      assert.equal(alta.status, 201);
      const filtros = await colaborador(`${BASE_MONITOREO}/filtros`);
      assert.equal(filtros.status, 200);
      assert.ok(filtros.body.preparatorias.includes('Prepa Regresion EQ174'));
      assert.equal((await colaborador(`${BASE_CONOCIMIENTO}/preparatorias`)).status, 403);
      const cat = await admin(`${BASE_CONOCIMIENTO}/faq/categorias`, { method: 'POST', body: { nombre: 'Regresion EQ174', preguntas: [{ pregunta: '¿Pregunta de prueba?', respuesta: 'Respuesta sintetica.', alcance: 'GENERAL' }] } });
      assert.equal(cat.status, 201);
      const lista = await colaborador(`${BASE_MONITOREO}/aspirantes?limit=100`);
      assert.equal(lista.status, 200);
      const a = lista.body.aspirantes.find((x) => x.telefono);
      assert.ok(a);
      const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { messages: [{ from: a.telefono.replace(/\D/g, ''), id: 'wamid.eq174.r2', timestamp: '1794848400', type: 'text', text: { body: 'Mensaje sintetico EQ174' } }] } }] }] });
      const firma = 'sha256=' + createHmac('sha256', process.env.WHATSAPP_APP_SECRET).update(raw).digest('hex');
      const webhook = (sig) => cliente()('/api/v1/webhooks/whatsapp', { method: 'POST', body: raw, headers: { 'X-Hub-Signature-256': sig } });
      const eventos = () => servidor.modulos.bus.publicados().filter((e) => e.routingKey === 'mensajeria.respuesta_recibida' && e.evento.whatsappMessageId === 'wamid.eq174.r2');
      assert.equal((await webhook('sha256=' + '0'.repeat(64))).status, 401);
      assert.equal(eventos().length, 0);
      assert.equal((await webhook(firma)).status, 200);
      assert.equal(eventos().length, 1);
      assert.equal(eventos()[0].evento.aspiranteId, a.id);
      assert.equal((await webhook(firma)).status, 200);
      // El consumidor actual puede republicar el evento; el mensaje debe conservar su ID.
      assert.equal(new Set(eventos().map((e) => e.evento.mensajeId)).size, 1);
      const preguntas = await admin(`${BASE_CONOCIMIENTO}/faq/preguntas?categoriaId=${cat.body.categoria.id}`);
      assert.equal(preguntas.status, 200);
      assert.ok(preguntas.body.preguntas.some((p) => p.pregunta === '¿Pregunta de prueba?'));
      assert.equal((await colaborador('/api/v1/mensajes-ia')).status, 200);
      assert.equal((await admin(`${BASE_CONOCIMIENTO}/faq/categorias/${cat.body.categoria.id}`, { method: 'DELETE' })).status, 409);
    });
  } finally {
    if (secretoAnterior === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = secretoAnterior;
  }
});
