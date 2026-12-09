/** Entrada pública del módulo de integración WhatsApp (EQ-114 · BASE-10). */
export {
  ErrorWhatsApp,
  ESTADOS_ENTREGA_WHATSAPP,
  METODOS_PROVEEDOR_WHATSAPP,
  LONGITUD_MAXIMA_TEXTO_WHATSAPP,
  TRANSICIONES_ESTADO_ENTREGA,
  VENTANA_ATENCION_MS,
  errorVentanaCerrada,
  evaluarVentanaAtencion,
  implementaProveedorWhatsApp,
  transicionEstadoEntregaValida,
  validarSolicitudPlantilla,
  validarSolicitudTexto,
} from "./interfaz.js";
export { crearPayloadEstadoMeta, estadoEntregaDesdeMeta, extraerEstadosEntrega } from "./estados-entrega.js";

export { crearProveedorWhatsAppSimulado } from "./adaptador-simulado.js";
export {
  CODIGOS_META_REINTENTABLES,
  cuerpoMensajeTexto,
  crearProveedorWhatsAppCloudApi,
  esCodigoMetaReintentable,
  leerConfiguracionCloudApi,
} from "./adaptador-cloud-api.js";
