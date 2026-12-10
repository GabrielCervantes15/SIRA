/**
 * HU4-14 (EQ-140) · Conexión de tiempo real del chat en el navegador (SSE de EQ-139), con reconexión.
 *
 * Una sola conexión por pestaña: el ícono global (EQ-140) la abre y la lista y el panel del chat
 * (EQ-141/142) se suscriben a la misma con `obtenerCanalChat()`, en vez de abrir otra.
 *
 * Estados (`estado`):
 *   conectando    primera conexión en curso
 *   conectado     recibiendo eventos en vivo
 *   reconectando  se cayó (red, servidor reiniciado, sin internet): se reintenta con espera creciente
 *   pausado       el servidor la cerró porque hay más pestañas abiertas (demasiadas_conexiones);
 *                 se reanuda cuando esta pestaña vuelve a estar visible, para no expulsar a las demás
 *   detenido      la sesión ya no es válida o el usuario no tiene chat (administrador): no se reintenta
 *
 * Reconexión:
 * - Si el navegador puede reintentar solo (EventSource en CONNECTING), se le deja: así manda Last-Event-ID
 *   y el servidor reenvía lo perdido.
 * - Si la conexión quedó cerrada (error HTTP, `cerrado` del servidor), se revisa la sesión y se abre otra con
 *   espera exponencial (1 s, 2 s, 4 s… hasta 30 s, con variación para no llegar todos a la vez). Como una conexión
 *   nueva no trae Last-Event-ID, al conectar se avisa `resincronizar` para que la lista recargue por REST.
 * - `online` y volver a la pestaña reconectan de inmediato.
 *
 * El módulo no toca el DOM: recibe sus dependencias, así se prueba en Node.
 */
export const RUTA_EVENTOS = "/api/v1/chat/eventos";
export const ESPERA_INICIAL_MS = 1_000;
export const ESPERA_MAXIMA_MS = 30_000;
const EVENTOS_DEL_SERVIDOR = ["conectado", "mensaje.nuevo", "estado.entrega", "no_leidos", "conversacion.actualizada", "resincronizar", "cerrado"];

/** Espera antes del intento `n` (0, 1, 2…): exponencial con tope y ±20 % de variación. */
export function esperaReintento(intento, aleatorio = Math.random) {
  const base = Math.min(ESPERA_INICIAL_MS * 2 ** Math.max(0, intento), ESPERA_MAXIMA_MS);
  return Math.round(base * (0.8 + 0.4 * aleatorio()));
}

/**
 * @param {{
 *   EventSourceCtor: typeof EventSource,
 *   verificarSesion: () => Promise<"valida"|"expirada"|"sin_chat"|"sin_red">,
 *   consultarTotal?: () => Promise<number|null>,
 *   temporizador?: { setTimeout: Function, clearTimeout: Function },
 *   aleatorio?: () => number,
 *   url?: string,
 * }} dependencias
 */
export function crearCanalChat({
  EventSourceCtor, verificarSesion, consultarTotal = async () => null,
  temporizador = globalThis, aleatorio = Math.random, url = RUTA_EVENTOS,
}) {
  const oyentes = new Map(); // tipo → Set<fn>; tipos: estado, total, y los del servidor
  let fuente = null;
  let estado = "inactivo";
  let totalNoLeidos = null;
  let intentos = 0;
  let pendiente = null;   // temporizador del próximo reintento
  let proximoIntentoEn = null;
  let abiertaPorNosotros = false; // conexión nueva (sin Last-Event-ID): al conectar hay que resincronizar
  let yaConecto = false;

  function emitir(tipo, datos) {
    for (const fn of oyentes.get(tipo) ?? []) {
      try { fn(datos); } catch (error) { console.error(`[chat] oyente de ${tipo} falló:`, error); }
    }
  }

  function cambiarEstado(nuevo, detalle = {}) {
    estado = nuevo;
    emitir("estado", { estado, totalNoLeidos, intentos, proximoIntentoEn, ...detalle });
  }

  function cambiarTotal(valor) {
    if (!Number.isFinite(valor) || valor < 0 || valor === totalNoLeidos) return;
    totalNoLeidos = valor;
    emitir("total", totalNoLeidos);
  }

  function cerrarFuente() {
    if (!fuente) return;
    fuente.onopen = null;
    fuente.onerror = null;
    try { fuente.close(); } catch { /* ya cerrada */ }
    fuente = null;
  }

  function cancelarReintento() {
    if (pendiente !== null) temporizador.clearTimeout(pendiente);
    pendiente = null;
    proximoIntentoEn = null;
  }

  function leer(evento) {
    try { return JSON.parse(evento.data); } catch { return {}; }
  }

  function abrir() {
    cancelarReintento();
    cerrarFuente();
    abiertaPorNosotros = yaConecto;
    if (estado !== "reconectando") cambiarEstado("conectando");
    const nueva = new EventSourceCtor(url, { withCredentials: true });
    fuente = nueva;
    nueva.onerror = () => {
      if (fuente !== nueva) return;
      // CONNECTING (0): el navegador reintenta solo y mandará Last-Event-ID. CLOSED (2): hay que hacerlo nosotros.
      if (nueva.readyState === 2) programarReintento();
      else if (estado !== "reconectando") cambiarEstado("reconectando");
    };
    for (const tipo of EVENTOS_DEL_SERVIDOR) {
      nueva.addEventListener(tipo, (evento) => { if (fuente === nueva) recibir(tipo, leer(evento)); });
    }
  }

  function recibir(tipo, datos) {
    if (tipo === "conectado") {
      intentos = 0;
      cambiarTotal(Number(datos.totalNoLeidos));
      const resincronizar = abiertaPorNosotros;
      yaConecto = true;
      abiertaPorNosotros = false;
      cambiarEstado("conectado");
      if (resincronizar) emitir("resincronizar", { motivo: "reconexion" });
    } else if (tipo === "no_leidos") {
      cambiarTotal(Number(datos.totalNoLeidos));
    } else if (tipo === "resincronizar") {
      // El servidor no pudo reenviar lo perdido: el total se pide por REST.
      consultarTotal().then((total) => { if (total !== null) cambiarTotal(Number(total)); }).catch(() => {});
    } else if (tipo === "cerrado") {
      cerrarFuente();
      if (datos.motivo === "sesion_expirada") return detener("sesion_expirada");
      if (datos.motivo === "demasiadas_conexiones") return cambiarEstado("pausado", { motivo: datos.motivo });
      programarReintento(); // servidor_detenido, cliente_lento
    }
    emitir(tipo, datos);
  }

  async function programarReintento() {
    cerrarFuente();
    if (estado === "detenido") return;
    cambiarEstado("reconectando");
    let sesion = "valida";
    try { sesion = await verificarSesion(); } catch { sesion = "sin_red"; }
    if (estado === "detenido" || estado === "pausado" || fuente) return;
    if (sesion === "expirada") return detener("sesion_expirada");
    if (sesion === "sin_chat") return detener("sin_chat");
    const espera = esperaReintento(intentos, aleatorio);
    intentos += 1;
    cancelarReintento();
    proximoIntentoEn = Date.now() + espera;
    pendiente = temporizador.setTimeout(() => { pendiente = null; abrir(); }, espera);
    cambiarEstado("reconectando");
  }

  function detener(motivo) {
    cancelarReintento();
    cerrarFuente();
    cambiarEstado("detenido", { motivo });
    emitir("detenido", { motivo });
  }

  return {
    get estado() { return estado; },
    get totalNoLeidos() { return totalNoLeidos; },
    get intentos() { return intentos; },

    iniciar() {
      if (estado === "inactivo" || estado === "pausado") abrir();
    },

    /** Reconectar ya (botón, `online`, la pestaña vuelve a verse). No hace nada si está sana o detenida. */
    reconectarAhora() {
      if (estado === "reconectando" || estado === "pausado") {
        intentos = 0;
        abrir();
      }
    },

    /** Al volver a la pestaña: reanuda si estaba en pausa o reintenta si estaba caída. */
    alVolverVisible() {
      if (estado === "pausado" || (estado === "reconectando" && pendiente !== null)) this.reconectarAhora();
    },

    alPerderRed() {
      if (estado === "conectado" || estado === "conectando") cambiarEstado("reconectando", { sinRed: true });
    },

    detener() { detener("manual"); },

    /** @returns {() => void} para cancelar la suscripción */
    en(tipo, fn) {
      if (!oyentes.has(tipo)) oyentes.set(tipo, new Set());
      oyentes.get(tipo).add(fn);
      return () => oyentes.get(tipo)?.delete(fn);
    },
  };
}

// ------------------------------------------------------------------ instancia de la página
let instancia = null;

async function verificarSesionNavegador() {
  try {
    const sesion = await fetch("/api/v1/auth/session", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
    if (sesion.status === 401) return "expirada";
    if (!sesion.ok) return "sin_red";
    const { usuario } = await sesion.json();
    return usuario?.rol === "colaborador" ? "valida" : "sin_chat";
  } catch {
    return "sin_red";
  }
}

async function consultarTotalNavegador() {
  const respuesta = await fetch("/api/v1/chat/conversaciones?limit=1", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
  if (!respuesta.ok) return null;
  return (await respuesta.json()).totalNoLeidos ?? null;
}

/** La conexión compartida de esta pestaña (la crea la primera vez). */
export function obtenerCanalChat() {
  if (!instancia) {
    instancia = crearCanalChat({
      EventSourceCtor: globalThis.EventSource,
      verificarSesion: verificarSesionNavegador,
      consultarTotal: consultarTotalNavegador,
    });
    globalThis.addEventListener?.("online", () => instancia.reconectarAhora());
    globalThis.addEventListener?.("offline", () => instancia.alPerderRed());
    globalThis.document?.addEventListener("visibilitychange", () => {
      if (globalThis.document.visibilityState === "visible") instancia.alVolverVisible();
    });
  }
  return instancia;
}
