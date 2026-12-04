-- ============================================================================
-- HU5-3 / EQ-163: modelo de datos de la BD Alertas (esquema `alertas`).
-- Reglas: docs/EQ-161_HU5-1_definicion_funcional.md y docs/modelado/alertas-hu5.md.
-- Sin llaves foráneas a otros esquemas: aspirante, colaborador y conversación son
-- referencias por valor (monolito modular, EQ-77 §12).
-- Idempotente: se puede ejecutar más de una vez.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS alertas;

CREATE TABLE IF NOT EXISTS alertas.alerta (
  id                          UUID PRIMARY KEY,
  motivo                      TEXT NOT NULL
                                CHECK (motivo IN ('SOLICITUD_HUMANA', 'CONTINGENCIA_BOT', 'INACTIVIDAD')),
  -- Solicitud humana + contingencia en el mismo mensaje = una sola alerta (RN-HU5-06).
  motivos_complementarios     TEXT[] NOT NULL DEFAULT '{}',
  prioridad                   SMALLINT NOT NULL CHECK (prioridad BETWEEN 1 AND 3),
  aspirante_id                TEXT NOT NULL,
  -- NULL = bandeja sin asignar del campus (EQ-127); entonces el campus es obligatorio.
  colaborador_id              TEXT,
  campus                      TEXT,
  conversacion_id             TEXT,
  ciclo_id                    TEXT,
  mensaje_id                  TEXT,
  ultimo_mensaje_entrante_id  TEXT,
  evento_origen_id            TEXT,
  ocurrio_en                  TIMESTAMPTZ NOT NULL,
  creada_en                   TIMESTAMPTZ NOT NULL DEFAULT now(),
  estado                      TEXT NOT NULL DEFAULT 'PENDIENTE'
                                CHECK (estado IN ('PENDIENTE', 'ATENDIDA', 'DESCARTADA', 'CERRADA_AUTOMATICAMENTE')),
  atendida_en                 TIMESTAMPTZ,
  atendida_por                TEXT,
  accion_atencion             TEXT CHECK (accion_atencion IN ('TOMAR_CONVERSACION', 'RESPUESTA_ENVIADA')),
  descartada_en               TIMESTAMPTZ,
  descartada_por              TEXT,
  cerrada_en                  TIMESTAMPTZ,
  causa_cierre                TEXT CHECK (causa_cierre IN ('SOLICITUD_ACEPTADA', 'SOLICITUD_RECHAZADA')),
  evento_cierre_id            TEXT,
  detalle                     JSONB NOT NULL DEFAULT '{}'::JSONB,
  actualizada_en              TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT ck_alerta_prioridad_motivo CHECK (
    prioridad = CASE motivo WHEN 'SOLICITUD_HUMANA' THEN 1 WHEN 'CONTINGENCIA_BOT' THEN 2 ELSE 3 END),
  CONSTRAINT ck_alerta_motivos_complementarios CHECK (
    motivos_complementarios <@ ARRAY['SOLICITUD_HUMANA', 'CONTINGENCIA_BOT', 'INACTIVIDAD']::TEXT[]
    AND NOT (motivo = ANY (motivos_complementarios))),
  CONSTRAINT ck_alerta_destino CHECK (colaborador_id IS NOT NULL OR campus IS NOT NULL),
  CONSTRAINT ck_alerta_origen_antes_de_creacion CHECK (ocurrio_en <= creada_en),
  -- Cada estado final guarda sus datos, y solo los suyos.
  CONSTRAINT ck_alerta_atendida CHECK (
    (estado = 'ATENDIDA') = (atendida_en IS NOT NULL AND atendida_por IS NOT NULL AND accion_atencion IS NOT NULL)),
  CONSTRAINT ck_alerta_descartada CHECK (
    (estado = 'DESCARTADA') = (descartada_en IS NOT NULL AND descartada_por IS NOT NULL)),
  CONSTRAINT ck_alerta_cerrada CHECK (
    (estado = 'CERRADA_AUTOMATICAMENTE') = (cerrada_en IS NOT NULL AND causa_cierre IS NOT NULL))
);

-- Llaves de deduplicación (EQ-161 §10). Una alerta puede tener varias (p. ej. el ciclo de la
-- solicitud humana y el mensaje que la abrió); una llave pertenece a una sola alerta, sea cual sea
-- su estado, así que una ocurrencia descartada no reaparece (RN-HU5-19).
CREATE TABLE IF NOT EXISTS alertas.alerta_llave (
  llave      TEXT PRIMARY KEY,
  alerta_id  UUID NOT NULL REFERENCES alertas.alerta(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ix_alerta_llave_alerta ON alertas.alerta_llave (alerta_id);

-- Bitácora de cada alerta: creada, combinada, atendida, descartada, cerrada y transferida.
CREATE TABLE IF NOT EXISTS alertas.alerta_historial (
  id         BIGSERIAL PRIMARY KEY,
  alerta_id  UUID NOT NULL REFERENCES alertas.alerta(id) ON DELETE CASCADE,
  accion     TEXT NOT NULL
               CHECK (accion IN ('CREADA', 'COMBINADA', 'ATENDIDA', 'DESCARTADA', 'CERRADA_AUTOMATICAMENTE', 'TRANSFERIDA')),
  en         TIMESTAMPTZ NOT NULL,
  datos      JSONB NOT NULL DEFAULT '{}'::JSONB
);
CREATE INDEX IF NOT EXISTS ix_alerta_historial_alerta ON alertas.alerta_historial (alerta_id, id);

-- Panel y contador del colaborador: pendientes por prioridad y antigüedad (RN-HU5-11).
CREATE INDEX IF NOT EXISTS ix_alerta_pendientes_colaborador
  ON alertas.alerta (colaborador_id, prioridad, creada_en, id) WHERE estado = 'PENDIENTE';
-- Bandeja sin asignar por campus.
CREATE INDEX IF NOT EXISTS ix_alerta_pendientes_sin_asignar
  ON alertas.alerta (campus, prioridad, creada_en, id) WHERE estado = 'PENDIENTE' AND colaborador_id IS NULL;
-- Cierre por aceptación o rechazo y transferencia de cartera (EQ-166, HU 6).
CREATE INDEX IF NOT EXISTS ix_alerta_pendientes_aspirante
  ON alertas.alerta (aspirante_id) WHERE estado = 'PENDIENTE';
-- Línea de tiempo del expediente (HU 3, EQ-168).
CREATE INDEX IF NOT EXISTS ix_alerta_aspirante_fecha ON alertas.alerta (aspirante_id, creada_en DESC);

COMMENT ON TABLE alertas.alerta IS 'HU5-3: alertas de solicitud humana, contingencia del bot e inactividad (EQ-161).';
COMMENT ON COLUMN alertas.alerta.ocurrio_en IS 'Momento de la causa: solicitud, contingencia o umbral de 168 h alcanzado.';
COMMENT ON COLUMN alertas.alerta.creada_en IS 'Momento en que HU 5 registró la alerta; base del tiempo relativo del panel.';
COMMENT ON TABLE alertas.alerta_llave IS 'HU5-3: llaves de deduplicación por ciclo, mensaje entrante o episodio de inactividad.';
COMMENT ON TABLE alertas.alerta_historial IS 'HU5-3: bitácora de cambios de cada alerta.';
