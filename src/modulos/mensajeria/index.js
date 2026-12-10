/**
 * HU4-3 / EQ-129 · Módulo de datos del Centro de Mensajería.
 * Por ahora expone solo el repositorio (crear/leer conversaciones y
 * mensajes). Los endpoints HTTP, el bot y las reglas de negocio son de otros
 * tickets (EQ-131 a EQ-139) y se construyen sobre esto.
 */
import { readFileSync, existsSync } from "node:fs";
import { RepositorioMensajeriaMemoria } from "./infraestructura/repositorio-mensajeria-memoria.js";
import { migrarLegacyAMensajeria } from "./infraestructura/migrar-legacy.js";
import { ProcesarWebhookEntranteCasoUso, EVENTO_WEBHOOK_RECIBIDO, EVENTO_RESPUESTA_RECIBIDA } from "./aplicacion/procesar-webhook-entrante.caso-uso.js";
import { RegistrarSolicitudHumanaCasoUso, EVENTO_SOLICITUD_HUMANA_REGISTRADA, EVENTO_SOLICITUD_HUMANA_AMBIGUA } from "./aplicacion/registrar-solicitud-humana.caso-uso.js";
import { ProcesarEstadosEntregaCasoUso, EVENTO_ESTADO_ENTREGA_ACTUALIZADO } from "./aplicacion/procesar-estados-entrega.caso-uso.js";

export * from "./dominio/repositorio-mensajeria.js";
export { MOTIVOS_CAJA, evaluarCaja, evaluarPrimeraRespuesta, controladorActual } from "./dominio/regla-caja.js";
export { RepositorioMensajeriaMemoria } from "./infraestructura/repositorio-mensajeria-memoria.js";
export { migrarLegacyAMensajeria } from "./infraestructura/migrar-legacy.js";
export { ProcesarWebhookEntranteCasoUso, EVENTO_WEBHOOK_RECIBIDO, EVENTO_RESPUESTA_RECIBIDA } from "./aplicacion/procesar-webhook-entrante.caso-uso.js";
export { RegistrarSolicitudHumanaCasoUso, EVENTO_SOLICITUD_HUMANA_REGISTRADA, EVENTO_SOLICITUD_HUMANA_AMBIGUA } from "./aplicacion/registrar-solicitud-humana.caso-uso.js";
export { detectarSolicitudHumana, quitarSolicitudHumana, normalizarTexto, EXPRESIONES_APROBADAS, RESULTADOS_DETECCION } from "./dominio/detector-solicitud-humana.js";
export { ProcesarEstadosEntregaCasoUso, EVENTO_ESTADO_ENTREGA_ACTUALIZADO } from "./aplicacion/procesar-estados-entrega.caso-uso.js";

/**
 * @param {{ repositorio?: any, rutaAspirantesJson?: string, reloj?: () => Date,
 *           repositorioMonitoreo?: any, bus?: any }} [opciones]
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

  // HU4-5 / EQ-131: solo se arma si nos dan con qué (necesita el repositorio de
  // Monitoreo para buscar por teléfono). Sin esto, el módulo sigue sirviendo
  // para todo lo que no sea procesar el webhook entrante.
  let procesarWebhookEntrante = null;
  if (opciones.repositorioMonitoreo) {
    procesarWebhookEntrante = new ProcesarWebhookEntranteCasoUso({
      repositorioMensajeria: repositorio,
      repositorioMonitoreo: opciones.repositorioMonitoreo,
      bus: opciones.bus,
      reloj: opciones.reloj,
    });
    if (opciones.bus) procesarWebhookEntrante.suscribir(opciones.bus);
  }

  // HU4-6 / EQ-132: estados de entrega (sent/delivered/read/failed). Solo necesita el repositorio,
  // así que se arma siempre; el último estado conocido del proveedor se conecta después
  // (`procesarEstadosEntrega.conectarProveedor(proveedor)`).
  const procesarEstadosEntrega = new ProcesarEstadosEntregaCasoUso({
    repositorioMensajeria: repositorio, bus: opciones.bus, reloj: opciones.reloj,
  });
  if (opciones.bus) procesarEstadosEntrega.suscribir(opciones.bus);

  // HU4-10 / EQ-136: solicitud de contacto humano. Reacciona a cada entrante que publica EQ-131.
  const registrarSolicitudHumana = new RegistrarSolicitudHumanaCasoUso({
    repositorioMensajeria: repositorio, repositorioMonitoreo: opciones.repositorioMonitoreo, bus: opciones.bus, reloj: opciones.reloj,
  });
  if (opciones.bus) registrarSolicitudHumana.suscribir(opciones.bus);

  return { repositorio, procesarWebhookEntrante, procesarEstadosEntrega, registrarSolicitudHumana };
}
