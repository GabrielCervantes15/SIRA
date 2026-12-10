/** EQ-141 · Regresión de búsqueda: una nueva consulta no debe perderse si la anterior sigue cargando. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearControlCargaLista } from "../frontend/js/chat-logica.js";
import { ejecutarAccionPrincipalAlerta, mensajeErrorDescarte, TEXTO_AYUDA_ALERTAS } from "../frontend/js/alertas-logica.js";

test("[EQ-141] conserva la última búsqueda si el usuario escribe mientras carga la lista", () => {
  const control = crearControlCargaLista();

  assert.equal(control.iniciar(true), true, "la primera consulta inicia");
  assert.equal(control.iniciar(true), false, "la consulta nueva no compite con la petición activa");
  assert.equal(control.iniciar(true), false, "varios cambios se agrupan en una sola recarga");
  assert.equal(control.terminar(), true, "al terminar se solicita una recarga con el texto más reciente");
  assert.equal(control.iniciar(true), true, "la recarga pendiente puede comenzar");
  assert.equal(control.terminar(), false, "no queda otra recarga pendiente");
});

test("[HU5-9] la ayuda explica que un clic quita la alerta de pendientes y abre el chat", () => {
  assert.match(TEXTO_AYUDA_ALERTAS, /pulsa una alerta para quitarla de pendientes/i);
  assert.match(TEXTO_AYUDA_ALERTAS, /descartada en el historial/i);
  assert.match(TEXTO_AYUDA_ALERTAS, /no significa que la conversación ya esté atendida/i);
});

test("[HU5-9] un clic en cualquier tipo de alerta la descarta, refresca la bandeja y abre el chat", async () => {
  for (const motivo of ["SOLICITUD_HUMANA", "CONTINGENCIA_BOT", "INACTIVIDAD"]) {
    const llamadas = [];
    await ejecutarAccionPrincipalAlerta({ id: `alerta-${motivo}`, motivo, aspirante: { id: "asp-1" } }, {
      descartar: async (id) => llamadas.push(["descartar", id]),
      refrescar: async () => llamadas.push(["refrescar"]),
      abrirConversacion: async (id) => llamadas.push(["abrir", id]),
    });
    assert.deepEqual(llamadas, [["descartar", `alerta-${motivo}`], ["refrescar"], ["abrir", "asp-1"]], motivo);
  }
});

test("[HU5-9] si la alerta ya cambió de estado en paralelo, refresca y abre el chat", async () => {
  const llamadas = [];
  await ejecutarAccionPrincipalAlerta({ id: "alerta-1", aspirante: { id: "asp-1" } }, {
    descartar: async () => { throw Object.assign(new Error("ya no está pendiente"), { estado: 409 }); },
    refrescar: async () => llamadas.push(["refrescar"]),
    abrirConversacion: async (id) => llamadas.push(["abrir", id]),
  });
  assert.deepEqual(llamadas, [["refrescar"], ["abrir", "asp-1"]]);
});

test("[HU5-9] una falla al descartar no navega y muestra un error entendible", async () => {
  let abierta = false;
  await assert.rejects(ejecutarAccionPrincipalAlerta({ id: "alerta-1", aspirante: { id: "asp-1" } }, {
    descartar: async () => { throw Object.assign(new Error("sin permiso"), { estado: 403 }); },
    refrescar: async () => {}, abrirConversacion: async () => { abierta = true; },
  }));
  assert.equal(abierta, false);
  assert.equal(mensajeErrorDescarte({ estado: 403 }), "No tienes permiso para quitar esta alerta.");
  assert.equal(mensajeErrorDescarte({ estado: 404 }), "La alerta ya no está en tu cartera.");
  assert.match(mensajeErrorDescarte(new Error("red")), /Inténtalo de nuevo/i);
});
