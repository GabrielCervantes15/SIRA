/**
 * HU 5 · Módulo Alertas.
 * - EQ-163 (HU5-3): modelo y almacenamiento.
 * - EQ-166 (HU5-6): cierre automático al aceptar o rechazar la solicitud.
 * - EQ-167 (HU5-7): endpoints de listado, contador y descarte (infraestructura/rutas-alertas.js).
 * El consumidor (EQ-164) y la tarea de inactividad (EQ-165) se construyen sobre esto.
 */
import { RepositorioAlertasMemoria } from "./infraestructura/repositorio-alertas-memoria.js";
import { crearCierreAlertasPorEstado, TIPO_ESTADO_CAMBIADO } from "./aplicacion/cerrar-alertas-por-estado.js";

export * from "./dominio/alerta.js";
export * from "./dominio/repositorio-alertas.js";
export { RepositorioAlertasMemoria } from "./infraestructura/repositorio-alertas-memoria.js";
export { RepositorioAlertasPostgres } from "./infraestructura/repositorio-alertas-postgres.js";
export { crearCierreAlertasPorEstado } from "./aplicacion/cerrar-alertas-por-estado.js";
export { presentarAlerta, tiempoTranscurrido } from "./aplicacion/presentar-alerta.js";
export { crearEnrutadorAlertas, RUTA_ALERTAS } from "./infraestructura/rutas-alertas.js";

/**
 * @param {{ repositorio?: object, bus?: { suscribir: Function }, reloj?: () => Date,
 *   registrarError?: (mensaje: string, detalle?: any) => void }} [opciones]
 *   Sin repositorio usa el de memoria. Con `bus`, se suscribe a los cambios de estado de
 *   Registro Escolar para cerrar las alertas pendientes (EQ-166).
 */
export function crearModuloAlertas(opciones = {}) {
  const repositorio = opciones.repositorio || new RepositorioAlertasMemoria();
  const cierrePorEstado = crearCierreAlertasPorEstado({
    repositorio,
    reloj: opciones.reloj,
    registrarError: opciones.registrarError,
  });
  if (opciones.bus?.suscribir) {
    opciones.bus.suscribir(TIPO_ESTADO_CAMBIADO, (evento) => cierrePorEstado.manejar(evento));
  }
  return { repositorio, cierrePorEstado };
}
