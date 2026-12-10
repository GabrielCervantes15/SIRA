-- ============================================================================
-- SIRA - CRM ITSON: Semilla Ampliada Sprint 3 (EQ-125 / BASE-16)
-- Cubre: mensajeria (HU 4), alertas (HU 5) y conocimiento ampliado (HU 10).
-- Compatible con:
--   - docker/postgres/migrations/11_esquema_conocimiento.sql
--   - docker/postgres/migrations/11_mensajeria.sql
--   - docker/postgres/migrations/12_alertas.sql
--   - datos-semilla/02_aspirantes_semilla.sql
--   - datos-semilla/05_catalogo_mensajes_semilla.sql
-- Idempotente: puede ejecutarse múltiples veces de forma segura sin eliminar ni vaciar tablas.
-- Fecha de referencia: 2026-12-07T17:00:00Z (lunes 10:00 America/Hermosillo).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Esquema mensajeria: conversaciones, mensajes e intervenciones (HU 4)
-- ----------------------------------------------------------------------------
INSERT INTO mensajeria.conversacion (
  id, aspirante_id, canal, estado, colaborador_id, no_leidos, fecha_ultima_actividad, created_at
) VALUES
  ('11111111-1111-4111-8111-000000000001'::uuid, 'asp-107', 'WHATSAPP', 'ACTIVA', '00000252115', 0, '2026-12-06T16:00:00Z', '2026-12-06T16:00:00Z'),
  ('11111111-1111-4111-8111-000000000002'::uuid, 'asp-110', 'WHATSAPP', 'ACTIVA', '00000252115', 1, '2026-12-07T15:30:10Z', '2026-12-07T15:30:00Z'),
  ('11111111-1111-4111-8111-000000000003'::uuid, 'asp-111', 'WHATSAPP', 'ACTIVA', '00000252115', 1, '2026-12-07T14:00:15Z', '2026-12-07T14:00:00Z'),
  ('11111111-1111-4111-8111-000000000004'::uuid, 'asp-112', 'WHATSAPP', 'ACTIVA', '00000252115', 1, '2026-12-07T15:00:12Z', '2026-12-07T15:00:00Z'),
  ('11111111-1111-4111-8111-000000000005'::uuid, 'asp-114', 'WHATSAPP', 'PENDIENTE_ASESOR', '00000252115', 2, '2026-12-07T15:20:00Z', '2026-12-07T15:10:00Z'),
  ('11111111-1111-4111-8111-000000000006'::uuid, 'asp-115', 'WHATSAPP', 'EN_ATENCION_HUMANA', '00000252115', 0, '2026-12-07T13:30:00Z', '2026-12-07T13:00:00Z'),
  ('11111111-1111-4111-8111-000000000007'::uuid, 'asp-004', 'WHATSAPP', 'ACTIVA', '00000233231', 0, '2026-12-06T17:20:00Z', '2026-12-06T17:00:00Z'),
  ('11111111-1111-4111-8111-000000000008'::uuid, 'asp-116', 'WHATSAPP', 'CERRADA', '00000252115', 0, '2026-12-05T18:00:10Z', '2026-12-05T18:00:00Z'),
  ('11111111-1111-4111-8111-000000000009'::uuid, 'asp-104', 'WHATSAPP', 'PENDIENTE_ASESOR', NULL, 1, '2026-12-07T16:15:00Z', '2026-12-07T16:15:00Z'),
  ('11111111-1111-4111-8111-000000000010'::uuid, 'asp-117', 'WHATSAPP', 'ACTIVA', '00000252115', 0, '2026-12-05T16:00:00Z', '2026-11-28T16:00:00Z'),
  ('11111111-1111-4111-8111-000000000011'::uuid, 'asp-005', 'WHATSAPP', 'ACTIVA', '00000247933', 0, '2026-11-29T15:00:00Z', '2026-11-29T15:00:00Z'),
  ('11111111-1111-4111-8111-000000000012'::uuid, 'asp-033', 'WHATSAPP', 'ACTIVA', '00000233231', 0, '2026-12-04T17:00:00Z', '2026-12-04T17:00:00Z'),
  ('11111111-1111-4111-8111-000000000013'::uuid, 'asp-113', 'WHATSAPP', 'ACTIVA', '00000252115', 0, '2026-11-26T17:00:00Z', '2026-11-26T17:00:00Z'),
  ('11111111-1111-4111-8111-000000000014'::uuid, 'asp-108', 'WHATSAPP', 'ACTIVA', '00000252115', 0, '2026-11-27T17:00:00Z', '2026-11-27T17:00:00Z')
ON CONFLICT DO NOTHING;

INSERT INTO mensajeria.mensaje (
  id, conversacion_id, direccion, remitente_tipo, remitente_id, contenido, estado_entrega, whatsapp_message_id, fecha_envio
) VALUES
  ('22222222-2222-4222-8222-000000000001'::uuid, '11111111-1111-4111-8111-000000000001'::uuid, 'SALIENTE', 'BOT_IA', NULL, 'Hola, Jesús Acosta García. Tu proceso de ingreso a Ingeniería en Software todavía puede continuar. Responde a este mensaje para ayudarte.', 'ENTREGADO', 'wamid.s3.001', '2026-12-06T16:00:00Z'),
  ('22222222-2222-4222-8222-000000000002'::uuid, '11111111-1111-4111-8111-000000000002'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-110', 'Hola, ¿dónde puedo entregar mi certificado de preparatoria?', 'ENTREGADO', 'wamid.s3.002', '2026-12-07T15:30:00Z'),
  ('22222222-2222-4222-8222-000000000003'::uuid, '11111111-1111-4111-8111-000000000002'::uuid, 'SALIENTE', 'BOT_IA', NULL, 'El certificado de preparatoria debe entregarse en el módulo de Registro Escolar en Campus Náinari.', 'PENDIENTE', 'wamid.s3.003', '2026-12-07T15:30:10Z'),
  ('22222222-2222-4222-8222-000000000004'::uuid, '11111111-1111-4111-8111-000000000003'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-111', 'Buenas tardes, ¿cuál es la fecha límite para mis documentos?', 'ENTREGADO', 'wamid.s3.004', '2026-12-07T14:00:00Z'),
  ('22222222-2222-4222-8222-000000000005'::uuid, '11111111-1111-4111-8111-000000000003'::uuid, 'SALIENTE', 'BOT_IA', NULL, 'Para el periodo Agosto-Diciembre 2027, el límite para entregar tus documentos es el 31 de julio.', 'FALLIDO', 'wamid.s3.005', '2026-12-07T14:00:15Z'),
  ('22222222-2222-4222-8222-000000000006'::uuid, '11111111-1111-4111-8111-000000000004'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-112', 'Hola, ¿aceptan revalidación de materias cursadas en el extranjero para Licenciatura en Administración?', 'ENTREGADO', 'wamid.s3.006', '2026-12-07T15:00:00Z'),
  ('22222222-2222-4222-8222-000000000007'::uuid, '11111111-1111-4111-8111-000000000004'::uuid, 'SALIENTE', 'BOT_IA', NULL, 'Gracias por tu mensaje. Canalizaré tu consulta con un colaborador de admisiones para orientarte con precisión.', 'LEIDO', 'wamid.s3.007', '2026-12-07T15:00:12Z'),
  ('22222222-2222-4222-8222-000000000008'::uuid, '11111111-1111-4111-8111-000000000005'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-114', 'Hola, tengo dudas sobre mi constancia de calificaciones de CECyTE Esperanza.', 'ENTREGADO', 'wamid.s3.008', '2026-12-07T15:10:00Z'),
  ('22222222-2222-4222-8222-000000000009'::uuid, '11111111-1111-4111-8111-000000000005'::uuid, 'SALIENTE', 'BOT_IA', NULL, 'Para obtener la constancia de calificaciones de CECyTE Esperanza, solicítala en servicios escolares del plantel.', 'ENTREGADO', 'wamid.s3.009', '2026-12-07T15:10:10Z'),
  ('22222222-2222-4222-8222-000000000010'::uuid, '11111111-1111-4111-8111-000000000005'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-114', 'Quiero hablar con una persona por favor, además tengo un caso de equivalencia especial.', 'ENTREGADO', 'wamid.s3.010', '2026-12-07T15:20:00Z'),
  ('22222222-2222-4222-8222-000000000011'::uuid, '11111111-1111-4111-8111-000000000006'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-115', 'Quiero hablar con un asesor sobre mi cambio de carrera.', 'ENTREGADO', 'wamid.s3.011', '2026-12-07T13:00:00Z'),
  ('22222222-2222-4222-8222-000000000012'::uuid, '11111111-1111-4111-8111-000000000006'::uuid, 'SALIENTE', 'BOT_IA', NULL, 'Un colaborador de admisiones atenderá tu solicitud a la brevedad.', 'ENTREGADO', 'wamid.s3.012', '2026-12-07T13:00:10Z'),
  ('22222222-2222-4222-8222-000000000013'::uuid, '11111111-1111-4111-8111-000000000006'::uuid, 'SALIENTE', 'COLABORADOR', '00000252115', 'Hola Víctor, con gusto te ayudo con tu cambio de carrera. ¿A qué programa te gustaría cambiarte?', 'ENTREGADO', 'wamid.s3.013', '2026-12-07T13:30:00Z'),
  ('22222222-2222-4222-8222-000000000014'::uuid, '11111111-1111-4111-8111-000000000007'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-004', 'Hola, tuve un problema al subir mi comprobante al portal.', 'ENTREGADO', 'wamid.s3.014', '2026-12-06T17:00:00Z'),
  ('22222222-2222-4222-8222-000000000015'::uuid, '11111111-1111-4111-8111-000000000007'::uuid, 'SALIENTE', 'BOT_IA', NULL, 'Te atiendo enseguida o puedo canalizarte con tu colaborador asignado.', 'ENTREGADO', 'wamid.s3.015', '2026-12-06T17:00:08Z'),
  ('22222222-2222-4222-8222-000000000016'::uuid, '11111111-1111-4111-8111-000000000007'::uuid, 'SALIENTE', 'COLABORADOR', '00000233231', 'Listo Ana Sofía, ya habilitamos nuevamente la carga de tu comprobante en el portal.', 'LEIDO', 'wamid.s3.016', '2026-12-06T17:20:00Z'),
  ('22222222-2222-4222-8222-000000000017'::uuid, '11111111-1111-4111-8111-000000000008'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-116', 'Muchas gracias, ya completé el registro.', 'ENTREGADO', 'wamid.s3.017', '2026-12-05T18:00:00Z'),
  ('22222222-2222-4222-8222-000000000018'::uuid, '11111111-1111-4111-8111-000000000008'::uuid, 'SALIENTE', 'BOT_IA', NULL, 'Excelente, Emilio. Cerramos este seguimiento; si necesitas apoyo puedes escribirnos nuevamente.', 'ENTREGADO', 'wamid.s3.018', '2026-12-05T18:00:10Z'),
  ('22222222-2222-4222-8222-000000000019'::uuid, '11111111-1111-4111-8111-000000000009'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-104', 'Necesito atención humana para revisar mi solicitud de admisión.', 'ENTREGADO', 'wamid.s3.019', '2026-12-07T16:15:00Z'),
  ('22222222-2222-4222-8222-000000000020'::uuid, '11111111-1111-4111-8111-000000000010'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-117', 'Hola, estoy reuniendo mis papeles para entregarlos esta semana.', 'ENTREGADO', 'wamid.s3.020', '2026-11-28T16:00:00Z'),
  ('22222222-2222-4222-8222-000000000021'::uuid, '11111111-1111-4111-8111-000000000010'::uuid, 'SALIENTE', 'BOT_IA', NULL, 'Recordatorio: recuerda subir tu constancia de calificaciones antes del cierre del periodo.', 'ENTREGADO', 'wamid.s3.021', '2026-12-05T16:00:00Z'),
  ('22222222-2222-4222-8222-000000000022'::uuid, '11111111-1111-4111-8111-000000000011'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-005', 'Buen día, en mi preparatoria me dijeron que la constancia tarda unos días.', 'ENTREGADO', 'wamid.s3.022', '2026-11-29T15:00:00Z'),
  ('22222222-2222-4222-8222-000000000023'::uuid, '11111111-1111-4111-8111-000000000012'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-033', 'Gracias, el lunes paso por mi constancia a mi escuela.', 'ENTREGADO', 'wamid.s3.023', '2026-12-04T17:00:00Z'),
  ('22222222-2222-4222-8222-000000000024'::uuid, '11111111-1111-4111-8111-000000000013'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-113', 'Hola, ¿ya revisaron mi expediente de CETMAR 4?', 'ENTREGADO', 'wamid.s3.024', '2026-11-26T17:00:00Z'),
  ('22222222-2222-4222-8222-000000000025'::uuid, '11111111-1111-4111-8111-000000000014'::uuid, 'ENTRANTE', 'ASPIRANTE', 'asp-108', 'Quisiera saber el resultado de mi solicitud.', 'ENTREGADO', 'wamid.s3.025', '2026-11-27T17:00:00Z')
ON CONFLICT DO NOTHING;

INSERT INTO mensajeria.intervencion (
  id, conversacion_id, actor_id, actor_tipo, accion, fecha
) VALUES
  ('44444444-4444-4444-8444-000000000001'::uuid, '11111111-1111-4111-8111-000000000006'::uuid, '00000252115', 'COLABORADOR', 'TOMAR', '2026-12-07T13:25:00Z'),
  ('44444444-4444-4444-8444-000000000002'::uuid, '11111111-1111-4111-8111-000000000006'::uuid, '00000252115', 'COLABORADOR', 'ENVIAR', '2026-12-07T13:30:00Z'),
  ('44444444-4444-4444-8444-000000000003'::uuid, '11111111-1111-4111-8111-000000000007'::uuid, '00000233231', 'COLABORADOR', 'TOMAR', '2026-12-06T17:15:00Z'),
  ('44444444-4444-4444-8444-000000000004'::uuid, '11111111-1111-4111-8111-000000000007'::uuid, '00000233231', 'COLABORADOR', 'ENVIAR', '2026-12-06T17:20:00Z'),
  ('44444444-4444-4444-8444-000000000005'::uuid, '11111111-1111-4111-8111-000000000007'::uuid, '00000233231', 'COLABORADOR', 'DEVOLVER_IA', '2026-12-06T17:30:00Z')
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Esquema alertas: alertas, llaves de deduplicación e historial (HU 5)
-- ----------------------------------------------------------------------------
INSERT INTO alertas.alerta (
  id, motivo, motivos_complementarios, prioridad, aspirante_id, colaborador_id, campus,
  conversacion_id, ciclo_id, mensaje_id, ultimo_mensaje_entrante_id, evento_origen_id,
  ocurrio_en, creada_en, estado,
  atendida_en, atendida_por, accion_atencion,
  descartada_en, descartada_por,
  cerrada_en, causa_cierre, evento_cierre_id,
  detalle, actualizada_en
) VALUES
  (
    '55555555-5555-4555-8555-000000000001'::uuid, 'SOLICITUD_HUMANA', ARRAY['CONTINGENCIA_BOT']::text[], 1,
    'asp-114', '00000252115', 'Campus Obregón Náinari',
    '11111111-1111-4111-8111-000000000005', '33333333-3333-4333-8333-000000000001', '22222222-2222-4222-8222-000000000010', NULL, 'ev-s3-humana-001',
    '2026-12-07T15:20:00Z', '2026-12-07T15:20:05Z', 'PENDIENTE',
    NULL, NULL, NULL,
    NULL, NULL,
    NULL, NULL, NULL,
    '{"expresion":"Quiero hablar con una persona","origen":"EXPRESION","combinadaConContingencia":true}'::jsonb, '2026-12-07T15:20:05Z'
  ),
  (
    '55555555-5555-4555-8555-000000000002'::uuid, 'SOLICITUD_HUMANA', '{}'::text[], 1,
    'asp-104', NULL, 'Campus Obregón Náinari',
    '11111111-1111-4111-8111-000000000009', '33333333-3333-4333-8333-000000000002', '22222222-2222-4222-8222-000000000019', NULL, 'ev-s3-humana-002',
    '2026-12-07T16:15:00Z', '2026-12-07T16:15:03Z', 'PENDIENTE',
    NULL, NULL, NULL,
    NULL, NULL,
    NULL, NULL, NULL,
    '{"expresion":"Necesito atención humana","bandejaSinAsignar":true}'::jsonb, '2026-12-07T16:15:03Z'
  ),
  (
    '55555555-5555-4555-8555-000000000003'::uuid, 'CONTINGENCIA_BOT', '{}'::text[], 2,
    'asp-112', '00000252115', 'Campus Guaymas',
    '11111111-1111-4111-8111-000000000004', NULL, '22222222-2222-4222-8222-000000000006', NULL, 'ev-s3-contingencia-003',
    '2026-12-07T15:00:00Z', '2026-12-07T15:00:10Z', 'PENDIENTE',
    NULL, NULL, NULL,
    NULL, NULL,
    NULL, NULL, NULL,
    '{"motivoBot":"SIN_COINCIDENCIA_APLICABLE"}'::jsonb, '2026-12-07T15:00:10Z'
  ),
  (
    '55555555-5555-4555-8555-000000000004'::uuid, 'INACTIVIDAD', '{}'::text[], 3,
    'asp-034', '00000233231', 'Campus Navojoa',
    NULL, NULL, NULL, '22222222-2222-4222-8222-000000000099', 'ev-s3-inactividad-004',
    '2026-12-06T17:00:00Z', '2026-12-06T17:05:00Z', 'PENDIENTE',
    NULL, NULL, NULL,
    NULL, NULL,
    NULL, NULL, NULL,
    '{"ultimoMensajeEntranteEn":"2026-11-29T17:00:00.000Z","zonaHoraria":"America/Hermosillo"}'::jsonb, '2026-12-06T17:05:00Z'
  ),
  (
    '55555555-5555-4555-8555-000000000005'::uuid, 'SOLICITUD_HUMANA', '{}'::text[], 1,
    'asp-115', '00000252115', 'Campus Guaymas',
    '11111111-1111-4111-8111-000000000006', '33333333-3333-4333-8333-000000000003', '22222222-2222-4222-8222-000000000011', NULL, 'ev-s3-humana-005',
    '2026-12-07T13:00:00Z', '2026-12-07T13:00:05Z', 'ATENDIDA',
    '2026-12-07T13:25:00Z', '00000252115', 'TOMAR_CONVERSACION',
    NULL, NULL,
    NULL, NULL, NULL,
    '{"expresion":"Quiero hablar con un asesor"}'::jsonb, '2026-12-07T13:25:00Z'
  ),
  (
    '55555555-5555-4555-8555-000000000006'::uuid, 'INACTIVIDAD', '{}'::text[], 3,
    'asp-045', '00000247933', 'Campus Obregón Centro',
    NULL, NULL, NULL, '22222222-2222-4222-8222-000000000098', 'ev-s3-inactividad-006',
    '2026-12-05T15:00:00Z', '2026-12-05T15:05:00Z', 'DESCARTADA',
    NULL, NULL, NULL,
    '2026-12-06T16:00:00Z', '00000247933',
    NULL, NULL, NULL,
    '{"ultimoMensajeEntranteEn":"2026-11-28T15:00:00.000Z","zonaHoraria":"America/Hermosillo"}'::jsonb, '2026-12-06T16:00:00Z'
  ),
  (
    '55555555-5555-4555-8555-000000000007'::uuid, 'CONTINGENCIA_BOT', '{}'::text[], 2,
    'asp-113', '00000252115', 'Campus Guaymas',
    '11111111-1111-4111-8111-000000000013', NULL, '22222222-2222-4222-8222-000000000024', NULL, 'ev-s3-contingencia-007',
    '2026-11-26T17:00:00Z', '2026-11-26T17:00:10Z', 'CERRADA_AUTOMATICAMENTE',
    NULL, NULL, NULL,
    NULL, NULL,
    '2026-12-01T18:00:00Z', 'SOLICITUD_ACEPTADA', 'ev-reg-acep-asp-113',
    '{"motivoBot":"UMBRAL_NO_ALCANZADO"}'::jsonb, '2026-12-01T18:00:00Z'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO alertas.alerta_llave (llave, alerta_id) VALUES
  ('MENSAJE:22222222-2222-4222-8222-000000000010', '55555555-5555-4555-8555-000000000001'::uuid),
  ('SOLICITUD_HUMANA:11111111-1111-4111-8111-000000000005:33333333-3333-4333-8333-000000000001', '55555555-5555-4555-8555-000000000001'::uuid),
  ('MENSAJE:22222222-2222-4222-8222-000000000019', '55555555-5555-4555-8555-000000000002'::uuid),
  ('SOLICITUD_HUMANA:11111111-1111-4111-8111-000000000009:33333333-3333-4333-8333-000000000002', '55555555-5555-4555-8555-000000000002'::uuid),
  ('MENSAJE:22222222-2222-4222-8222-000000000006', '55555555-5555-4555-8555-000000000003'::uuid),
  ('INACTIVIDAD:asp-034:22222222-2222-4222-8222-000000000099', '55555555-5555-4555-8555-000000000004'::uuid),
  ('MENSAJE:22222222-2222-4222-8222-000000000011', '55555555-5555-4555-8555-000000000005'::uuid),
  ('SOLICITUD_HUMANA:11111111-1111-4111-8111-000000000006:33333333-3333-4333-8333-000000000003', '55555555-5555-4555-8555-000000000005'::uuid),
  ('INACTIVIDAD:asp-045:22222222-2222-4222-8222-000000000098', '55555555-5555-4555-8555-000000000006'::uuid),
  ('MENSAJE:22222222-2222-4222-8222-000000000024', '55555555-5555-4555-8555-000000000007'::uuid)
ON CONFLICT (llave) DO NOTHING;

INSERT INTO alertas.alerta_historial (alerta_id, accion, en, datos)
SELECT v.alerta_id, v.accion, v.en, v.datos
FROM (
  VALUES
    ('55555555-5555-4555-8555-000000000001'::uuid, 'CREADA', '2026-12-07T15:20:05Z'::timestamptz, '{"colaboradorId":"00000252115"}'::jsonb),
    ('55555555-5555-4555-8555-000000000001'::uuid, 'COMBINADA', '2026-12-07T15:20:06Z'::timestamptz, '{"motivo":"CONTINGENCIA_BOT"}'::jsonb),
    ('55555555-5555-4555-8555-000000000002'::uuid, 'CREADA', '2026-12-07T16:15:03Z'::timestamptz, '{"colaboradorId":null}'::jsonb),
    ('55555555-5555-4555-8555-000000000003'::uuid, 'CREADA', '2026-12-07T15:00:10Z'::timestamptz, '{"colaboradorId":"00000252115"}'::jsonb),
    ('55555555-5555-4555-8555-000000000004'::uuid, 'CREADA', '2026-12-06T17:05:00Z'::timestamptz, '{"colaboradorId":"00000233231"}'::jsonb),
    ('55555555-5555-4555-8555-000000000005'::uuid, 'CREADA', '2026-12-07T13:00:05Z'::timestamptz, '{"colaboradorId":"00000252115"}'::jsonb),
    ('55555555-5555-4555-8555-000000000005'::uuid, 'ATENDIDA', '2026-12-07T13:25:00Z'::timestamptz, '{"por":"00000252115","accionAtencion":"TOMAR_CONVERSACION"}'::jsonb),
    ('55555555-5555-4555-8555-000000000006'::uuid, 'CREADA', '2026-12-05T15:05:00Z'::timestamptz, '{"colaboradorId":"00000247933"}'::jsonb),
    ('55555555-5555-4555-8555-000000000006'::uuid, 'DESCARTADA', '2026-12-06T16:00:00Z'::timestamptz, '{"por":"00000247933"}'::jsonb),
    ('55555555-5555-4555-8555-000000000007'::uuid, 'CREADA', '2026-11-26T17:00:10Z'::timestamptz, '{"colaboradorId":"00000252115"}'::jsonb),
    ('55555555-5555-4555-8555-000000000007'::uuid, 'CERRADA_AUTOMATICAMENTE', '2026-12-01T18:00:00Z'::timestamptz, '{"causa":"SOLICITUD_ACEPTADA","eventoId":"ev-reg-acep-asp-113"}'::jsonb)
) AS v(alerta_id, accion, en, datos)
WHERE NOT EXISTS (
  SELECT 1
  FROM alertas.alerta_historial h
  WHERE h.alerta_id = v.alerta_id AND h.accion = v.accion AND h.en = v.en
);

-- ----------------------------------------------------------------------------
-- 3. Esquema conocimiento: documentos, trámites y FAQ ampliados (HU 10)
-- ----------------------------------------------------------------------------
INSERT INTO conocimiento.preparatoria_documento (
  id, preparatoria_id, tipo_documento_id, instrucciones, area_responsable, requisitos, enlace_portal
) VALUES
  ('doc-s3-bachob-constancia', 'prep-bachilleres-obregon', 'constancia-calificaciones', 'Solicitar constancia sellada en Servicios Escolares del Plantel Obregón con matrícula vigente y comprobante de inscripción.', 'Servicios Escolares', 'Matrícula escolar e identificación oficial vigente.', NULL),
  ('doc-s3-cbta36-certificado', 'prep-cbta-36', 'certificado', 'Acudir a Control Escolar del CBTA 36 en horario de 08:00 a 14:00 para liberar el certificado digital o impreso.', 'Control Escolar CBTA 36', 'Kárdex completo y carta de no adeudo de biblioteca y talleres.', NULL),
  ('doc-s3-cbtis188-constancia', 'prep-cbtis-188', 'constancia-calificaciones', 'Llenar formato en ventanilla de Servicios Escolares del CBTIS 188; entrega en 2 días hábiles.', 'Servicios Escolares CBTIS 188', 'Número de control y credencial escolar.', NULL),
  ('doc-s3-cobachg-certificado', 'prep-cobach-guaymas', 'certificado', 'Descargar el certificado electrónico desde el portal de egresados COBACH Sonora o solicitar impresión certificada en plantel Guaymas.', 'Control Escolar COBACH Guaymas', 'CURP y matrícula de egresado.', NULL),
  ('doc-s3-conalep-constancia', 'prep-conalep-navojoa', 'constancia-calificaciones', 'Tramitar constancia con promedio acumulado en el departamento de Servicios Escolares del CONALEP Navojoa.', 'Servicios Escolares CONALEP Navojoa', 'Matrícula CONALEP e identificación vigente.', NULL),
  ('doc-s3-cetmar4-certificado', 'prep-cetmar-4', 'certificado', 'Verificar estatus de emisión en oficina de Control Escolar de CETMAR 4 y recoger con acuse de firma.', 'Control Escolar CETMAR 4', 'Constancia de liberación de servicio social y credencial.', NULL),
  ('doc-s3-cobach1-certificado', 'prep-cobach-obregon-1', 'certificado', 'Descargar el certificado electrónico COBACH o solicitar duplicado sellado en la ventanilla frente a la explanada.', 'Ventanilla de Servicios Escolares', 'CURP y matrícula escolar.', NULL),
  ('doc-s3-cecyte-certificado', 'prep-cecyte-esperanza', 'certificado', 'Solicitar entrega del certificado de bachillerato tecnológico en servicios escolares de CECyTE Esperanza.', 'Servicios Escolares', 'Número de control y liberación de prácticas.', NULL)
ON CONFLICT (preparatoria_id, tipo_documento_id) DO NOTHING;

INSERT INTO conocimiento.preparatoria_tramite (
  id, preparatoria_id, nombre, descripcion, orden
) VALUES
  ('tram-s3-cbta36-01', 'prep-cbta-36', 'Carta de no adeudo de talleres', 'Recabar firmas de biblioteca y laboratorios antes de solicitar el certificado en Control Escolar.', 1),
  ('tram-s3-cbtis188-01', 'prep-cbtis-188', 'Reposición de historial académico parcial', 'Solicitar impresión sellada en Servicios Escolares para acreditar materias del último semestre.', 1),
  ('tram-s3-cobachg-01', 'prep-cobach-guaymas', 'Validación de certificado electrónico', 'Confirmar código QR del certificado digital en Control Escolar antes de cargarlo a SIRA.', 1),
  ('tram-s3-conalep-01', 'prep-conalep-navojoa', 'Constancia de término de estudios', 'Tramitar en Servicios Escolares cuando el certificado definitivo aún está en proceso de emisión.', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO conocimiento.faq_categoria (id, nombre, orden) VALUES
  ('cat-pagos-becas', 'Pagos y becas', 3),
  ('cat-examen-admision', 'Examen de admisión', 4)
ON CONFLICT (id) DO NOTHING;

INSERT INTO conocimiento.faq_pregunta (
  id, categoria_id, pregunta, respuesta, alcance, programa_o_proceso, llave_hu8, mensaje_hu8_id, orden
) VALUES
  ('faq-s3-001', 'cat-pagos-becas', '¿Cómo puedo consultar y descargar mi ficha de pago de inscripción?', 'Ingresa al portal Mi Admisión con tu folio y descarga la ficha de pago vigente en la sección de Tesorería.', 'GENERAL', NULL, NULL, NULL, 1),
  ('faq-s3-002', 'cat-examen-admision', '¿Cuándo se aplica la entrevista de ingreso para Licenciatura en Psicología?', 'La entrevista de ingreso de Licenciatura en Psicología se programa en junio y la cita se publica en el portal de admisiones.', 'ESPECIFICO', 'Licenciatura en Psicología', NULL, NULL, 1),
  ('faq-s3-003', 'cat-examen-admision', '¿Cuáles son los requisitos de admisión para Ingeniería Industrial?', 'Para Ingeniería Industrial debes presentar el examen de admisión y entregar tu certificado o constancia con promedio mínimo vigente.', 'ESPECIFICO', 'Ingeniería Industrial', NULL, NULL, 2),
  ('faq-s3-004', 'cat-pagos-becas', '¿Cómo tramito beca deportiva?', 'La beca deportiva se solicita en la Coordinación de Deportes con constancia de participación en selecciones.', 'GENERAL', NULL, NULL, NULL, 2),
  ('faq-s3-005', 'cat-pagos-becas', '¿Cómo tramito beca académica?', 'La beca académica se tramita en Servicios Estudiantiles acreditando promedio mínimo de 9.0 en bachillerato.', 'GENERAL', NULL, NULL, NULL, 3)
ON CONFLICT (id) DO NOTHING;

COMMIT;
