/**
 * HU 5 · Módulo Alertas.
 * - EQ-163 (HU5-3): modelo y almacenamiento.
 * - EQ-166 (HU5-6): cierre automático al aceptar o rechazar la solicitud.
 * - EQ-167 (HU5-7): endpoints de listado, contador y descarte (infraestructura/rutas-alertas.js).
 * - EQ-164 (HU5-4): consumidor de eventos de HU 4 que crea y atiende alertas sin duplicar.
 * - EQ-165 (HU5-5): detección de inactividad con tarea programada.
 * - EQ-168 (HU5-8): descarte definitivo archivado en la línea de tiempo del expediente.
 * - EQ-171 (HU5-11): las pendientes siguen al responsable vigente del aspirante (reconciliación).
 */
import { RepositorioAlertasMemoria } from "./infraestructura/repositorio-alertas-memoria.js";
import { crearCierreAlertasPorEstado, TIPO_ESTADO_CAMBIADO } from "./aplicacion/cerrar-alertas-por-estado.js";
import { crearConsumidorEventosHU4, TIPOS_CONSUMIDOS } from "./aplicacion/consumir-eventos-hu4.js";
import { crearDeteccionInactividad } from "./aplicacion/detectar-inactividad.js";
import { crearReconciliacionCartera, TIPO_BAJA_CONFIRMADA } from "./aplicacion/reconciliar-cartera.js";

export * from "./dominio/alerta.js";
export * from "./dominio/repositorio-alertas.js";
export { RepositorioAlertasMemoria } from "./infraestructura/repositorio-alertas-memoria.js";
export { RepositorioAlertasPostgres } from "./infraestructura/repositorio-alertas-postgres.js";
export { crearCierreAlertasPorEstado } from "./aplicacion/cerrar-alertas-por-estado.js";
export { presentarAlerta, tiempoTranscurrido } from "./aplicacion/presentar-alerta.js";
export * from "./aplicacion/consumir-eventos-hu4.js";
export * from "./aplicacion/detectar-inactividad.js";
export { demoAlertasActiva, sembrarAlertasDemo } from "./aplicacion/sembrar-alertas-demo.js";
export * from "./aplicacion/archivar-descarte.js";
export * from "./aplicacion/reconciliar-cartera.js";
export { crearEnrutadorAlertas, RUTA_ALERTAS } from "./infraestructura/rutas-alertas.js";

/**
 * @param {{ repositorio?: object, bus?: { suscribir: Function }, reloj?: () => Date,
 *   registrarError?: (mensaje: string, detalle?: any) => void,
 *   resolverDestino?: Function, obtenerMensaje?: Function, buscarUltimosEntrantes?: Function,
 *   alCrearAlerta?: (alerta: object) => Promise<void> | void, zonaHoraria?: () => string }} [opciones]
 *   Sin repositorio usa el de memoria. Con `bus`, se suscribe a los cambios de estado de
 *   Registro Escolar para cerrar las alertas pendientes (EQ-166) y a los eventos de HU 4 que
 *   crean y atienden alertas (EQ-164). `resolverDestino` y `obtenerMensaje`: ver consumir-eventos-hu4.js.
 *   Con `buscarUltimosEntrantes` y `resolverDestino` se arma la detección de inactividad (EQ-165);
 *   quien crea el módulo decide si la programa (programarDeteccionInactividad).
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
    ...(opciones.alCrearAlerta ? { alCrearAlerta: opciones.alCrearAlerta } : {}),
  });
  if (opciones.bus?.suscribir) {
    opciones.bus.suscribir(TIPO_ESTADO_CAMBIADO, (evento) => cierrePorEstado.manejar(evento));
    for (const tipo of TIPOS_CONSUMIDOS) opciones.bus.suscribir(tipo, consumidorHU4.manejadorPara(tipo));
  }
  const inactividad = opciones.buscarUltimosEntrantes && opciones.resolverDestino
    ? crearDeteccionInactividad({
      repositorio,
      buscarUltimosEntrantes: opciones.buscarUltimosEntrantes,
      resolverDestino: opciones.resolverDestino,
      reloj: opciones.reloj,
      zonaHoraria: opciones.zonaHoraria,
      ...(opciones.alCrearAlerta ? { alCrearAlerta: opciones.alCrearAlerta } : {}),
      registrarError: opciones.registrarError,
    })
    : null;
  // EQ-171: con resolverDestino, las pendientes siguen al responsable vigente (CA-HU5-18).
  const reconciliacion = opciones.resolverDestino
    ? crearReconciliacionCartera({
      repositorio, resolverDestino: opciones.resolverDestino, reloj: opciones.reloj, registrarError: opciones.registrarError,
    })
    : null;
  if (reconciliacion && opciones.bus?.suscribir) {
    opciones.bus.suscribir(TIPO_BAJA_CONFIRMADA, (evento) => reconciliacion.alConfirmarseBaja(evento));
  }
  return { repositorio, cierrePorEstado, consumidorHU4, inactividad, reconciliacion };
}
