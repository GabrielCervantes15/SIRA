/** EQ-145: aceptación parcial de HU4 sobre HTTP real y adaptadores en memoria. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { crearServidor } from '../src/servidor.js';
import { crearModuloMonitoreo } from '../src/modulos/monitoreo/index.js';
import { crearModuloMensajeria } from '../src/modulos/mensajeria/index.js';
import { crearBusEnMemoria } from '../src/compartido/eventos/bus-en-memoria.js';
import { crearProveedorWhatsAppSimulado } from '../src/modulos/whatsapp/index.js';

const SECRETO = 'eq145-secreto-ficticio';
const WEBHOOK = '/api/v1/webhooks/whatsapp';
const MON = '/api/monitoreo';
const AHORA = Date.parse('2026-12-08T17:00:00Z');
const TEXTO = '<img src=x onerror="window.eq145Ejecutado=true"> & <b>EQ145</b>';

async function conServidor(fn) {
  const previo = process.env.WHATSAPP_APP_SECRET;
  process.env.WHATSAPP_APP_SECRET = SECRETO;
  let servidor;
  try {
    const bus = crearBusEnMemoria();
    const monitoreo = crearModuloMonitoreo();
    const mensajeria = crearModuloMensajeria({ repositorioMonitoreo: monitoreo.repositorio, bus, reloj: () => new Date(AHORA) });
    servidor = crearServidor({ busEventos: bus, moduloMonitoreo: monitoreo, moduloMensajeria: mensajeria, reloj: () => AHORA, proveedorWhatsApp: crearProveedorWhatsAppSimulado({ reloj: () => AHORA }), botActivo: false });
    await new Promise((resolve, reject) => {
      servidor.once('error', reject);
      servidor.listen(0, '127.0.0.1', resolve);
    });
    const base = `http://127.0.0.1:${servidor.address().port}`;
    function cliente() {
      let cookie = '';
      return async (ruta, method = 'GET', body, extra = {}) => {
        const r = await fetch(base + ruta, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...extra }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(10000) });
        const nueva = r.headers.get('set-cookie');
        if (nueva) cookie = nueva.split(';')[0];
        return { status: r.status, body: await r.json(), tipo: r.headers.get('content-type') };
      };
    }
    await fn({ cliente, bus, repo: mensajeria.repositorio });
  } finally {
    if (servidor?.listening) await new Promise((resolve) => servidor.close(resolve));
    if (previo === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = previo;
  }
}
function comprobar(r, status) {
  assert.equal(r.status, status, JSON.stringify(r.body));
  return r.body;
}
async function login(pedir, id = '00000252115') {
  comprobar(await pedir('/api/v1/auth/login', 'POST', { identificador: id, password: 'Password123!' }), 200);
}
const rutaChat = (id) => `${MON}/aspirantes/${encodeURIComponent(id)}/conversacion`;
function payload(a, id, texto = 'Mensaje sintético EQ145') {
  return JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { messages: [{ from: a.telefono.replace(/\D/g, ''), id, timestamp: String(AHORA / 1000), type: 'text', text: { body: texto } }] } }] }] });
}
const firma = (raw) => 'sha256=' + createHmac('sha256', SECRETO).update(raw).digest('hex');
const enviar = (pedir, raw, sig = firma(raw)) => pedir(WEBHOOK, 'POST', raw, { 'X-Hub-Signature-256': sig });
async function aspirante(pedir) {
  await login(pedir);
  const a = comprobar(await pedir(`${MON}/aspirantes?limit=100`), 200).aspirantes.find((x) => x.telefono);
  assert.ok(a, 'se requiere un aspirante con teléfono en la cartera semilla');
  return a;
}

test('[EQ-145 R1] CA-01/02/03 parcial: webhook firmado, continuidad y nuevo chat tras cierre', { timeout: 20000 }, async () => {
  await conServidor(async ({ cliente, repo }) => {
    const a = await aspirante(cliente());
    const meta = cliente();
    const anterior = await repo.obtenerConversacionAbierta(a.id);
    comprobar(await enviar(meta, payload(a, 'wamid.eq145.1')), 200);
    const abierta = await repo.obtenerConversacionAbierta(a.id);
    assert.ok(abierta);
    if (anterior) assert.equal(abierta.id, anterior.id);
    comprobar(await enviar(meta, payload(a, 'wamid.eq145.2')), 200);
    assert.equal((await repo.obtenerConversacionAbierta(a.id)).id, abierta.id);
    const historial = await repo.listarMensajes(abierta.id);
    assert.equal(historial.filter((m) => m.whatsappMessageId === 'wamid.eq145.1' || m.whatsappMessageId === 'wamid.eq145.2').length, 2);
    // Preparar el estado cerrado por repositorio; no existe botón de cierre en Sprint 3.
    await repo.cambiarEstado(abierta.id, 'CERRADA');
    comprobar(await enviar(meta, payload(a, 'wamid.eq145.3')), 200);
    const nueva = await repo.obtenerConversacionAbierta(a.id);
    assert.ok(nueva);
    assert.notEqual(nueva.id, abierta.id);
    assert.equal(nueva.estado, 'ACTIVA');
    assert.equal((await repo.obtenerConversacionPorId(abierta.id)).estado, 'CERRADA');
    assert.deepEqual(await repo.listarMensajes(abierta.id), historial);
    assert.equal((await repo.listarMensajes(nueva.id)).length, 1);
  });
});

test('[EQ-145 R2] HU4-C06 parcial: firma ausente/alterada, reentrega y contador sin duplicar mensaje', { timeout: 20000 }, async (t) => {
  await conServidor(async ({ cliente, repo, bus }) => {
    const a = await aspirante(cliente());
    const meta = cliente();
    const raw = payload(a, 'wamid.eq145.reentrega');
    const eventos = () => bus.publicados().filter((e) => e.routingKey === 'mensajeria.respuesta_recibida' && e.evento.whatsappMessageId === 'wamid.eq145.reentrega');
    const antes = await repo.obtenerConversacionAbierta(a.id);
    comprobar(await meta(WEBHOOK, 'POST', raw), 401);
    comprobar(await enviar(meta, raw.replace('sintético', 'alterado'), firma(raw)), 401);
    assert.equal(eventos().length, 0);
    assert.deepEqual(await repo.obtenerConversacionAbierta(a.id), antes);
    comprobar(await enviar(meta, raw), 200);
    const primera = await repo.obtenerConversacionAbierta(a.id);
    assert.ok(primera);
    assert.equal(primera.noLeidos, (antes?.noLeidos ?? 0) + 1);
    comprobar(await enviar(meta, raw), 200);
    const repetida = await repo.obtenerConversacionAbierta(a.id);
    assert.equal(repetida.id, primera.id);
    assert.equal(repetida.noLeidos, primera.noLeidos);
    const mensajes = (await repo.listarMensajes(primera.id)).filter((m) => m.whatsappMessageId === 'wamid.eq145.reentrega');
    assert.equal(mensajes.length, 1);
    assert.equal(mensajes[0].remitenteTipo, 'ASPIRANTE');
    assert.equal(mensajes[0].contenido, 'Mensaje sintético EQ145');
    assert.ok(eventos().length >= 1);
    assert.ok(eventos().every((e) => e.evento.mensajeId === mensajes[0].id && e.evento.aspiranteId === a.id));
    if (eventos().length !== 1) t.diagnostic(`HALLAZGO: ${eventos().length} publicaciones para un mensaje; idempotencia de efectos pendiente de EQ-131/HU5.`);
  });
});

test('[EQ-145 R3] HU4-C07 parcial: aislamiento de lectura y escritura del chat actual', { timeout: 20000 }, async () => {
  await conServidor(async ({ cliente }) => {
    const propietario = cliente();
    await login(propietario);
    const ajeno = cliente();
    await login(ajeno, '00000233231');
    const sinSesion = cliente();
    const propias = comprobar(await propietario(`${MON}/conversaciones`), 200).conversaciones;
    assert.ok(propias.length > 0);
    const otras = comprobar(await ajeno(`${MON}/conversaciones`), 200).conversaciones;
    const ids = new Set(otras.map((c) => c.aspirante.id));
    assert.ok(propias.every((c) => !ids.has(c.aspirante.id)));
    const ruta = rutaChat(propias[0].aspirante.id);
    const antes = comprobar(await propietario(ruta), 200);
    comprobar(await sinSesion(`${MON}/conversaciones`), 401);
    comprobar(await sinSesion(ruta), 401);
    comprobar(await sinSesion(ruta, 'POST', { contenido: TEXTO }), 401);
    comprobar(await ajeno(ruta), 403);
    comprobar(await ajeno(ruta, 'POST', { contenido: TEXTO, colaboradorId: propias[0].aspirante.id }), 403);
    assert.deepEqual(comprobar(await propietario(ruta), 200), antes);
    comprobar(await propietario(ruta, 'POST', { contenido: '   ' }), 400);
    assert.deepEqual(comprobar(await propietario(ruta), 200), antes);
    comprobar(await propietario('/api/v1/auth/logout', 'POST'), 200);
    comprobar(await propietario(ruta), 401);
  });
});

test('[EQ-145 R4] HU4-C07 parcial: contenido no confiable en JSON y renderizador HU3 como texto', { timeout: 20000 }, async () => {
  await conServidor(async ({ cliente }) => {
    const propietario = cliente();
    await login(propietario);
    const chats = comprobar(await propietario(`${MON}/conversaciones`), 200).conversaciones;
    assert.ok(chats.length > 0);
    const ruta = rutaChat(chats[0].aspirante.id);
    const alta = comprobar(await propietario(ruta, 'POST', { contenido: TEXTO }), 201).mensaje;
    const respuesta = await propietario(ruta);
    assert.match(respuesta.tipo, /^application\/json/i);
    const mensaje = comprobar(respuesta, 200).mensajes.find((m) => m.id === alta.id);
    assert.equal(mensaje.contenido, TEXTO);
    // Ejecutar las funciones reales del renderizador de expediente con un DOM mínimo.
    // No equivale a ejecutar el centro de mensajería productivo en navegador.
    const fuente = await readFile(new URL('../frontend/js/app.js', import.meta.url), 'utf8');
    function extraer(nombre, siguiente) {
      const inicio = fuente.indexOf(`function ${nombre}(`);
      const fin = fuente.indexOf(`function ${siguiente}(`, inicio + 1);
      assert.ok(inicio >= 0 && fin > inicio);
      return fuente.slice(inicio, fin).trim().replace(/async\s*$/, '');
    }
    function nodo(tag) {
      return { tag, hijos: [], textContent: '', append(h) { this.hijos.push(h); }, replaceChildren(...h) { this.hijos = h; }, setAttribute() {}, set innerHTML(_) { assert.fail('No debe interpretar HTML de mensajes'); } };
    }
    const lista = nodo('ol');
    const vacio = nodo('p');
    runInNewContext(`${extraer('elemento', 'punto')}\n${extraer('pintarChat', 'cargarChat')}\npintarChat([mensaje]);`, { document: { createElement: nodo }, $: (id) => id === 'lista-chat' ? lista : vacio, mensaje, fechaCorta: () => '08/12/2026', FORMATO_HORA: { format: () => '10:00' } });
    assert.equal(lista.hijos.length, 1);
    const cuerpo = lista.hijos[0].hijos.find((h) => h.tag === 'p');
    assert.equal(cuerpo.textContent, TEXTO);
    assert.equal(cuerpo.hijos.length, 0);
  });
});
