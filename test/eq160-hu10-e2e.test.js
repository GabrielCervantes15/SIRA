/** EQ-160: recorridos de aceptación HTTP de HU10, con adaptadores en memoria. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearServidor } from '../src/servidor.js';

const BASE = '/api/v1/conocimiento';
const PREP = `${BASE}/preparatorias`;
const CAT = `${BASE}/faq/categorias`;
const FAQ = `${BASE}/faq/preguntas`;

async function conServidor(fn) {
  const servidor = crearServidor();
  await new Promise((resolve, reject) => {
    servidor.once('error', reject);
    servidor.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  function cliente() {
    let cookie = '';
    return async (ruta, method = 'GET', body, extra = {}) => {
      const r = await fetch(base + ruta, {
        method,
        headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...extra },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual', signal: AbortSignal.timeout(10000),
      });
      const nueva = r.headers.get('set-cookie');
      if (nueva) cookie = nueva.split(';')[0];
      return { status: r.status, body: await r.json() };
    };
  }
  try { await fn(cliente); }
  finally { await new Promise((resolve) => servidor.close(resolve)); }
}

async function login(cliente, admin = true) {
  const r = await cliente('/api/v1/auth/login', 'POST', {
    identificador: admin ? '00000100001' : '00000252115',
    password: admin ? 'AdminPassword2026!' : 'Password123!',
  }); // Credenciales de los fixtures simulados del repositorio.
  assert.equal(r.status, 200);
}
function comprobar(r, status, codigo) {
  assert.equal(r.status, status, JSON.stringify(r.body));
  if (codigo) assert.equal(r.body.codigo, codigo);
  return r.body;
}
const pregunta = (texto, respuesta = 'Respuesta ficticia de aceptación.') => ({ pregunta: texto, respuesta, alcance: 'GENERAL' });

test('[EQ-160 R1] HU10-C01/C02: alta, búsqueda, edición, reconsulta y rechazo sin cambios', { timeout: 20000 }, async () => {
  await conServidor(async (cliente) => {
    const admin = cliente();
    await login(admin);
    const tipos = comprobar(await admin(`${BASE}/tipos-documento`), 200).tiposDocumento;
    assert.ok(tipos.some((t) => t.id === 'constancia-calificaciones'));
    const doc = { tipoDocumentoId: 'constancia-calificaciones', instrucciones: 'Solicitar en ventanilla.' };
    const alta = comprobar(await admin(PREP, 'POST', { alias: 'Plantel EQ160 Alfa', nombreCompleto: 'Plantel ficticio Alfa EQ160', documentos: [doc], numeroAspirantes: 999 }), 201).preparatoria;
    const ruta = `${PREP}/${alta.id}`;
    assert.equal(alta.cct, null);
    assert.equal(alta.numeroAspirantes, 0);
    const otra = comprobar(await admin(PREP, 'POST', { alias: 'Plantel EQ160 Beta', nombreCompleto: 'Plantel ficticio Beta EQ160', cct: '26ECB0802B', documentos: [{ ...doc, instrucciones: 'Solicitar en portal Beta.' }] }), 201).preparatoria;
    const p1 = comprobar(await admin(`${PREP}?busqueda=Plantel%20EQ160&pagina=1&tamano=1`), 200);
    const p2 = comprobar(await admin(`${PREP}?busqueda=Plantel%20EQ160&pagina=2&tamano=1`), 200);
    assert.equal(p1.total, 2);
    assert.equal(p2.total, 2);
    assert.deepEqual(new Set([...p1.preparatorias, ...p2.preparatorias].map((p) => p.id)), new Set([alta.id, otra.id]));
    const identidad = { alias: alta.alias, nombreCompleto: alta.nombreCompleto };
    const cambios = { ...identidad, direccion: 'Dirección ficticia EQ160', documentos: [{ ...doc, instrucciones: 'Solicitar en Control Escolar.' }] };
    comprobar(await admin(ruta, 'PUT', cambios), 200);
    comprobar(await admin(ruta, 'PUT', cambios), 200);
    comprobar(await admin(ruta, 'PUT', { ...identidad, cct: ' 26ecb0802b ', direccion: 'No debe persistir' }), 409, 'CCT_DUPLICADA');
    comprobar(await admin(ruta, 'PUT', { ...identidad, documentos: [doc, doc] }), 400, 'DATOS_INVALIDOS');
    comprobar(await admin(ruta, 'PUT', { ...identidad, documentos: [{ ...doc, tipoDocumentoId: 'tipo-inexistente-eq160' }] }), 400, 'TIPO_DOCUMENTO_INVALIDO');
    comprobar(await admin('/api/v1/auth/logout', 'POST'), 200);
    comprobar(await admin(ruta), 401);
    const nuevaSesion = cliente();
    await login(nuevaSesion);
    const detalle = comprobar(await nuevaSesion(ruta), 200).preparatoria;
    assert.equal(detalle.direccion, cambios.direccion);
    assert.equal(detalle.cct, null);
    assert.equal(detalle.documentos.length, 1);
    assert.equal(detalle.documentos[0].instrucciones, cambios.documentos[0].instrucciones);
    const detalleBeta = comprobar(await nuevaSesion(`${PREP}/${otra.id}`), 200).preparatoria;
    assert.equal(detalleBeta.documentos[0].instrucciones, 'Solicitar en portal Beta.');
    comprobar(await nuevaSesion(ruta, 'DELETE'), 200);
    comprobar(await nuevaSesion(ruta), 404);
    assert.equal(comprobar(await nuevaSesion(`${PREP}?busqueda=Plantel%20EQ160`), 200).total, 1);
  });
});

test('[EQ-160 R2] HU10-C03: categoría y FAQ, guardado inválido atómico, edición y eliminación', { timeout: 20000 }, async () => {
  await conServidor(async (cliente) => {
    const admin = cliente();
    await login(admin);
    const q1 = pregunta('¿Dónde consultar información EQ160?');
    const q2 = pregunta('¿Cómo solicitar información EQ160?');
    comprobar(await admin(CAT, 'POST', { nombre: 'Categoría EQ160 inválida', preguntas: [q1, { ...q2, respuesta: '' }] }), 400, 'DATOS_INVALIDOS');
    const inicial = comprobar(await admin(`${CAT}?busqueda=EQ160`), 200);
    assert.equal(inicial.categorias.length, 0, 'no debe quedar una categoría ni preguntas parciales');
    const cat = comprobar(await admin(CAT, 'POST', { nombre: 'Categoría EQ160', preguntas: [q1, q2] }), 201).categoria;
    const rutaCat = `${CAT}/${cat.id}`;
    const rutaQ = `${FAQ}/${cat.preguntas[0].id}`;
    comprobar(await admin(rutaCat, 'PUT', { nombre: 'No debe persistir', preguntas: [] }), 400, 'CATEGORIA_SIN_PREGUNTAS');
    comprobar(await admin(rutaCat, 'PUT', { nombre: 'Tampoco debe persistir', preguntas: [{ ...q1, id: cat.preguntas[0].id, respuesta: 'No debe persistir' }, { ...q2, id: cat.preguntas[1].id, respuesta: '' }] }), 400, 'DATOS_INVALIDOS');
    const vigente = comprobar(await admin(`${CAT}?busqueda=EQ160`), 200).categorias.find((c) => c.id === cat.id);
    assert.equal(vigente.nombre, cat.nombre);
    assert.equal(vigente.totalPreguntas, 2);
    assert.equal(vigente.preguntas.find((p) => p.id === cat.preguntas[0].id).respuesta, q1.respuesta);
    comprobar(await admin(rutaCat, 'PUT', { nombre: 'Categoría EQ160 editada' }), 200);
    comprobar(await admin(rutaQ, 'PUT', { respuesta: 'Respuesta actualizada EQ160' }), 200);
    comprobar(await admin(rutaCat, 'DELETE'), 409, 'CATEGORIA_CON_PREGUNTAS');
    const otraSesion = cliente();
    await login(otraSesion);
    const actual = comprobar(await otraSesion(`${FAQ}?categoriaId=${cat.id}`), 200);
    assert.equal(actual.total, 2);
    assert.equal(actual.preguntas.find((p) => p.id === cat.preguntas[0].id).respuesta, 'Respuesta actualizada EQ160');
    assert.ok(actual.preguntas.every((p) => p.categoriaNombre === 'Categoría EQ160 editada'));
    comprobar(await otraSesion(rutaQ, 'DELETE'), 200);
    comprobar(await otraSesion(`${FAQ}/${cat.preguntas[1].id}`, 'DELETE'), 409, 'ULTIMA_PREGUNTA_DE_CATEGORIA');
    assert.equal(comprobar(await otraSesion(`${FAQ}?categoriaId=${cat.id}`), 200).total, 1);
  });
});

test('[EQ-160 R3] CA-146-10: alcance administrativo, filtros y cambio de específico a general', { timeout: 20000 }, async () => {
  await conServidor(async (cliente) => {
    const admin = cliente();
    await login(admin);
    const cat = comprobar(await admin(CAT, 'POST', { nombre: 'Alcances EQ160', preguntas: [pregunta('¿Consulta general EQ160?')] }), 201).categoria;
    const datos = { categoriaId: cat.id, pregunta: '¿Consulta específica EQ160?', respuesta: 'Respuesta específica ficticia.', alcance: 'ESPECIFICO' };
    comprobar(await admin(FAQ, 'POST', datos), 400, 'DATOS_INVALIDOS');
    const creada = comprobar(await admin(FAQ, 'POST', { ...datos, programaOProceso: 'Ingeniería en Software' }), 201).pregunta;
    const listar = async (filtro) => comprobar(await admin(`${FAQ}?categoriaId=${cat.id}&${filtro}`), 200).preguntas;
    assert.deepEqual((await listar('alcance=GENERAL')).map((p) => p.id), [cat.preguntas[0].id]);
    assert.deepEqual((await listar('alcance=ESPECIFICO&programaOProceso=Ingenier%C3%ADa%20en%20Software')).map((p) => p.id), [creada.id]);
    assert.equal((await listar('alcance=ESPECIFICO&programaOProceso=Medicina')).length, 0);
    comprobar(await admin(`${FAQ}/${creada.id}`, 'PUT', { alcance: 'GENERAL' }), 200);
    assert.equal((await listar('alcance=ESPECIFICO')).length, 0);
    const generales = await listar('alcance=GENERAL');
    assert.equal(generales.length, 2);
    assert.equal(generales.find((p) => p.id === creada.id).programaOProceso, null);
    // El filtro administrativo no acredita la consulta contextual del bot (EQ-154).
  });
});

test('[EQ-160 R4] HU10-C06: intentos de modificación ajena no alteran datos; HU8 sigue en lectura', { timeout: 20000 }, async () => {
  await conServidor(async (cliente) => {
    const admin = cliente();
    const colab = cliente();
    const anon = cliente();
    await login(admin);
    await login(colab, false);
    const prep = comprobar(await admin(PREP, 'POST', { alias: 'Plantel protegido EQ160', nombreCompleto: 'Plantel protegido ficticio' }), 201).preparatoria;
    const cat = comprobar(await admin(CAT, 'POST', { nombre: 'Protección EQ160', preguntas: [pregunta('¿Pregunta protegida EQ160?')] }), 201).categoria;
    const p = `${PREP}/${prep.id}`;
    const c = `${CAT}/${cat.id}`;
    const q = `${FAQ}/${cat.preguntas[0].id}`;
    const antes = comprobar(await admin(p), 200).preparatoria;
    const antesFaq = comprobar(await admin(`${FAQ}?categoriaId=${cat.id}`), 200);
    const operaciones = [[p, 'PUT', { nombreCompleto: 'Cambio no autorizado' }], [p, 'DELETE'], [c, 'PUT', { nombre: 'Cambio no autorizado' }], [c, 'DELETE'], [q, 'PUT', { respuesta: 'Cambio no autorizado' }], [q, 'DELETE'], [FAQ, 'POST', { categoriaId: cat.id, ...pregunta('¿Inyección?') }]];
    for (const [ruta, metodo, cuerpo] of operaciones) {
      comprobar(await anon(ruta, metodo, cuerpo), 401, 'SESION_NO_VALIDA');
      comprobar(await colab(ruta, metodo, cuerpo, { 'X-Rol': 'administrador' }), 403, 'SIN_PERMISO');
    }
    assert.deepEqual(comprobar(await admin(p), 200).preparatoria, antes);
    assert.deepEqual(comprobar(await admin(`${FAQ}?categoriaId=${cat.id}`), 200), antesFaq);
    const catalogo = comprobar(await colab('/api/v1/mensajes-ia'), 200);
    assert.ok(catalogo.datos.length > 0);
    comprobar(await colab('/api/v1/mensajes-ia', 'POST', {}), 405);
    comprobar(await admin('/api/v1/mensajes-ia'), 200);
    comprobar(await admin('/api/v1/mensajes-ia', 'POST', {}), 405);
  });
});
