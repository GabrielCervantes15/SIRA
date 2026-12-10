/**
 * HU4-15/16/17 (EQ-141, EQ-142, EQ-143) · Pantalla del chat del colaborador (/app/chat.html).
 *
 * EQ-141 Lista de conversaciones (búsqueda, filtros por estado y no leídas, carga incremental al bajar) y panel de
 *        la conversación (origen de cada mensaje, estados de entrega, separadores por día, mensajes anteriores
 *        por cursor). Todo en vivo con la conexión compartida de EQ-140 (chat-canal.js), sin abrir otra.
 * EQ-142 Caja de texto según EQ-134: bloqueada con su motivo o habilitada; «Tomar conversación» pausa la IA y
 *        «Devolver a la IA» la reactiva. Envío con clave de idempotencia (un reintento no duplica).
 * EQ-143 `?aspirante=ID` abre la conversación de ese aspirante (botón Chat del expediente y alertas de HU 5);
 *        el ícono de la cabecera abre su expediente.
 * Todo el texto se pinta con textContent.
 */
import { obtenerCanalChat } from "./chat-canal.js";
import { inicialesUsuario } from "./usuario.js";
import {
  FILTROS, TAMANO_HISTORIAL, TAMANO_LISTA, agruparPorDia, aplicarEstadoEntrega, crearControlCargaLista, estadoCaja, fusionarMensajes,
  mensajeErrorEnvio, presentarConversacion, presentarMensaje, urlExpediente, validarMensaje,
} from "./chat-logica.js";

const API = "/api/v1/chat";
const $ = (id) => document.getElementById(id);
let simuladorWhatsAppDisponible = false;

function actualizarEnlaceSimulador() {
  const enlace = $("abrir-simulador-chat");
  const enlaceSinConversacion = $("abrir-simulador-sin-conversacion");
  const aspiranteId = estado.actual?.aspirante?.id;
  const aspiranteIdSolicitado = new URLSearchParams(window.location.search).get("aspirante");
  if (enlace) {
    enlace.hidden = !simuladorWhatsAppDisponible || !aspiranteId;
    if (aspiranteId) enlace.href = `/app/simulador.html?aspirante=${encodeURIComponent(aspiranteId)}`;
  }
  if (enlaceSinConversacion) {
    const idPendiente = !estado.actual ? aspiranteIdSolicitado : null;
    enlaceSinConversacion.hidden = !simuladorWhatsAppDisponible || !idPendiente;
    if (idPendiente) enlaceSinConversacion.href = `/app/simulador.html?aspirante=${encodeURIComponent(idPendiente)}`;
  }
}
const ICONOS = {
  bot: "M12 2a1 1 0 0 1 1 1v1h4a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h4V3a1 1 0 0 1 1-1M9 10a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3m6 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3",
  asesor: "M12 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10m0 12c4.42 0 8 1.79 8 4v2H4v-2c0-2.21 3.58-4 8-4",
  sistema: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2m0 4v10h16V8l-8 5z",
};

const estado = {
  filtro: "todas", busqueda: "", conversaciones: [], total: 0,
  actual: null, mensajes: [], hayMasAntiguos: false, cursorAntes: null, caja: null, enviando: false, claveEnvio: null,
  cargandoAnteriores: false,
};

// ------------------------------------------------------------------ utilidades
async function pedir(ruta, { method = "GET", body } = {}) {
  const r = await fetch(ruta, {
    method, credentials: "same-origin", cache: "no-store",
    headers: body ? { Accept: "application/json", "Content-Type": "application/json" } : { Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const cuerpo = await r.json().catch(() => ({}));
  if (r.status === 401) { window.location.replace("/?expired=1"); throw new Error("Sesión expirada."); }
  if (!r.ok) throw Object.assign(new Error(cuerpo.mensaje ?? "No se pudo completar la operación."), { estado: r.status, codigo: cuerpo.codigo, detalle: cuerpo });
  return cuerpo;
}

function el(etiqueta, clase, texto) {
  const nodo = document.createElement(etiqueta);
  if (clase) nodo.className = clase;
  if (texto !== undefined) nodo.textContent = texto;
  return nodo;
}

function icono(nombre) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", ICONOS[nombre] ?? ICONOS.sistema);
  svg.append(p);
  return svg;
}

const ahora = () => new Date().toISOString();
const controlCargaLista = crearControlCargaLista();

// ------------------------------------------------------------------ EQ-141 · lista
function parametrosLista(offset) {
  const filtro = FILTROS.find((f) => f.id === estado.filtro) ?? FILTROS[0];
  const p = new URLSearchParams({ limit: String(TAMANO_LISTA), offset: String(offset), ...filtro.parametros });
  if (estado.busqueda) p.set("busqueda", estado.busqueda);
  return p;
}

async function cargarLista({ reiniciar = false } = {}) {
  if (!controlCargaLista.iniciar(reiniciar)) return;
  if (!reiniciar && estado.conversaciones.length >= estado.total && estado.total > 0) {
    controlCargaLista.terminar();
    return;
  }
  $("conversaciones").setAttribute("aria-busy", "true");
  $("lista-estado").textContent = "Cargando conversaciones…";
  try {
    const offset = reiniciar ? 0 : estado.conversaciones.length;
    const datos = await pedir(`${API}/conversaciones?${parametrosLista(offset)}`);
    const nuevas = reiniciar ? datos.conversaciones : [...estado.conversaciones, ...datos.conversaciones.filter((c) => !estado.conversaciones.some((x) => x.id === c.id))];
    estado.conversaciones = nuevas;
    estado.total = datos.total;
    pintarLista();
    $("lista-estado").textContent = datos.total === 0
      ? (estado.busqueda || estado.filtro !== "todas" ? "No hay conversaciones con ese filtro." : "Aún no tienes conversaciones.")
      : nuevas.length < datos.total ? `${nuevas.length} de ${datos.total} · baja para ver más` : `${datos.total} conversaciones`;
  } catch (error) {
    $("lista-estado").textContent = error.message;
  } finally {
    $("conversaciones").setAttribute("aria-busy", "false");
    // Si el usuario cambió la búsqueda/filtro durante la petición, repetir una sola
    // vez con el estado más reciente en lugar de descartar la nueva consulta.
    if (controlCargaLista.terminar()) queueMicrotask(() => cargarLista({ reiniciar: true }));
  }
}

function pintarLista() {
  const momento = ahora();
  $("conversaciones").replaceChildren(...estado.conversaciones.map((c) => {
    const vista = presentarConversacion(c, momento);
    const li = document.createElement("li");
    const boton = el("button", "chat-item");
    boton.type = "button";
    boton.dataset.id = c.id;
    if (c.id === estado.actual?.id) boton.setAttribute("aria-current", "true");
    const avatar = el("span", "chat-avatar", vista.iniciales);
    avatar.setAttribute("aria-hidden", "true");
    const datos = el("span", "chat-item-datos");
    datos.append(el("strong", "", vista.nombre), el("span", "", vista.vistaPrevia));
    const lado = el("span", "chat-item-lado");
    lado.append(el("time", "", vista.hora));
    if (vista.noLeidos) {
      const badge = el("span", "chat-item-noleidos", vista.noLeidos);
      badge.setAttribute("aria-label", `${vista.noLeidos} sin leer`);
      lado.append(badge);
    }
    if (vista.estado.tono === "pendiente" || vista.estado.tono === "humana") {
      const chip = el("span", "chat-item-estado", vista.estado.texto);
      chip.dataset.tono = vista.estado.tono;
      lado.append(chip);
    }
    boton.append(avatar, datos, lado);
    boton.addEventListener("click", () => abrirConversacion(c));
    li.append(boton);
    return li;
  }));
}

function actualizarEnLista(conversacionId, cambios, { alInicio = false } = {}) {
  const i = estado.conversaciones.findIndex((c) => c.id === conversacionId);
  if (i < 0) return false;
  const actualizada = { ...estado.conversaciones[i], ...cambios };
  estado.conversaciones.splice(i, 1);
  if (alInicio) estado.conversaciones.unshift(actualizada);
  else estado.conversaciones.splice(i, 0, actualizada);
  pintarLista();
  return true;
}

function configurarLista() {
  $("filtros").replaceChildren(...FILTROS.map((f) => {
    const b = el("button", "chat-filtro", f.texto);
    b.type = "button";
    b.setAttribute("aria-pressed", String(f.id === estado.filtro));
    b.addEventListener("click", () => {
      estado.filtro = f.id;
      document.querySelectorAll(".chat-filtro").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      cargarLista({ reiniciar: true });
    });
    return b;
  }));
  let espera;
  $("buscar").addEventListener("input", () => {
    clearTimeout(espera);
    espera = setTimeout(() => { estado.busqueda = $("buscar").value.trim().slice(0, 100); cargarLista({ reiniciar: true }); }, 300);
  });
  // Carga incremental: al acercarse al final de la lista se pide la siguiente página.
  $("conversaciones").addEventListener("scroll", (e) => {
    const lista = e.currentTarget;
    if (lista.scrollHeight - lista.scrollTop - lista.clientHeight < 120) cargarLista();
  });
}

// ------------------------------------------------------------------ EQ-141 · conversación
async function abrirConversacion(conversacion) {
  estado.actual = conversacion;
  actualizarEnlaceSimulador();
  estado.mensajes = [];
  estado.hayMasAntiguos = false;
  estado.cursorAntes = null;
  estado.caja = null;
  estado.claveEnvio = null;
  document.querySelectorAll(".chat-item").forEach((b) => {
    if (b.dataset.id === conversacion.id) b.setAttribute("aria-current", "true");
    else b.removeAttribute("aria-current");
  });
  $("chat").classList.add("con-conversacion");
  $("panel-vacio").hidden = true;
  $("panel-activa").hidden = false;
  const vista = presentarConversacion(conversacion, ahora());
  $("panel-avatar").textContent = vista.iniciales;
  $("panel-nombre").textContent = vista.nombre;
  $("panel-detalle").textContent = vista.detalle;
  $("ver-expediente").href = urlExpediente(conversacion.aspirante?.id);
  pintarEstado(conversacion.estado);
  $("mensajes").replaceChildren(el("p", "chat-dia", "Cargando mensajes…"));
  $("caja-aviso").textContent = "";
  try { window.history.replaceState(null, "", `/app/chat.html?aspirante=${encodeURIComponent(conversacion.aspirante?.id ?? "")}`); } catch { /* sin History API */ }
  await Promise.all([cargarMensajes(), cargarCaja()]);
  marcarLeida();
}

function pintarEstado(valor) {
  const datos = presentarConversacion({ estado: valor }).estado;
  $("panel-estado").textContent = datos.texto;
  $("panel-estado").dataset.tono = datos.tono;
}

async function cargarMensajes({ anteriores = false } = {}) {
  const id = estado.actual?.id;
  if (!id) return;
  if (anteriores && estado.cargandoAnteriores) return;
  const p = new URLSearchParams({ limit: String(TAMANO_HISTORIAL) });
  if (anteriores && estado.cursorAntes) p.set("antes", estado.cursorAntes);
  if (anteriores) estado.cargandoAnteriores = true;
  try {
    const datos = await pedir(`${API}/conversaciones/${encodeURIComponent(id)}/mensajes?${p}`);
    if (id !== estado.actual?.id) return;
    const historial = $("historial");
    const altoAntes = historial.scrollHeight;
    estado.mensajes = fusionarMensajes(estado.mensajes, datos.mensajes);
    if (anteriores || !estado.cursorAntes) {
      estado.hayMasAntiguos = datos.hayMasAntiguos;
      estado.cursorAntes = datos.cursorAntes ?? estado.cursorAntes;
    }
    if (datos.conversacion?.estado) pintarEstado(datos.conversacion.estado);
    pintarMensajes();
    if (anteriores) historial.scrollTop = historial.scrollHeight - altoAntes; // conserva la posición
    else historial.scrollTop = historial.scrollHeight;
  } catch (error) {
    $("mensajes").replaceChildren(el("p", "chat-dia", error.estado === 404 ? "Esta conversación ya no está en tu cartera." : error.message));
  } finally {
    if (anteriores) estado.cargandoAnteriores = false;
  }
}

function pintarMensajes() {
  $("cargar-anteriores").hidden = !estado.hayMasAntiguos;
  const nodos = [];
  for (const grupo of agruparPorDia(estado.mensajes, ahora())) {
    nodos.push(el("p", "chat-dia", grupo.etiqueta));
    for (const m of grupo.mensajes) nodos.push(nodoMensaje(m));
  }
  if (!nodos.length) nodos.push(el("p", "chat-dia", "Sin mensajes todavía."));
  $("mensajes").replaceChildren(...nodos);
}

function nodoMensaje(m) {
  const vista = presentarMensaje(m);
  const fila = el("div", `chat-mensaje chat-mensaje-${vista.lado}`);
  if (vista.icono) fila.dataset.origen = vista.icono;
  if (vista.lado === "aspirante") {
    const avatar = el("span", "chat-avatar", presentarConversacion(estado.actual ?? {}).iniciales);
    avatar.setAttribute("aria-hidden", "true");
    fila.append(avatar);
  } else {
    const marca = el("span", "chat-icono-origen");
    marca.dataset.origen = vista.icono;
    marca.title = vista.origen;
    marca.append(icono(vista.icono));
    fila.append(marca);
  }
  const columna = el("div", "chat-burbuja-columna");
  const burbuja = el("div", "chat-burbuja", m.contenido);
  const meta = el("span", "chat-meta");
  meta.append(el("span", "chat-origen", vista.origen), el("time", "", vista.hora));
  if (vista.entrega) {
    const marca = el("span", `chat-entrega${vista.leido ? " leido" : ""}${vista.fallido ? " fallido" : ""}`, vista.entrega.icono);
    marca.title = vista.entrega.texto;
    marca.setAttribute("aria-label", vista.entrega.texto);
    meta.append(marca);
  }
  columna.append(burbuja, meta);
  if (vista.fallido && m.motivoFalla) columna.append(el("span", "chat-falla", m.motivoFalla));
  fila.append(columna);
  return fila;
}

async function marcarLeida() {
  const id = estado.actual?.id;
  if (!id || document.hidden) return;
  try {
    await pedir(`${API}/conversaciones/${encodeURIComponent(id)}/leida`, { method: "POST" });
    actualizarEnLista(id, { noLeidos: 0 });
  } catch { /* el contador se corrige con el siguiente evento */ }
}

// ------------------------------------------------------------------ EQ-142 · caja de texto
async function cargarCaja() {
  const id = estado.actual?.id;
  if (!id) return;
  try {
    estado.caja = await pedir(`${API}/conversaciones/${encodeURIComponent(id)}/caja`);
    if (id !== estado.actual?.id) return;
    if (estado.caja.estadoConversacion) {
      pintarEstado(estado.caja.estadoConversacion);
      estado.actual = { ...estado.actual, estado: estado.caja.estadoConversacion };
    }
  } catch (error) {
    estado.caja = { caja: { habilitada: false, mensaje: error.message } };
  }
  pintarCaja();
}

function pintarCaja() {
  const vista = estadoCaja(estado.actual, estado.caja);
  $("texto").disabled = !vista.editable || estado.enviando;
  $("enviar").disabled = !vista.editable || estado.enviando;
  $("texto").placeholder = vista.editable ? "Escribe un mensaje…" : "No puedes escribir en este momento";
  const aviso = $("caja-aviso");
  if (!aviso.classList.contains("error")) aviso.textContent = vista.aviso ?? "";
  $("banda").hidden = !vista.banda;
  if (vista.banda) {
    $("banda").dataset.tono = vista.banda.tono;
    $("banda-texto").textContent = vista.banda.texto;
  }
  const accion = $("accion-ia");
  accion.hidden = !vista.accion;
  accion.textContent = vista.accion === "devolver" ? "Devolver a la IA" : "Tomar conversación";
  accion.dataset.accion = vista.accion ?? "";
}

async function accionIA() {
  const id = estado.actual?.id;
  const accion = $("accion-ia").dataset.accion;
  if (!id || !accion) return;
  $("accion-ia").disabled = true;
  mostrarErrorCaja(null);
  try {
    const r = await pedir(`${API}/conversaciones/${encodeURIComponent(id)}/${accion === "devolver" ? "devolver-ia" : "tomar"}`, { method: "POST" });
    if (r.conversacion?.estado) actualizarEnLista(id, { estado: r.conversacion.estado });
    await cargarCaja();
  } catch (error) {
    mostrarErrorCaja(error.message);
    await cargarCaja();
  } finally {
    $("accion-ia").disabled = false;
  }
}

function mostrarErrorCaja(texto) {
  const aviso = $("caja-aviso");
  aviso.classList.toggle("error", Boolean(texto));
  if (texto) aviso.textContent = texto;
}

async function enviar(evento) {
  evento.preventDefault();
  const id = estado.actual?.id;
  if (!id || estado.enviando) return;
  const contenido = $("texto").value;
  const problema = validarMensaje(contenido);
  if (problema) { mostrarErrorCaja(problema); return; }
  estado.enviando = true;
  estado.claveEnvio ??= crypto.randomUUID(); // se conserva si hay que reintentar el mismo texto
  pintarCaja();
  mostrarErrorCaja(null);
  try {
    const r = await pedir(`${API}/conversaciones/${encodeURIComponent(id)}/mensajes`, { method: "POST", body: { contenido, claveIdempotencia: estado.claveEnvio } });
    if (r.mensaje?.id) {
      estado.mensajes = fusionarMensajes(estado.mensajes, [r.mensaje]);
      pintarMensajes();
      $("historial").scrollTop = $("historial").scrollHeight;
    }
    $("texto").value = "";
    estado.claveEnvio = null;
    ajustarAltura();
  } catch (error) {
    mostrarErrorCaja(mensajeErrorEnvio(error));
  } finally {
    estado.enviando = false;
    await cargarCaja();
    if (!$("texto").disabled) $("texto").focus();
  }
}

function ajustarAltura() {
  const t = $("texto");
  t.style.height = "auto";
  t.style.height = `${Math.min(t.scrollHeight, 140)}px`;
}

// ------------------------------------------------------------------ tiempo real (EQ-139 vía EQ-140)
let recargaLista = null;
function recargarListaPronto() {
  clearTimeout(recargaLista);
  recargaLista = setTimeout(() => cargarLista({ reiniciar: true }), 400);
}

function conectarTiempoReal() {
  const canal = obtenerCanalChat();
  canal.en("mensaje.nuevo", ({ conversacionId, mensaje }) => {
    if (!actualizarEnLista(conversacionId, { ultimoMensaje: mensaje, fechaUltimaActividad: mensaje?.fecha }, { alInicio: true })) recargarListaPronto();
    if (conversacionId !== estado.actual?.id || !mensaje) return;
    const historial = $("historial");
    const abajo = historial.scrollHeight - historial.scrollTop - historial.clientHeight < 80;
    estado.mensajes = fusionarMensajes(estado.mensajes, [mensaje]);
    pintarMensajes();
    if (abajo || mensaje.direccion === "SALIENTE") historial.scrollTop = historial.scrollHeight;
    if (mensaje.direccion === "ENTRANTE") { marcarLeida(); cargarCaja(); }
  });
  canal.en("no_leidos", ({ conversacionId, noLeidos }) => {
    if (Number.isFinite(noLeidos)) actualizarEnLista(conversacionId, { noLeidos });
  });
  canal.en("estado.entrega", (datos) => {
    if (datos.conversacionId !== estado.actual?.id) return;
    estado.mensajes = aplicarEstadoEntrega(estado.mensajes, datos);
    pintarMensajes();
    if (datos.cajaDesbloqueada) cargarCaja();
  });
  canal.en("conversacion.actualizada", ({ conversacionId }) => {
    recargarListaPronto();
    if (conversacionId === estado.actual?.id) cargarCaja();
  });
  canal.en("resincronizar", () => {
    recargarListaPronto();
    if (estado.actual) { cargarMensajes(); cargarCaja(); }
  });
  canal.iniciar();
}

// ------------------------------------------------------------------ EQ-143 · abrir desde el expediente
async function abrirDesdeUrl() {
  const aspiranteId = new URLSearchParams(window.location.search).get("aspirante");
  if (!aspiranteId) return;
  let encontrada = estado.conversaciones.find((c) => c.aspirante?.id === aspiranteId);
  for (let offset = 0; !encontrada && offset < 2000; offset += 100) {
    const datos = await pedir(`${API}/conversaciones?limit=100&offset=${offset}`).catch(() => null);
    if (!datos) break;
    encontrada = datos.conversaciones.find((c) => c.aspirante?.id === aspiranteId);
    if (offset + 100 >= datos.total) break;
  }
  if (encontrada) abrirConversacion(encontrada);
  else {
    $("lista-estado").textContent = "Ese aspirante todavía no tiene conversación por WhatsApp. Puedes iniciar una prueba desde el simulador.";
    actualizarEnlaceSimulador();
  }
}

// ------------------------------------------------------------------ inicio
async function iniciar() {
  let sesion;
  try { sesion = await pedir("/api/v1/auth/session"); } catch { return; }
  const usuario = sesion.usuario ?? {};
  const disponibilidadSimulador = await pedir("/api/v1/simulador-whatsapp/estado").catch(() => null);
  simuladorWhatsAppDisponible = Boolean(disponibilidadSimulador?.disponible);
  actualizarEnlaceSimulador();
  $("nombre-usuario").textContent = usuario.nombreCompleto ?? sesion.nombre ?? "Usuario SIRA";
  $("avatar-usuario").textContent = inicialesUsuario(usuario.nombreCompleto ?? sesion.nombre);
  $("nav-colaboradores").href = usuario.rol === "administrador" ? "/app/colaboradores/registro.html" : "/app/colaboradores/listado.html";
  $("cerrar-sesion").addEventListener("click", async () => {
    try { await pedir("/api/v1/auth/logout", { method: "POST" }); } finally { window.location.replace("/"); }
  });
  if (usuario.rol !== "colaborador") {
    $("chat-aviso").textContent = "El chat es para los colaboradores con cartera de aspirantes.";
    $("chat-aviso").hidden = false;
    return;
  }
  window.addEventListener("sira:abrir-chat", (e) => { e.preventDefault(); $("buscar").focus(); });
  configurarLista();
  $("cargar-anteriores").addEventListener("click", () => cargarMensajes({ anteriores: true }));
  $("historial").addEventListener("scroll", (e) => {
    if (e.currentTarget.scrollTop < 40 && estado.hayMasAntiguos) cargarMensajes({ anteriores: true });
  });
  $("redactor").addEventListener("submit", enviar);
  $("texto").addEventListener("input", () => { ajustarAltura(); estado.claveEnvio = null; mostrarErrorCaja(null); pintarCaja(); });
  $("texto").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("redactor").requestSubmit(); } });
  $("accion-ia").addEventListener("click", accionIA);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) marcarLeida(); });
  conectarTiempoReal();
  await cargarLista({ reiniciar: true });
  await abrirDesdeUrl();
}

iniciar();
