/**
 * HU4-4 (EQ-130) · Pantalla del simulador de WhatsApp.
 * - Izquierda: aspirantes que el usuario puede simular (admin: todos; colaborador: su cartera).
 * - Centro: el WhatsApp del aspirante. Lo que se envía entra a SIRA como un webhook real de Meta.
 * - Derecha: hora del sistema (BASE-17), estado de la conversación en SIRA, estados de entrega,
 *   escenarios rápidos y reentrega del último mensaje.
 * Todo el texto se pinta con textContent: lo que escriba el "aspirante" nunca se interpreta como HTML.
 */
import { inicialesUsuario } from "./usuario.js";
import {
  ATAJOS, ESTADOS_CONVERSACION, agruparPorDia, describirReloj, estadoDisponible, firmaChat, horaEstimada,
  iniciales, instanteDesdeLocal, localDesdeInstante, pendientesDeLeer, presentarBurbuja, presentarEntrega, validarTexto,
} from "./simulador-logica.js";

const API = "/api/v1/simulador-whatsapp";
const INTERVALO_CHAT_MS = 2000;
const INTERVALO_RELOJ_MS = 10000;
const $ = (id) => document.getElementById(id);
const aspiranteIdDesdeUrl = new URLSearchParams(window.location.search).get("aspirante");

const estado = {
  aspiranteId: null,
  aspirante: null,
  chat: null,
  firma: "",
  seleccionado: null, // whatsappMessageId del saliente elegido
  reloj: null,
  relojConsultadoEn: 0,
  relojControlable: false,
  enviando: false,
};

async function pedir(ruta, { method = "GET", body } = {}) {
  const respuesta = await fetch(ruta, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers: body ? { Accept: "application/json", "Content-Type": "application/json" } : { Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const cuerpo = await respuesta.json().catch(() => ({}));
  if (respuesta.status === 401) {
    window.location.replace("/?expired=1");
    throw new Error("Sesión expirada.");
  }
  if (!respuesta.ok) {
    const error = new Error(cuerpo.mensaje ?? "No se pudo completar la operación.");
    error.estado = respuesta.status;
    error.codigo = cuerpo.codigo;
    throw error;
  }
  return cuerpo;
}

function mostrarError(id, error) {
  const nodo = $(id);
  nodo.textContent = error ? (error.message ?? String(error)) : "";
  nodo.hidden = !error;
}

function elemento(etiqueta, clase, texto) {
  const nodo = document.createElement(etiqueta);
  if (clase) nodo.className = clase;
  if (texto !== undefined) nodo.textContent = texto;
  return nodo;
}

// ---------------------------------------------------------------- aspirantes
let temporizadorBusqueda = null;
async function cargarAspirantes({ abrirInicial = false } = {}) {
  const lista = $("lista-aspirantes");
  try {
    const params = new URLSearchParams({ busqueda: $("buscar-aspirante").value.trim(), limite: "50" });
    if (abrirInicial && aspiranteIdDesdeUrl) params.set("aspiranteId", aspiranteIdDesdeUrl);
    const { aspirantes, total } = await pedir(`${API}/aspirantes?${params}`);
    lista.replaceChildren(...aspirantes.map(itemAspirante));
    $("conteo-aspirantes").textContent = total === 0
      ? "No hay aspirantes que coincidan."
      : `${total} aspirante${total === 1 ? "" : "s"}${total > aspirantes.length ? ` · se muestran ${aspirantes.length}` : ""}`;
    if (abrirInicial && aspiranteIdDesdeUrl) {
      const inicial = aspirantes.find((a) => a.id === aspiranteIdDesdeUrl);
      if (inicial) await seleccionarAspirante(inicial);
      else mostrarError("error-envio", "No se pudo abrir este aspirante. Verifica que tengas permiso y que el simulador esté disponible.");
    }
  } catch (error) {
    lista.replaceChildren();
    $("conteo-aspirantes").textContent = error.message;
    if (abrirInicial && aspiranteIdDesdeUrl) mostrarError("error-envio", error);
  }
}

function itemAspirante(a) {
  const li = document.createElement("li");
  const boton = elemento("button", "sim-aspirante");
  boton.type = "button";
  boton.dataset.id = a.id;
  if (a.id === estado.aspiranteId) boton.setAttribute("aria-current", "true");
  const avatar = elemento("span", "sim-aspirante-avatar", iniciales(a.nombre));
  avatar.setAttribute("aria-hidden", "true");
  const datos = elemento("span", "sim-aspirante-datos");
  datos.append(elemento("strong", "", a.nombre), elemento("span", "", `${a.carrera ?? "Sin carrera"} · ${a.telefono ?? "sin teléfono"}`));
  const estadoSolicitud = elemento("span", `sim-etiqueta sim-etiqueta-${String(a.estadoSolicitud ?? "").toLowerCase()}`,
    String(a.estadoSolicitud ?? "").replaceAll("_", " ").toLowerCase() || "sin estado");
  boton.append(avatar, datos, estadoSolicitud);
  boton.addEventListener("click", () => seleccionarAspirante(a));
  li.append(boton);
  return li;
}

async function seleccionarAspirante(aspirante) {
  estado.aspiranteId = aspirante.id;
  estado.aspirante = aspirante;
  estado.chat = null;
  estado.firma = "";
  estado.seleccionado = null;
  document.querySelectorAll(".sim-aspirante").forEach((b) => {
    if (b.dataset.id === aspirante.id) b.setAttribute("aria-current", "true");
    else b.removeAttribute("aria-current");
  });
  $("sim-identidad").textContent = `Escribes como ${aspirante.nombre} · ${aspirante.telefono ?? "sin teléfono"}`;
  $("texto-mensaje").disabled = false;
  $("enviar-mensaje").disabled = false;
  $("abrir-crm").href = `/app?aspirante=${encodeURIComponent(aspirante.id)}`;
  $("abrir-crm").hidden = false;
  mostrarError("error-envio", null);
  $("resultado-reentrega").textContent = "";
  $("telefono-chat").replaceChildren(elemento("p", "telefono-vacio", "Cargando conversación…"));
  await cargarChat();
  $("texto-mensaje").focus();
}

// ---------------------------------------------------------------- chat
async function cargarChat({ forzar = false } = {}) {
  if (!estado.aspiranteId) return;
  const id = estado.aspiranteId;
  try {
    const chat = await pedir(`${API}/aspirantes/${encodeURIComponent(id)}/chat`);
    if (id !== estado.aspiranteId) return; // cambió de aspirante mientras cargaba
    const firma = firmaChat(chat);
    estado.chat = chat;
    if (forzar || firma !== estado.firma) {
      estado.firma = firma;
      pintarChat();
    }
    pintarConversacion();
    pintarEntrega();
  } catch (error) {
    if (error.estado === 404) {
      estado.aspiranteId = null;
      $("telefono-chat").replaceChildren(elemento("p", "telefono-vacio", "Este aspirante ya no está en tu cartera."));
    }
  }
}

function pintarChat() {
  const contenedor = $("telefono-chat");
  const abajo = contenedor.scrollHeight - contenedor.scrollTop - contenedor.clientHeight < 60;
  const mensajes = estado.chat?.mensajes ?? [];
  if (!mensajes.length) {
    contenedor.replaceChildren(elemento("p", "telefono-vacio", "Todavía no hay mensajes. Escribe el primero como aspirante."));
    return;
  }
  const ahora = horaEstimada(estado.reloj, estado.relojConsultadoEn)?.ahora ?? new Date().toISOString();
  const nodos = [];
  for (const grupo of agruparPorDia(mensajes, ahora)) {
    nodos.push(elemento("p", "telefono-dia", grupo.etiqueta));
    for (const mensaje of grupo.mensajes) nodos.push(burbuja(mensaje));
  }
  contenedor.replaceChildren(...nodos);
  if (abajo || !contenedor.dataset.pintado) contenedor.scrollTop = contenedor.scrollHeight;
  contenedor.dataset.pintado = "1";
}

function burbuja(mensaje) {
  const vista = presentarBurbuja(mensaje);
  const nodo = elemento(mensaje.estadoSimulable ? "button" : "div", `burbuja burbuja-${vista.lado}`);
  if (mensaje.estadoSimulable) {
    nodo.type = "button";
    nodo.setAttribute("aria-pressed", String(mensaje.whatsappMessageId === estado.seleccionado));
    nodo.title = "Elegir para cambiar su estado de entrega";
    nodo.addEventListener("click", () => {
      estado.seleccionado = mensaje.whatsappMessageId;
      document.querySelectorAll(".burbuja[aria-pressed]").forEach((b) => b.setAttribute("aria-pressed", "false"));
      nodo.setAttribute("aria-pressed", "true");
      pintarEntrega();
    });
  }
  if (vista.autor) nodo.append(elemento("span", `burbuja-autor burbuja-autor-${mensaje.remitenteTipo.toLowerCase()}`, vista.autor));
  nodo.append(elemento("span", "burbuja-texto", mensaje.contenido));
  const pie = elemento("span", "burbuja-pie", vista.hora);
  if (vista.entrega) {
    const marca = elemento("span", `burbuja-entrega${vista.entrega.leido ? " leido" : ""}${vista.entrega.fallido ? " fallido" : ""}`, vista.entrega.icono);
    marca.title = vista.entrega.texto;
    marca.setAttribute("aria-label", `Estado de entrega: ${vista.entrega.texto}`);
    pie.append(marca);
  }
  nodo.append(pie);
  if (mensaje.motivoFalla) nodo.append(elemento("span", "burbuja-falla", mensaje.motivoFalla));
  return nodo;
}

function pintarConversacion() {
  const conversacion = estado.chat?.conversacion;
  const chip = $("estado-conversacion");
  const datos = conversacion ? ESTADOS_CONVERSACION[conversacion.estado] : null;
  chip.textContent = datos?.texto ?? "Sin conversación abierta";
  chip.dataset.tono = datos?.tono ?? "";
  const a = estado.chat?.aspirante;
  $("detalle-conversacion").textContent = a
    ? `${a.nombre} · ${a.campus ?? "Sin campus"} · ${a.responsable ? `cartera de ${a.responsable}` : "sin colaborador asignado"}`
    : "";
  $("telefono-subtitulo").textContent = conversacion?.estado === "EN_ATENCION_HUMANA" ? "Te atiende un asesor" : "Cuenta de empresa";
  const ultimo = [...(estado.chat?.mensajes ?? [])].reverse().find((m) => m.reentregable);
  $("reentregar").disabled = !ultimo;
  $("marcar-leidos").disabled = pendientesDeLeer(estado.chat?.mensajes ?? []).length === 0;
}

function pintarEntrega() {
  const mensaje = (estado.chat?.mensajes ?? []).find((m) => m.whatsappMessageId === estado.seleccionado);
  $("entrega-seleccion").hidden = !mensaje;
  $("entrega-ayuda").hidden = Boolean(mensaje);
  if (!mensaje) return;
  $("entrega-texto").textContent = mensaje.contenido.length > 140 ? `${mensaje.contenido.slice(0, 140)}…` : mensaje.contenido;
  $("entrega-actual").textContent = presentarEntrega(mensaje.estadoEntrega).texto;
  document.querySelectorAll("[data-estado]").forEach((b) => { b.disabled = !estadoDisponible(mensaje.estadoEntrega, b.dataset.estado); });
}

async function enviar(evento) {
  evento.preventDefault();
  if (estado.enviando || !estado.aspiranteId) return;
  const texto = $("texto-mensaje").value;
  const problema = validarTexto(texto);
  if (problema) { mostrarError("error-envio", problema); return; }
  estado.enviando = true;
  $("enviar-mensaje").disabled = true;
  try {
    await pedir(`${API}/aspirantes/${encodeURIComponent(estado.aspiranteId)}/mensajes`, { method: "POST", body: { texto } });
    $("texto-mensaje").value = "";
    ajustarAltura();
    mostrarError("error-envio", null);
    $("telefono-chat").dataset.pintado = "";
    await cargarChat({ forzar: true });
  } catch (error) {
    mostrarError("error-envio", error);
  } finally {
    estado.enviando = false;
    $("enviar-mensaje").disabled = false;
  }
}

async function cambiarEstado(nuevo) {
  if (!estado.seleccionado) return;
  mostrarError("error-entrega", null);
  try {
    const cuerpo = { estado: nuevo };
    if (nuevo === "FALLIDO") cuerpo.motivo = "El número no pudo recibir el mensaje (simulado).";
    await pedir(`${API}/mensajes/${encodeURIComponent(estado.seleccionado)}/estado`, { method: "POST", body: cuerpo });
    await cargarChat({ forzar: true });
  } catch (error) {
    mostrarError("error-entrega", error);
  }
}

async function marcarTodoLeido() {
  mostrarError("error-entrega", null);
  try {
    for (const m of pendientesDeLeer(estado.chat?.mensajes ?? [])) {
      await pedir(`${API}/mensajes/${encodeURIComponent(m.whatsappMessageId)}/estado`, { method: "POST", body: { estado: "LEIDO" } });
    }
    await cargarChat({ forzar: true });
  } catch (error) {
    mostrarError("error-entrega", error);
  }
}

async function reentregar() {
  const ultimo = [...(estado.chat?.mensajes ?? [])].reverse().find((m) => m.reentregable);
  if (!ultimo) return;
  const antes = estado.chat.mensajes.length;
  try {
    await pedir(`${API}/aspirantes/${encodeURIComponent(estado.aspiranteId)}/mensajes`, { method: "POST", body: { reentregar: ultimo.whatsappMessageId } });
    await cargarChat({ forzar: true });
    const despues = estado.chat?.mensajes.length ?? antes;
    $("resultado-reentrega").textContent = despues === antes
      ? "Reentregado: SIRA lo reconoció y no lo duplicó."
      : `Atención: aparecieron ${despues - antes} mensaje(s) nuevos tras la reentrega.`;
  } catch (error) {
    $("resultado-reentrega").textContent = error.message;
  }
}

function ajustarAltura() {
  const area = $("texto-mensaje");
  area.style.height = "auto";
  area.style.height = `${Math.min(area.scrollHeight, 120)}px`;
}

// ---------------------------------------------------------------- reloj
async function cargarReloj() {
  try {
    estado.reloj = await pedir("/api/v1/reloj");
    estado.relojConsultadoEn = Date.now();
    pintarReloj();
  } catch {
    $("reloj-fecha").textContent = "No se pudo consultar la hora del servidor.";
  }
}

function pintarReloj() {
  if (!estado.reloj) return;
  const vista = describirReloj(horaEstimada(estado.reloj, estado.relojConsultadoEn));
  $("reloj-hora").textContent = vista.hora;
  $("reloj-segundos").textContent = `:${vista.segundos}`;
  $("reloj-fecha").textContent = vista.fecha;
  $("reloj-modo").textContent = vista.modo;
  $("reloj-modo").dataset.tono = vista.simulado ? "simulado" : "";
  $("telefono-hora").textContent = vista.hora;
  $("reloj-pausa").textContent = vista.pausado ? "Reanudar" : "Pausar";
}

async function accionReloj(ruta, opciones) {
  mostrarError("error-reloj", null);
  try {
    estado.reloj = await pedir(ruta, opciones);
    estado.relojConsultadoEn = Date.now();
    pintarReloj();
    // La tarea de inactividad (HU5-5) corre al mover el reloj: el chat y el CRM pueden cambiar.
    await cargarChat({ forzar: true });
  } catch (error) {
    mostrarError("error-reloj", error);
  }
}

function configurarReloj() {
  document.querySelectorAll("[data-avanzar]").forEach((boton) => {
    boton.addEventListener("click", () => accionReloj("/api/v1/reloj/avanzar", { method: "POST", body: JSON.parse(boton.dataset.avanzar) }));
  });
  $("form-fijar").addEventListener("submit", (e) => {
    e.preventDefault();
    const instante = instanteDesdeLocal($("fijar-instante").value);
    if (!instante) { mostrarError("error-reloj", "Elige una fecha y hora válidas."); return; }
    accionReloj("/api/v1/reloj", { method: "PUT", body: { instante } });
  });
  $("reloj-pausa").addEventListener("click", () => accionReloj(`/api/v1/reloj/${estado.reloj?.avanza === false ? "reanudar" : "pausar"}`, { method: "POST", body: {} }));
  $("reloj-real").addEventListener("click", () => accionReloj("/api/v1/reloj", { method: "DELETE" }));
  if (!estado.relojControlable) {
    document.querySelectorAll(".sim-reloj button, .sim-reloj input").forEach((n) => { n.disabled = true; });
    $("reloj-no-controlable").hidden = false;
  }
  if (estado.reloj?.ahora) $("fijar-instante").value = localDesdeInstante(estado.reloj.ahora);
}

// ---------------------------------------------------------------- inicio
function configurarAtajos() {
  $("lista-atajos").replaceChildren(...ATAJOS.map((atajo) => {
    const boton = elemento("button", "sim-atajo", atajo.etiqueta);
    boton.type = "button";
    boton.title = atajo.ayuda;
    boton.addEventListener("click", () => {
      if (!estado.aspiranteId) { mostrarError("error-envio", "Primero elige un aspirante."); return; }
      $("texto-mensaje").value = atajo.texto;
      ajustarAltura();
      $("texto-mensaje").focus();
    });
    return boton;
  }));
}

async function iniciarSesion() {
  const { usuario } = await pedir("/api/v1/auth/session");
  $("nombre-usuario").textContent = usuario?.nombreCompleto ?? "Usuario SIRA";
  $("avatar-usuario").textContent = inicialesUsuario(usuario?.nombreCompleto);
  $("nav-colaboradores").href = usuario?.rol === "administrador" ? "/app/colaboradores/registro.html" : "/app/colaboradores/listado.html";
  $("cerrar-sesion").addEventListener("click", async () => {
    $("cerrar-sesion").disabled = true;
    try {
      await pedir("/api/v1/auth/logout", { method: "POST" });
      window.location.replace("/");
    } catch {
      $("cerrar-sesion").disabled = false;
    }
  });
}

async function iniciar() {
  try {
    await iniciarSesion();
  } catch {
    $("nombre-usuario").textContent = "Sin conexión al servicio de sesión";
    return;
  }
  const disponibilidad = await pedir(`${API}/estado`).catch((error) => ({ disponible: false, motivo: error.message }));
  estado.relojControlable = Boolean(disponibilidad.relojControlable);
  if (!disponibilidad.disponible) {
    $("sim-aviso").textContent = disponibilidad.motivo ?? "El simulador no está disponible en este servidor.";
    $("sim-aviso").hidden = false;
    $("sim-layout").hidden = true;
    return;
  }
  await cargarReloj();
  configurarReloj();
  configurarAtajos();
  $("buscar-aspirante").addEventListener("input", () => {
    clearTimeout(temporizadorBusqueda);
    temporizadorBusqueda = setTimeout(cargarAspirantes, 250);
  });
  $("redactor").addEventListener("submit", enviar);
  $("texto-mensaje").addEventListener("input", ajustarAltura);
  $("texto-mensaje").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("redactor").requestSubmit(); }
  });
  document.querySelectorAll("[data-estado]").forEach((b) => b.addEventListener("click", () => cambiarEstado(b.dataset.estado)));
  $("marcar-leidos").addEventListener("click", marcarTodoLeido);
  $("reentregar").addEventListener("click", reentregar);
  await cargarAspirantes({ abrirInicial: true });

  setInterval(pintarReloj, 1000);
  setInterval(cargarReloj, INTERVALO_RELOJ_MS);
  setInterval(() => { if (!document.hidden) cargarChat(); }, INTERVALO_CHAT_MS);
}

iniciar();
