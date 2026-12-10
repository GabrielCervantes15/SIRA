/**
 * HU4-4 (EQ-130) · Muestra «Simulador WhatsApp» en la barra superior solo donde el simulador funciona
 * (proveedor simulado y fuera de producción). Se abre en otra pestaña para tenerlo junto al CRM.
 */
const enlace = document.getElementById("nav-simulador");
if (enlace) {
  fetch("/api/v1/simulador-whatsapp/estado", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } })
    .then((respuesta) => (respuesta.ok ? respuesta.json() : null))
    .then((estado) => { enlace.hidden = !estado?.disponible; })
    .catch(() => { enlace.hidden = true; });
}
