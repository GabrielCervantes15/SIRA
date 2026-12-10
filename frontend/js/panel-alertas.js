/**
 * HU5-9 (EQ-169) · Panel de alertas en la pantalla principal (columna izquierda de Aspirantes).
 *
 * - Lista las alertas pendientes del colaborador (GET /api/v1/alertas, EQ-167), en el orden del
 *   servidor: solicitud humana, contingencia e inactividad; las más antiguas primero.
 * - Contador de pendientes en el encabezado.
 * - Tiempo real: mientras no exista el canal SSE de HU 4 (EQ-139), consulta cada 20 s con la
 *   pestaña visible, al volver a la pestaña y cuando otra parte de la app avisa con el evento
 *   `sira:alertas-cambiaron`. `refrescar()` es el punto donde se conectará el SSE.
 * - Clic en la tarjeta principal: descarta la alerta de pendientes, actualiza el contador y abre el chat.
 *   El descarte queda en el historial y no equivale a tomar la conversación ni a responder al aspirante.
 * - Menú de cada alerta (EQ-170): Abrir conversación, Ver expediente y Descartar alerta. Descartar
 *   pide confirmación; al confirmar, la alerta sale de la lista y queda en el historial (EQ-168).
 * - Solo para colaboradores: el administrador no tiene cartera (EQ-167 responde 403).
 */
import {
  idsNuevos, INTERVALO_SONDEO_MS, INTERVALO_TIEMPO_MS, mensajeErrorDescarte, OPCIONES_MENU_ALERTA, TEXTO_AYUDA_ALERTAS,
  TEXTO_ERROR_ALERTAS, TEXTO_SIN_ALERTAS, ejecutarAccionPrincipalAlerta, textoAlerta,
  textoConfirmacionDescarte, textoContador, textoMasPendientes, tiempoRelativo,
} from "./alertas-logica.js";

export const EVENTO_ALERTAS_CAMBIARON = "sira:alertas-cambiaron";
const LIMITE = 50;

function nodo(etiqueta, atributos = {}, hijos = []) {
  const el = document.createElement(etiqueta);
  for (const [clave, valor] of Object.entries(atributos)) {
    if (clave === "text") el.textContent = valor;
    else if (clave === "class") el.className = valor;
    else el.setAttribute(clave, valor);
  }
  el.append(...hijos);
  return el;
}

/**
 * @param {{ api: { alertas: { listar: Function, descartar: Function } }, contenedor: HTMLElement, esColaborador: boolean,
 *   abrirConversacion: (aspiranteId: string) => void, abrirExpediente?: (aspiranteId: string) => void }} opciones
 * @returns {{ refrescar: () => Promise<void>, detener: () => void } | null}
 */
export function inicializarPanelAlertas({ api, contenedor, esColaborador, abrirConversacion, abrirExpediente = abrirConversacion }) {
  if (!contenedor) return null;
  if (!esColaborador) {
    contenedor.hidden = true;
    return null;
  }
  contenedor.hidden = false;

  const contador = nodo("span", { class: "alertas-contador", id: "alertas-contador", "aria-live": "polite", text: "" });
  const titulo = nodo("h2", { id: "titulo-alertas" }, [
    nodo("span", { class: "alertas-campana", "aria-hidden": "true", text: "🔔" }), " Alertas ", contador,
  ]);
  const ayuda = nodo("p", { class: "alertas-ayuda", text: TEXTO_AYUDA_ALERTAS });
  const estadoTexto = nodo("p", { class: "alertas-estado", role: "status" });
  const reintentar = nodo("button", { type: "button", class: "boton alertas-reintentar", text: "Reintentar" });
  reintentar.hidden = true;
  const lista = nodo("ul", { class: "alertas-lista", "aria-labelledby": "titulo-alertas" });
  const nota = nodo("p", { class: "alertas-nota" });
  const aviso = nodo("p", { class: "alertas-aviso", role: "alert" });
  aviso.hidden = true;
  contenedor.replaceChildren(titulo, ayuda, estadoTexto, reintentar, aviso, lista, nota);

  // EQ-170: un solo menú flotante y un solo diálogo de confirmación para todas las tarjetas.
  const menu = nodo("ul", { class: "alerta-menu", role: "menu", id: "menu-alerta" });
  menu.hidden = true;
  document.body.append(menu);
  const dialogo = crearDialogoConfirmacion();
  let menuAbierto = null;

  function cerrarMenu({ devolverFoco = false } = {}) {
    if (!menuAbierto) return;
    menu.hidden = true;
    menuAbierto.boton.setAttribute("aria-expanded", "false");
    if (devolverFoco) menuAbierto.boton.focus();
    menuAbierto = null;
  }

  function abrirMenu(boton, alerta) {
    if (menuAbierto?.boton === boton) { cerrarMenu(); return; }
    cerrarMenu();
    menu.replaceChildren(...OPCIONES_MENU_ALERTA.map(({ accion, texto, peligro }) => {
      const opcion = nodo("button", { type: "button", role: "menuitem", class: peligro ? "peligro" : "", text });
      opcion.addEventListener("click", () => { cerrarMenu(); ejecutar(accion, alerta); });
      return nodo("li", { role: "none" }, [opcion]);
    }));
    const caja = boton.getBoundingClientRect();
    menu.style.top = `${window.scrollY + caja.bottom + 4}px`;
    menu.style.left = `${Math.max(8, window.scrollX + caja.right - 220)}px`;
    menu.hidden = false;
    boton.setAttribute("aria-expanded", "true");
    menuAbierto = { boton };
    menu.querySelector("button")?.focus();
  }

  async function abrirAlerta(alerta, boton = null) {
    aviso.hidden = true;
    if (boton) {
      boton.disabled = true;
      boton.setAttribute("aria-busy", "true");
    }
    try {
      await ejecutarAccionPrincipalAlerta(alerta, {
        descartar: (id) => api.alertas.descartar(id),
        quitarLocalmente: quitarAlertaLocalmente,
        refrescar,
        abrirConversacion,
      });
      window.dispatchEvent(new CustomEvent("sira:alerta-descartada", { detail: { aspiranteId: alerta.aspirante.id } }));
    } catch (error) {
      aviso.textContent = mensajeErrorDescarte(error);
      aviso.hidden = false;
      // Sincroniza el panel si otra acción cambió el estado mientras se pulsaba la tarjeta.
      await refrescar();
    } finally {
      if (boton) {
        boton.disabled = false;
        boton.removeAttribute("aria-busy");
      }
    }
  }

  async function ejecutar(accion, alerta) {
    if (accion === "conversacion") return abrirConversacion(alerta.aspirante.id);
    if (accion === "expediente") return abrirExpediente(alerta.aspirante.id);
    if (accion !== "descartar") return undefined;
    const { nombre } = textoAlerta(alerta);
    if (!(await dialogo.confirmar(textoConfirmacionDescarte(nombre)))) return undefined;
    aviso.hidden = true;
    let descartada = false;
    try {
      await api.alertas.descartar(alerta.id);
      descartada = true;
      quitarAlertaLocalmente(alerta.id);
    } catch (error) {
      if (error?.estado === 409) quitarAlertaLocalmente(alerta.id);
      else {
        aviso.textContent = mensajeErrorDescarte(error);
        aviso.hidden = false;
      }
    }
    await refrescar();
    if (descartada) window.dispatchEvent(new CustomEvent("sira:alerta-descartada", { detail: { aspiranteId: alerta.aspirante.id } }));
    return undefined;
  }

  const alClicFuera = (e) => { if (menuAbierto && !menu.contains(e.target) && e.target !== menuAbierto.boton) cerrarMenu(); };
  const alTecla = (e) => {
    if (!menuAbierto) return;
    if (e.key === "Escape") { cerrarMenu({ devolverFoco: true }); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const opciones = [...menu.querySelectorAll("button")];
      const i = opciones.indexOf(document.activeElement);
      opciones[(i + (e.key === "ArrowDown" ? 1 : opciones.length - 1)) % opciones.length]?.focus();
      e.preventDefault();
    }
  };
  document.addEventListener("click", alClicFuera);
  document.addEventListener("keydown", alTecla);

  let alertas = null;
  let totalPendientes = 0;
  let solicitudRefresco = 0;
  let primeraCarga = true;

  function pintarTiempos() {
    const ahora = new Date();
    for (const el of lista.querySelectorAll("[data-creada-en]")) el.textContent = tiempoRelativo(el.dataset.creadaEn, ahora);
  }

  function pintar(datos, nuevas) {
    totalPendientes = datos.total;
    contador.textContent = textoContador(datos.total);
    contador.classList.toggle("vacio", datos.total === 0);
    estadoTexto.textContent = datos.total === 0 ? TEXTO_SIN_ALERTAS : "";
    estadoTexto.hidden = datos.total !== 0;
    reintentar.hidden = true;
    cerrarMenu();
    lista.replaceChildren(...datos.alertas.map((alerta) => {
      const { nombre, frase, complementos } = textoAlerta(alerta);
      const boton = nodo("button", {
        type: "button", class: "alerta-tarjeta", "data-motivo": alerta.motivo,
        title: `Creada: ${alerta.creadaEnLocal ?? alerta.creadaEn}`,
      }, [
        nodo("span", { class: "alerta-texto" }, [nodo("strong", { text: nombre }), ` ${frase}`]),
        ...complementos.map((c) => nodo("span", { class: "alerta-complemento", text: c })),
        nodo("span", { class: "alerta-tiempo", "data-creada-en": alerta.creadaEn, text: tiempoRelativo(alerta.creadaEn) }),
      ]);
      boton.setAttribute("aria-label", `Quitar alerta de pendientes y abrir chat de ${nombre}`);
      boton.addEventListener("click", () => abrirAlerta(alerta, boton));
      const botonMenu = nodo("button", {
        type: "button", class: "alerta-mas", "aria-haspopup": "menu", "aria-expanded": "false", "aria-controls": "menu-alerta",
        "aria-label": `Opciones de la alerta de ${nombre}`, text: "⋯",
      });
      botonMenu.addEventListener("click", (e) => { e.stopPropagation(); abrirMenu(botonMenu, alerta); });
      return nodo("li", { class: nuevas.has(alerta.id) ? "alerta nueva" : "alerta" }, [boton, botonMenu]);
    }));
    nota.textContent = textoMasPendientes(datos.alertas.length, datos.total);
  }

  function quitarAlertaLocalmente(alertaId) {
    if (!Array.isArray(alertas) || !alertas.some((a) => a.id === alertaId)) return;
    alertas = alertas.filter((a) => a.id !== alertaId);
    totalPendientes = Math.max(0, totalPendientes - 1);
    pintar({ alertas, total: totalPendientes }, new Set());
  }

  async function refrescar() {
    // Cada petición recibe una versión; una respuesta antigua nunca pisa una más reciente.
    // Esto permite refrescar inmediatamente después de quitar una alerta aunque hubiera un sondeo en curso.
    const miSolicitud = ++solicitudRefresco;
    if (primeraCarga) {
      estadoTexto.hidden = false;
      estadoTexto.textContent = "Cargando alertas…";
    }
    try {
      const datos = await api.alertas.listar({ limite: LIMITE });
      if (miSolicitud !== solicitudRefresco) return;
      pintar(datos, idsNuevos(alertas, datos.alertas));
      alertas = datos.alertas;
      primeraCarga = false;
    } catch (error) {
      if (miSolicitud !== solicitudRefresco) return;
      if (error?.estado === 403) {
        detener();
        contenedor.hidden = true;
        return;
      }
      // Si ya había una lista, se deja visible y se intenta en el siguiente ciclo.
      if (primeraCarga) {
        lista.replaceChildren();
        contador.textContent = "";
        estadoTexto.hidden = false;
        estadoTexto.textContent = TEXTO_ERROR_ALERTAS;
        reintentar.hidden = false;
      }
    }
  }

  reintentar.addEventListener("click", () => { primeraCarga = true; refrescar(); });
  const alVolver = () => { if (document.visibilityState === "visible") refrescar(); };
  const alCambiar = () => refrescar();
  document.addEventListener("visibilitychange", alVolver);
  window.addEventListener(EVENTO_ALERTAS_CAMBIARON, alCambiar);
  const sondeo = window.setInterval(() => { if (document.visibilityState === "visible") refrescar(); }, INTERVALO_SONDEO_MS);
  const reloj = window.setInterval(pintarTiempos, INTERVALO_TIEMPO_MS);

  function detener() {
    solicitudRefresco += 1;
    window.clearInterval(sondeo);
    window.clearInterval(reloj);
    document.removeEventListener("visibilitychange", alVolver);
    document.removeEventListener("click", alClicFuera);
    document.removeEventListener("keydown", alTecla);
    window.removeEventListener(EVENTO_ALERTAS_CAMBIARON, alCambiar);
    cerrarMenu();
  }

  refrescar();
  return { refrescar, detener };
}

/** Diálogo modal de confirmación (EQ-170). Devuelve una promesa con true si se confirma. */
function crearDialogoConfirmacion() {
  const texto = nodo("p", { id: "confirmar-descarte-texto" });
  const cancelar = nodo("button", { type: "button", class: "boton", value: "cancelar", text: "Cancelar" });
  const aceptar = nodo("button", { type: "button", class: "boton boton-peligro", value: "aceptar", text: "Descartar" });
  const dialogo = nodo("dialog", { class: "dialogo-descarte", "aria-labelledby": "confirmar-descarte-titulo", "aria-describedby": "confirmar-descarte-texto" }, [
    nodo("h3", { id: "confirmar-descarte-titulo", text: "Descartar alerta" }), texto,
    nodo("div", { class: "dialogo-acciones" }, [cancelar, aceptar]),
  ]);
  document.body.append(dialogo);
  let resolver = null;
  const terminar = (valor) => { if (dialogo.open) dialogo.close(); resolver?.(valor); resolver = null; };
  cancelar.addEventListener("click", () => terminar(false));
  aceptar.addEventListener("click", () => terminar(true));
  dialogo.addEventListener("cancel", (e) => { e.preventDefault(); terminar(false); });
  return {
    confirmar(mensaje) {
      texto.textContent = mensaje;
      return new Promise((resolve) => {
        resolver = resolve;
        if (typeof dialogo.showModal === "function") dialogo.showModal();
        else resolve(window.confirm(mensaje));
        cancelar.focus();
      });
    },
  };
}
