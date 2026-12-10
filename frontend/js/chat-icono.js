/**
 * HU4-14 (EQ-140) · Ícono global del chat en la barra superior, con contador de no leídos y reconexión.
 *
 * Se incluye en todas las pantallas con `<script type="module" src="/app/js/chat-icono.js">`: se coloca solo
 * junto al usuario (Figma «Nav Tab Bar · Chat trigger»), carga su hoja de estilos y abre la conexión de
 * tiempo real compartida (chat-canal.js). Solo los colaboradores tienen chat (EQ-133): para el
 * administrador no aparece.
 *
 * Al hacer clic publica `sira:abrir-chat` (lo atiende la pantalla del chat, EQ-141). Si la pantalla no lo atiende,
 * lleva a `/app/chat.html`.
 */
import { obtenerCanalChat } from "./chat-canal.js";

export const RUTA_CHAT = "/app/chat.html"; // EQ-141

/** «0» no se muestra; más de 99 se resume como «99+». */
export function textoContador(total) {
  if (!Number.isFinite(total) || total <= 0) return "";
  return total > 99 ? "99+" : String(Math.floor(total));
}

const TEXTO_ESTADO = Object.freeze({
  conectando: "Conectando…",
  reconectando: "Reconectando…",
  pausado: "En pausa: el chat está abierto en otra pestaña",
  detenido: "Sin conexión al chat",
});

/** Lo que leen el lector de pantalla y el tooltip. */
export function etiquetaIcono({ total, estado, sinRed = false }) {
  const n = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const partes = [n === 0 ? "Chat: sin mensajes nuevos" : `Chat: ${n} ${n === 1 ? "mensaje sin leer" : "mensajes sin leer"}`];
  if (sinRed) partes.push("Sin conexión a internet, reconectando…");
  else if (TEXTO_ESTADO[estado]) partes.push(TEXTO_ESTADO[estado]);
  return partes.join(" · ");
}

/** Clase del indicador de conexión: ninguno si todo va bien. */
export function indicadorConexion(estado) {
  if (estado === "reconectando" || estado === "conectando") return "reconectando";
  if (estado === "pausado" || estado === "detenido") return "inactivo";
  return "";
}

// Ícono «message-filled» de Tabler (MIT), el mismo del Figma.
const TRAZO_ICONO = "M18 3a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4h-4.72l-4.77 2.86A1 1 0 0 1 7 21.14V19H6a4 4 0 0 1-4-3.8V7a4 4 0 0 1 4-4zm-4 9H8a1 1 0 0 0 0 2h6a1 1 0 0 0 0-2m2-4H8a1 1 0 1 0 0 2h8a1 1 0 0 0 0-2";

function crearIcono(documento) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = documento.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const trazo = documento.createElementNS(ns, "path");
  trazo.setAttribute("d", TRAZO_ICONO);
  svg.append(trazo);
  return svg;
}

function cargarEstilos(documento) {
  if (documento.querySelector('link[data-chat-icono]')) return;
  const enlace = documento.createElement("link");
  enlace.rel = "stylesheet";
  enlace.href = "/app/css/chat-icono.css";
  enlace.dataset.chatIcono = "";
  documento.head.append(enlace);
}

/**
 * Crea el botón y lo conecta al canal. Devuelve null si la pantalla no tiene barra de usuario.
 * @param {{ documento?: Document, canal?: ReturnType<typeof obtenerCanalChat>, navegar?: (url: string) => void }} [opciones]
 */
export function montarIconoChat({ documento = document, canal = obtenerCanalChat(), navegar = (url) => window.location.assign(url) } = {}) {
  const barra = documento.getElementById("usuario");
  if (!barra || documento.getElementById("chat-global")) return null;
  cargarEstilos(documento);

  const boton = documento.createElement("button");
  boton.type = "button";
  boton.id = "chat-global";
  boton.className = "chat-global";
  boton.append(crearIcono(documento));
  const contador = documento.createElement("span");
  contador.className = "chat-global-contador";
  contador.hidden = true;
  contador.setAttribute("aria-hidden", "true");
  const conexion = documento.createElement("span");
  conexion.className = "chat-global-conexion";
  conexion.setAttribute("aria-hidden", "true");
  const anuncio = documento.createElement("span");
  anuncio.className = "sr-only";
  anuncio.setAttribute("aria-live", "polite");
  boton.append(contador, conexion);
  barra.prepend(boton, anuncio);

  let sinRed = false;
  let ultimoTotal = null;
  function pintar() {
    const total = canal.totalNoLeidos;
    const texto = textoContador(total);
    contador.textContent = texto;
    contador.hidden = !texto;
    conexion.dataset.estado = indicadorConexion(canal.estado);
    const etiqueta = etiquetaIcono({ total, estado: canal.estado, sinRed });
    boton.setAttribute("aria-label", etiqueta);
    boton.title = etiqueta;
    // Solo se anuncia cuando llegan mensajes nuevos, no en cada reconexión.
    if (ultimoTotal !== null && total > ultimoTotal) anuncio.textContent = etiquetaIcono({ total, estado: "conectado" });
    ultimoTotal = total;
  }

  canal.en("total", pintar);
  canal.en("estado", (datos) => { sinRed = Boolean(datos.sinRed); pintar(); });
  canal.en("detenido", ({ motivo }) => {
    if (motivo === "sesion_expirada") window.location.replace("/?expired=1");
    if (motivo === "sin_chat") { boton.hidden = true; }
  });

  boton.addEventListener("click", () => {
    if (canal.estado === "reconectando" || canal.estado === "pausado") canal.reconectarAhora();
    const evento = new CustomEvent("sira:abrir-chat", { cancelable: true });
    if (window.dispatchEvent(evento)) navegar(RUTA_CHAT); // nadie lo atendió en esta pantalla
  });

  pintar();
  return boton;
}

/** Arranque automático en el navegador: solo para colaboradores. */
async function iniciar() {
  try {
    const respuesta = await fetch("/api/v1/auth/session", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
    if (!respuesta.ok) return;
    const { usuario } = await respuesta.json();
    if (usuario?.rol !== "colaborador") return;
    const canal = obtenerCanalChat();
    if (montarIconoChat({ canal })) canal.iniciar();
  } catch (error) {
    console.error("[chat] no se pudo iniciar el ícono global:", error);
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar, { once: true });
  else iniciar();
}
