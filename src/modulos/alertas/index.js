/**
 * HU 5 · Módulo Alertas. EQ-163 (HU5-3) entrega el modelo y su almacenamiento.
 * El consumidor (EQ-164), la tarea de inactividad (EQ-165), el cierre (EQ-166) y los
 * endpoints (EQ-167) se construyen sobre esto.
 */
import { RepositorioAlertasMemoria } from "./infraestructura/repositorio-alertas-memoria.js";

export * from "./dominio/alerta.js";
export * from "./dominio/repositorio-alertas.js";
export { RepositorioAlertasMemoria } from "./infraestructura/repositorio-alertas-memoria.js";
export { RepositorioAlertasPostgres } from "./infraestructura/repositorio-alertas-postgres.js";

/**
 * @param {{ repositorio?: object }} [opciones] sin repositorio usa el de memoria.
 */
export function crearModuloAlertas(opciones = {}) {
  return { repositorio: opciones.repositorio || new RepositorioAlertasMemoria() };
}
