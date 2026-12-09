/**
 * HU5-9 (EQ-169) · Panel de alertas en la pantalla principal (columna izquierda de Aspirantes).
 *
 * - Lista las alertas pendientes del colaborador (GET /api/v1/alertas, EQ-167), en el orden del
 *   servidor: solicitud humana, contingencia e inactividad; las más antiguas primero.
 * - Contador de pendientes en el encabezado.
 * - Tiempo real: mientras no exista el canal SSE de HU 4 (EQ-139), consulta cada 20 s con la
 *   pestaña visible, al volver a la pestaña y cuando otra parte de la app avisa con el evento
 *   `sira:alertas-cambiaron`. `refrescar()` es el punto donde se conectará el SSE.
 * - Clic en una alerta: abre el expediente del aspirante en la pestaña Chat. Abrir no atiende la
 *   alerta (RN-HU5-13).
 * - El menú de cada alerta (descartar, chat, expediente) es EQ-170.
 * - Solo para colaboradores: el administrador no tiene cartera (EQ-167 responde 403).
 */
import {
  idsNuevos, INTERVALO_SONDEO_MS, INTERVALO_TIEMPO_MS, TEXTO_AYUDA_ALERTAS, TEXTO_ERROR_ALERTAS, TEXTO_SIN_ALERTAS,
  textoAlerta, textoContador, textoMasPendientes, tiempoRelativo,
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
 * @param {{ api: { alertas: { listar: Function } }, contenedor: HTMLElement, esColaborador: boolean,
 *   abrirConversacion: (aspiranteId: string) => void }} opciones
 * @returns {{ refrescar: () => Promise<void>, detener: () => void } | null}
 */
export function inicializarPanelAlertas({ api, contenedor, esColaborador, abrirConversacion }) {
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
  contenedor.replaceChildren(titulo, ayuda, estadoTexto, reintentar, lista, nota);

  let alertas = null;
  let cargando = false;
  let primeraCarga = true;

  function pintarTiempos() {
    const ahora = new Date();
    for (const el of lista.querySelectorAll("[data-creada-en]")) el.textContent = tiempoRelativo(el.dataset.creadaEn, ahora);
  }

  function pintar(datos, nuevas) {
    contador.textContent = textoContador(datos.total);
    contador.classList.toggle("vacio", datos.total === 0);
    estadoTexto.textContent = datos.total === 0 ? TEXTO_SIN_ALERTAS : "";
    estadoTexto.hidden = datos.total !== 0;
    reintentar.hidden = true;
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
      boton.addEventListener("click", () => abrirConversacion(alerta.aspirante.id));
      const item = nodo("li", { class: nuevas.has(alerta.id) ? "alerta nueva" : "alerta" }, [boton]);
      return item;
    }));
    nota.textContent = textoMasPendientes(datos.alertas.length, datos.total);
  }

  async function refrescar() {
    if (cargando) return;
    cargando = true;
    if (primeraCarga) {
      estadoTexto.hidden = false;
      estadoTexto.textContent = "Cargando alertas…";
    }
    try {
      const datos = await api.alertas.listar({ limite: LIMITE });
      pintar(datos, idsNuevos(alertas, datos.alertas));
      alertas = datos.alertas;
      primeraCarga = false;
    } catch (error) {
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
    } finally {
      cargando = false;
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
    window.clearInterval(sondeo);
    window.clearInterval(reloj);
    document.removeEventListener("visibilitychange", alVolver);
    window.removeEventListener(EVENTO_ALERTAS_CAMBIARON, alCambiar);
  }

  refrescar();
  return { refrescar, detener };
}
