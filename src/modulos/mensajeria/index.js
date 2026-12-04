/**
 * HU4-3 / EQ-129 · Módulo de datos del Centro de Mensajería.
 * Por ahora expone solo el repositorio (crear/leer conversaciones y
 * mensajes). Los endpoints HTTP, el bot y las reglas de negocio son de otros
 * tickets (EQ-131 a EQ-139) y se construyen sobre esto.
 */
import { readFileSync, existsSync } from "node:fs";
import { RepositorioMensajeriaMemoria } from "./infraestructura/repositorio-mensajeria-memoria.js";
import { migrarLegacyAMensajeria } from "./infraestructura/migrar-legacy.js";

export * from "./dominio/repositorio-mensajeria.js";
export { RepositorioMensajeriaMemoria } from "./infraestructura/repositorio-mensajeria-memoria.js";
export { migrarLegacyAMensajeria } from "./infraestructura/migrar-legacy.js";

/**
 * @param {{ repositorio?: any, rutaAspirantesJson?: string, reloj?: () => Date }} [opciones]
 */
export function crearModuloMensajeria(opciones = {}) {
  let repositorio = opciones.repositorio;

  if (!repositorio) {
    let conversaciones = [];
    let mensajes = [];
    const ruta = opciones.rutaAspirantesJson
      || new URL("../../../datos-semilla/aspirantes.json", import.meta.url);
    if (existsSync(ruta)) {
      const datos = JSON.parse(readFileSync(ruta, "utf8"));
      ({ conversaciones, mensajes } = migrarLegacyAMensajeria(datos));
    }
    repositorio = new RepositorioMensajeriaMemoria({ conversaciones, mensajes, reloj: opciones.reloj });
  }

  return { repositorio };
}
