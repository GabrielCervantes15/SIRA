/**
 * HU5-8 (EQ-168) · Descarte definitivo archivado en la línea de tiempo de HU 3.
 * HU5-10 (EQ-170) · Menú contextual del panel (descartar, chat, expediente).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  actividadDescarte, crearArchivadoDescarte, crearDeteccionInactividad, descartarAlerta, RepositorioAlertasMemoria,
  TIPO_ALERTA_DESCARTADA, TIPO_EVENTO_HISTORIAL_DESCARTE,
} from "../src/modulos/alertas/index.js";
import { RepositorioMensajeriaMemoria } from "../src/modulos/mensajeria/index.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { crearServidor } from "../src/servidor.js";
import { mensajeErrorDescarte, OPCIONES_MENU_ALERTA, textoConfirmacionDescarte } from "../frontend/js/alertas-logica.js";
import { nuevaAlerta } from "./helpers/contrato-repositorio-alertas.js";

const AHORA = Date.parse("2026-12-09T22:00:00.000Z");
const DIA = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();

// ---------------------------------------------------------------------------
// EQ-168 · archivado
// ---------------------------------------------------------------------------
test("[EQ-168] actividadDescarte: evento ALERTA_DESCARTADA con quién, cuándo, motivos y la alerta", () => {
  const alerta = descartarAlerta(
    { ...nuevaAlerta({ aspiranteId: "asp-001" }), motivosComplementarios: ["CONTINGENCIA_BOT"] },
    { por: "00000252115", en: iso(AHORA) },
  );
  assert.deepEqual(actividadDescarte(alerta), {
    aspiranteId: "asp-001", tipoEvento: "ALERTA_DESCARTADA", titulo: "Alerta descartada",
    detalle: "Solicitud de atención humana y El asistente no encontró una respuesta confiable. No volverá a aparecer.",
    autorTipo: "COLABORADOR", autorId: "00000252115", fechaEvento: iso(AHORA),
    metadatos: {
      alertaId: alerta.id, motivo: "SOLICITUD_HUMANA", motivosComplementarios: ["CONTINGENCIA_BOT"],
      creadaEn: alerta.creadaEn, ocurrioEn: alerta.ocurrioEn, conversacionId: "conv-1",
    },
  });
});

test("[EQ-168] El archivado registra en el historial y publica el evento; si el historial falla, el descarte se mantiene", async () => {
  const historial = [];
  const bus = crearBusEnMemoria();
  const publicados = [];
  bus.suscribir(TIPO_ALERTA_DESCARTADA, (e) => { publicados.push(e); });
  const archivar = crearArchivadoDescarte({ registrarActividad: async (e) => { historial.push(e); }, bus });
  const alerta = descartarAlerta(nuevaAlerta(), { por: "00000252115", en: iso(AHORA) });
  assert.deepEqual(await archivar(alerta), { archivado: true });
  assert.equal(historial[0].tipoEvento, TIPO_EVENTO_HISTORIAL_DESCARTE);
  assert.deepEqual([publicados[0].eventId, publicados[0].datos.descartadaPor], [`${alerta.id}:descartada`, "00000252115"]);
  assert.deepEqual(await archivar(nuevaAlerta()), { archivado: false }, "solo alertas descartadas");

  const errores = [];
  const roto = crearArchivadoDescarte({ registrarActividad: async () => { throw new Error("historial caído"); }, registrarError: (m) => errores.push(m) });
  assert.deepEqual(await roto(alerta), { archivado: false });
  assert.match(errores[0], /historial caído/);
  assert.throws(() => crearArchivadoDescarte({}), /registrarActividad/);
});

test("[EQ-168] Definitivo: la tarea de inactividad no la vuelve a crear aunque el aspirante siga sin escribir", async () => {
  const mensajeria = new RepositorioMensajeriaMemoria({ reloj: () => new Date(AHORA) });
  const conv = await mensajeria.crearConversacion({ aspiranteId: "asp-1" });
  await mensajeria.agregarMensaje(conv.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "hola", fechaEnvio: iso(AHORA - 8 * DIA) });
  const repositorio = new RepositorioAlertasMemoria();
  const reloj = { ms: AHORA };
  const deteccion = crearDeteccionInactividad({
    repositorio, buscarUltimosEntrantes: (f) => mensajeria.ultimosEntrantesPorAspirante(f),
    resolverDestino: async () => ({ colaboradorId: "00000252115", campus: "C", estadoSolicitud: "EN_REVISION" }), reloj: () => new Date(reloj.ms),
  });
  assert.equal((await deteccion.ejecutar()).creadas, 1);
  const [alerta] = (await repositorio.listarPendientes({ colaboradorId: "00000252115" })).alertas;
  await repositorio.guardarTransicion(descartarAlerta(alerta, { por: "00000252115", en: new Date(reloj.ms) }));
  for (const dias of [1, 7, 30]) {
    reloj.ms = AHORA + dias * DIA;
    assert.equal((await deteccion.ejecutar()).creadas, 0, `${dias} días después sigue sin aparecer`);
  }
  assert.equal(await repositorio.contarPendientes({ colaboradorId: "00000252115" }), 0);
});

test("[EQ-168] De punta a punta: descartar por la API deja la alerta fuera y el descarte en la línea de tiempo del expediente", async () => {
  const servidor = crearServidor({ reloj: () => AHORA, duracionSesionMs: DIA });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    const alerta = nuevaAlerta({ aspiranteId: "asp-001", creadaEn: iso(AHORA - 3_600_000), ocurrioEn: iso(AHORA - 3_600_000) });
    await servidor.alertas.repositorio.registrar(alerta);
    const cookie = (await fetch(`${base}/api/v1/auth/login`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: "00000252115", password: "Password123!" }),
    })).headers.get("set-cookie").split(";")[0];
    const r = await fetch(`${base}/api/v1/alertas/${alerta.id}/descartar`, {
      method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ confirmado: true }),
    });
    const cuerpo = await r.json();
    assert.deepEqual([r.status, cuerpo.alerta.estado, cuerpo.archivadoEnHistorial, cuerpo.pendientes], [200, "DESCARTADA", true, 0]);

    const actividades = await (await fetch(`${base}/api/v1/monitoreo/aspirantes/asp-001/actividades`, { headers: { Cookie: cookie } })).json();
    const lista = actividades.datos ?? actividades.actividades ?? actividades;
    const descarte = lista.find((a) => a.tipo === "ALERTA_DESCARTADA");
    assert.ok(descarte, "aparece en la línea de tiempo");
    assert.equal(descarte.texto, "Alerta descartada — Solicitud de atención humana. No volverá a aparecer.");
    assert.equal(descarte.fecha, iso(AHORA));
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
});

test("[EQ-168] Migración 13: agrega ALERTA_DESCARTADA a los tipos del historial y se puede volver a ejecutar", () => {
  const sql = readFileSync(new URL("../docker/postgres/migrations/13_historial_alerta_descartada.sql", import.meta.url), "utf8");
  assert.match(sql, /'MENSAJE_AUTOMATICO', 'ALERTA_DESCARTADA'/);
  assert.match(sql, /DROP CONSTRAINT IF EXISTS ck_historial_tipo_evento/);
  for (const tipo of ["MENSAJE_ENVIADO", "CONSTANCIA_ENTREGADA", "CAMBIO_ESTADO", "RECHAZO_SOLICITUD", "NOTA_SEGUIMIENTO"]) assert.ok(sql.includes(`'${tipo}'`), tipo);
  assert.match(readFileSync(new URL("../frontend/js/app.js", import.meta.url), "utf8"), /ALERTA_DESCARTADA: "Alerta descartada"/);
});

// ---------------------------------------------------------------------------
// EQ-170 · menú contextual
// ---------------------------------------------------------------------------
test("[EQ-170] Opciones del menú, confirmación y mensajes de error", () => {
  assert.deepEqual(OPCIONES_MENU_ALERTA.map((o) => o.texto), ["Abrir conversación", "Ver expediente", "Descartar alerta"]);
  assert.deepEqual(OPCIONES_MENU_ALERTA.filter((o) => o.peligro).map((o) => o.accion), ["descartar"]);
  assert.equal(textoConfirmacionDescarte("Daniel Torres"),
    "¿Descartar la alerta de Daniel Torres? No volverá a aparecer, aunque siga sin responder, y quedará registrada en su historial.");
  assert.match(textoConfirmacionDescarte(""), /este aspirante/);
  assert.equal(mensajeErrorDescarte({ estado: 409 }), "Esta alerta ya fue atendida o descartada.");
  assert.equal(mensajeErrorDescarte({ estado: 404 }), "La alerta ya no está en tu cartera.");
  assert.match(mensajeErrorDescarte(new Error("red")), /Inténtalo de nuevo/);
});

test("[EQ-170] El panel arma el menú accesible y el descarte pide confirmación antes de llamar a la API", () => {
  const panel = readFileSync(new URL("../frontend/js/panel-alertas.js", import.meta.url), "utf8");
  for (const fragmento of ['"aria-haspopup": "menu"', 'role: "menuitem"', 'nodo("dialog"', "dialogo.confirmar(textoConfirmacionDescarte(nombre))", 'e.key === "Escape"', 'Quitar alerta de pendientes y abrir chat', 'ejecutarAccionPrincipalAlerta(alerta']) {
    assert.ok(panel.includes(fragmento), fragmento);
  }
  const menuDescartar = panel.slice(panel.indexOf('if (accion !== "descartar")'), panel.indexOf("const alClicFuera"));
  assert.ok(menuDescartar.indexOf("dialogo.confirmar(") < menuDescartar.indexOf("api.alertas.descartar("), "el menú conserva confirmación explícita antes de descartar");
  assert.match(panel, /descartar: \(id\) => api\.alertas\.descartar\(id\)/, "la tarjeta principal también usa el endpoint de descarte");
  const api = readFileSync(new URL("../frontend/js/api.js", import.meta.url), "utf8");
  assert.match(api, /descartar: \(id\) => pedir\(`\/api\/v1\/alertas\/\$\{encodeURIComponent\(id\)\}\/descartar`, \{\}, \{ method: "POST", body: \{ confirmado: true \} \}\)/);
});
