-- ============================================================================
-- HU4-3 / EQ-129: modelo de datos del Centro de Mensajería (conversación,
-- mensaje, intervención). Nombres y transiciones según
-- docs/decisiones/EQ-127_HU4-1_definicion_funcional.md §4.1-4.3.
-- Idempotente: se puede ejecutar más de una vez.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS mensajeria;

CREATE TABLE IF NOT EXISTS mensajeria.conversacion (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aspirante_id            TEXT NOT NULL,
  canal                   TEXT NOT NULL DEFAULT 'WHATSAPP',
  estado                  TEXT NOT NULL DEFAULT 'ACTIVA'
                            CHECK (estado IN ('ACTIVA', 'PENDIENTE_ASESOR', 'EN_ATENCION_HUMANA', 'CERRADA')),
  colaborador_id          TEXT,
  no_leidos               INTEGER NOT NULL DEFAULT 0 CHECK (no_leidos >= 0),
  fecha_ultima_actividad  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Solo puede existir una conversación ABIERTA por aspirante (regla §4.3: se
-- reutiliza la abierta; CERRADA no cuenta y permite abrir una nueva).
CREATE UNIQUE INDEX IF NOT EXISTS ix_conversacion_abierta_por_aspirante
  ON mensajeria.conversacion (aspirante_id)
  WHERE estado IN ('ACTIVA', 'PENDIENTE_ASESOR', 'EN_ATENCION_HUMANA');

CREATE INDEX IF NOT EXISTS ix_conversacion_colaborador ON mensajeria.conversacion (colaborador_id, fecha_ultima_actividad DESC);

CREATE TABLE IF NOT EXISTS mensajeria.mensaje (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversacion_id      UUID NOT NULL REFERENCES mensajeria.conversacion(id),
  direccion            TEXT NOT NULL CHECK (direccion IN ('ENTRANTE', 'SALIENTE')),
  remitente_tipo       TEXT NOT NULL CHECK (remitente_tipo IN ('ASPIRANTE', 'BOT_IA', 'COLABORADOR', 'SISTEMA')),
  remitente_id         TEXT,
  contenido            TEXT NOT NULL,
  estado_entrega       TEXT NOT NULL DEFAULT 'PENDIENTE'
                         CHECK (estado_entrega IN ('PENDIENTE', 'ENVIADO', 'ENTREGADO', 'LEIDO', 'FALLIDO')),
  whatsapp_message_id  TEXT,
  fecha_envio          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotencia del webhook de WhatsApp (EQ-131/EQ-132): un mismo
-- whatsapp_message_id nunca debe insertarse dos veces.
CREATE UNIQUE INDEX IF NOT EXISTS ux_mensaje_whatsapp_id
  ON mensajeria.mensaje (whatsapp_message_id) WHERE whatsapp_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_mensaje_conversacion ON mensajeria.mensaje (conversacion_id, fecha_envio);

CREATE TABLE IF NOT EXISTS mensajeria.intervencion (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversacion_id  UUID NOT NULL REFERENCES mensajeria.conversacion(id),
  actor_id         TEXT NOT NULL,
  actor_tipo       TEXT NOT NULL CHECK (actor_tipo IN ('COLABORADOR', 'ADMINISTRADOR')),
  accion           TEXT NOT NULL CHECK (accion IN ('TOMAR', 'ENVIAR', 'DEVOLVER_IA', 'TERMINAR_INTERVENCION')),
  fecha            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_intervencion_conversacion ON mensajeria.intervencion (conversacion_id, fecha);

COMMENT ON TABLE mensajeria.conversacion IS 'HU4-3: una conversación por aspirante/canal; CERRADA reservado, sin transición en este sprint.';
COMMENT ON TABLE mensajeria.mensaje IS 'HU4-3: mensajes de la conversación; whatsapp_message_id es la llave de idempotencia del webhook.';
COMMENT ON TABLE mensajeria.intervencion IS 'HU4-3: bitácora de tomar/enviar/devolver a IA/terminar, para EQ-135.';
