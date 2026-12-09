/**
 * HU 5 · Módulo Alertas.
 * - EQ-163 (HU5-3): modelo y almacenamiento.
 * - EQ-166 (HU5-6): cierre automático al aceptar o rechazar la solicitud.
 * - EQ-167 (HU5-7): endpoints de listado, contador y descarte (infraestructura/rutas-alertas.js).
 * - EQ-164 (HU5-4): consumidor de eventos de HU 4 que crea y atiende alertas sin duplicar.
 * La tarea de inactividad (EQ-165) se construye sobre esto.
 */
import { RepositorioAlertasMemoria } from "./infraestructura/repositorio-alertas-memoria.js";
import { crearCierreAlertasPorEstado, TIPO_ESTADO_CAMBIADO } from "./aplicacion/cerrar-alertas-por-estado.js";
import { crearConsumidorEventosHU4, TIPOS_CONSUMIDOS } from "./aplicacion/consumir-eventos-hu4.js";

export * from "./dominio/alerta.js";
export * from "./dominio/repositorio-alertas.js";
export { RepositorioAlertasMemoria } from "./infraestructura/repositorio-alertas-memoria.js";
export { RepositorioAlertasPostgres } from "./infraestructura/repositorio-alertas-postgres.js";
export { crearCierreAlertasPorEstado } from "./aplicacion/cerrar-alertas-por-estado.js";
export { presentarAlerta, tiempoTranscurrido } from "./aplicacion/presentar-alerta.js";
export * from "./aplicacion/consumir-eventos-hu4.js";
export { crearEnrutadorAlertas, RUTA_ALERTAS } from "./infraestructura/rutas-alertas.js";

/**
 * @param {{ repositorio?: object, bus?: { suscribir: Function }, reloj?: () => Date,
 *   registrarError?: (mensaje: string, detalle?: any) => void,
 *   resolverDestino?: Function, obtenerMensaje?: Function }} [opciones]
 *   Sin repositorio usa el de memoria. Con `bus`, se suscribe a los cambios de estado de
 *   Registro Escolar para cerrar las alertas pendientes (EQ-166) y a los eventos de HU 4 que
 *   crean y atienden alertas (EQ-164). `resolverDestino` y `obtenerMensaje`: ver consumir-eventos-hu4.js.
 */
export function crearModuloAlertas(opciones = {}) {
  const repositorio = opciones.repositorio || new RepositorioAlertasMemoria();
  const cierrePorEstado = crearCierreAlertasPorEstado({
    repositorio,
    reloj: opciones.reloj,
    registrarError: opciones.registrarError,
  });
  const consumidorHU4 = crearConsumidorEventosHU4({
    repositorio,
    reloj: opciones.reloj,
    registrarError: opciones.registrarError,
    ...(opciones.resolverDestino ? { resolverDestino: opciones.resolverDestino } : {}),
    ...(opciones.obtenerMensaje ? { obtenerMensaje: opciones.obtenerMensaje } : {}),
  });
  if (opciones.bus?.suscribir) {
    opciones.bus.suscribir(TIPO_ESTADO_CAMBIADO, (evento) => cierrePorEstado.manejar(evento));
    for (const tipo of TIPOS_CONSUMIDOS) opciones.bus.suscribir(tipo, consumidorHU4.manejadorPara(tipo));
  }
  return { repositorio, cierrePorEstado, consumidorHU4 };
}
