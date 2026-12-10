/**
 * Banner de aviso de sincronización de mensajes predefinidos hacia HU 8 (EQ-158 / HU10-13).
 * Construye contenido únicamente con textContent y propiedades DOM seguras.
 */
import { formatearAvisoMensajesHu8 } from "./validaciones.js";

const $ = (id) => document.getElementById(id);

/**
 * Muestra el banner de aviso si hubo cambios en HU 8 o si `forzarMostrar` está activo.
 * @param {Record<string, unknown>|null|undefined} mensajesHu8
 * @param {{ forzarMostrar?: boolean }} [opciones]
 */
export function mostrarAvisoMensajesHu8(mensajesHu8, { forzarMostrar = false } = {}) {
  const banner = $("aviso-mensajes-hu8");
  const textoEl = $("texto-aviso-hu8");
  const enlaceEl = $("enlace-aviso-hu8");
  if (!banner || !textoEl || !enlaceEl) return false;

  const formato = formatearAvisoMensajesHu8(mensajesHu8);
  if (!formato.mostrar && !forzarMostrar) {
    return false;
  }

  textoEl.textContent = formato.texto;
  enlaceEl.textContent = formato.textoEnlace;
  enlaceEl.setAttribute("href", formato.enlace);
  banner.hidden = false;
  return true;
}

/**
 * Oculta el banner de aviso de HU 8.
 */
export function ocultarAvisoMensajesHu8() {
  const banner = $("aviso-mensajes-hu8");
  if (banner) {
    banner.hidden = true;
  }
}

/**
 * Conecta el botón de cierre del banner y la acción «Regenerar mensajes en catálogo».
 * @param {{ alError?: (mensaje: string) => void }} [opciones]
 */
export function inicializarBannerHu8({ alError = null } = {}) {
  const btnCerrar = $("cerrar-aviso-hu8");
  if (btnCerrar) {
    btnCerrar.addEventListener("click", ocultarAvisoMensajesHu8);
  }

  const btnRegenerar = $("btn-regenerar-hu8");
  if (!btnRegenerar) return;

  btnRegenerar.addEventListener("click", async () => {
    if (btnRegenerar.disabled) return;
    const textoOriginal = btnRegenerar.textContent;
    btnRegenerar.disabled = true;
    btnRegenerar.textContent = "Regenerando…";

    try {
      const respuesta = await fetch("/api/v1/conocimiento/mensajes-hu8/regenerar", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const datos = await respuesta.json().catch(() => ({}));
      if (!respuesta.ok) {
        if (respuesta.status === 401) {
          window.location.replace("/?expired=1");
          return;
        }
        throw new Error(datos.mensaje || "No se pudo regenerar el catálogo de mensajes.");
      }

      mostrarAvisoMensajesHu8(datos, { forzarMostrar: true });
    } catch (error) {
      if (typeof alError === "function") {
        alError(error.message);
      }
    } finally {
      btnRegenerar.disabled = false;
      btnRegenerar.textContent = textoOriginal;
    }
  });
}
