-- =============================================================================
-- Migración 13 · Descarte de alertas en la línea de tiempo del expediente
-- (EQ-168 · HU5-8). Esquema: aspirantes (Monitoreo)
--
-- Agrega el tipo de evento ALERTA_DESCARTADA al historial (HU3-1): cuando el
-- colaborador descarta una alerta de HU 5 queda registrado quién, cuándo y qué
-- alerta, sin borrar la alerta (EQ-161 §7).
-- Se puede ejecutar más de una vez.
-- =============================================================================

ALTER TABLE aspirantes.historial_eventos DROP CONSTRAINT IF EXISTS historial_eventos_tipo_evento_check;
ALTER TABLE aspirantes.historial_eventos DROP CONSTRAINT IF EXISTS ck_historial_tipo_evento;
ALTER TABLE aspirantes.historial_eventos
  ADD CONSTRAINT ck_historial_tipo_evento CHECK (tipo_evento IN (
    'MENSAJE_ENVIADO', 'CONSTANCIA_ENTREGADA', 'CAMBIO_ESTADO', 'RECHAZO_SOLICITUD', 'NOTA_SEGUIMIENTO',
    'MENSAJE_AUTOMATICO', 'ALERTA_DESCARTADA'
  ));
