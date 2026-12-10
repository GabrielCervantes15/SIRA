-- ============================================================================
-- SIRA - CRM ITSON: Esquema métricas, oferta de cupos e índices compuestos
-- Tarea: EQ-186 · HU11-3 (Sprint 3)
-- Respeta ADR-001 (propiedad exclusiva de esquemas, cero llaves foráneas cruzadas).
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS metricas;
COMMENT ON SCHEMA metricas IS 'Módulo Métricas (HU 11): Catálogo de cupos por periodo, campus y carrera.';

-- ----------------------------------------------------------------------------
-- 1. Tabla: metricas.oferta_cupo
-- Catálogo administrado de cupos autorizados/demostración por cohorte.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS metricas.oferta_cupo (
  periodo VARCHAR(20) NOT NULL,
  campus VARCHAR(50) NOT NULL,
  carrera VARCHAR(120) NOT NULL,
  cupo INTEGER NULL CHECK (cupo IS NULL OR cupo >= 0),
  fuente VARCHAR(30) NOT NULL DEFAULT 'DEMO'
    CHECK (fuente IN ('INSTITUCIONAL', 'DEMO')),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_por VARCHAR(50) NULL,
  PRIMARY KEY (periodo, campus, carrera)
);

COMMENT ON TABLE metricas.oferta_cupo IS 'Cupo ofertado por periodo, campus y carrera para el cálculo de avance M01.';
COMMENT ON COLUMN metricas.oferta_cupo.cupo IS 'Entero >= 0; NULL cuando la oferta existe pero aún no tiene cupo confirmado.';
COMMENT ON COLUMN metricas.oferta_cupo.fuente IS 'Origen del dato: INSTITUCIONAL o DEMO (no mezclar en producción).';

-- ----------------------------------------------------------------------------
-- 2. Índices compuestos en aspirantes.aspirantes para acelerar agregaciones HU 11
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_aspirantes_metricas_filtros
  ON aspirantes.aspirantes (periodo, campus, carrera_solicitada, colaborador_id);

CREATE INDEX IF NOT EXISTS idx_aspirantes_periodo_estado
  ON aspirantes.aspirantes (periodo, estado_solicitud);

-- ----------------------------------------------------------------------------
-- 3. Datos semilla idempotentes (DEMO) alineados a datos-semilla/aspirantes.json
-- ----------------------------------------------------------------------------
INSERT INTO metricas.oferta_cupo (periodo, campus, carrera, cupo, fuente)
VALUES
  ('2026-1', 'Campus Guaymas', 'Ingeniería Industrial', 20, 'DEMO'),
  ('2026-1', 'Campus Guaymas', 'Ingeniería en Software', 25, 'DEMO'),
  ('2026-1', 'Campus Guaymas', 'Licenciatura en Administración', 18, 'DEMO'),
  ('2026-1', 'Campus Guaymas', 'Licenciatura en Psicología', 18, 'DEMO'),
  ('2026-1', 'Campus Navojoa', 'Ingeniería Industrial', 20, 'DEMO'),
  ('2026-1', 'Campus Navojoa', 'Ingeniería en Software', 25, 'DEMO'),
  ('2026-1', 'Campus Navojoa', 'Licenciatura en Administración', 18, 'DEMO'),
  ('2026-1', 'Campus Navojoa', 'Licenciatura en Psicología', 18, 'DEMO'),
  ('2026-1', 'Campus Obregón Centro', 'Ingeniería Industrial', 25, 'DEMO'),
  ('2026-1', 'Campus Obregón Centro', 'Ingeniería en Software', 35, 'DEMO'),
  ('2026-1', 'Campus Obregón Centro', 'Licenciatura en Administración', 22, 'DEMO'),
  ('2026-1', 'Campus Obregón Centro', 'Licenciatura en Psicología', 22, 'DEMO'),
  ('2026-1', 'Campus Obregón Náinari', 'Ingeniería Industrial', 25, 'DEMO'),
  ('2026-1', 'Campus Obregón Náinari', 'Ingeniería en Software', 35, 'DEMO'),
  ('2026-1', 'Campus Obregón Náinari', 'Licenciatura en Administración', 22, 'DEMO'),
  ('2026-1', 'Campus Obregón Náinari', 'Licenciatura en Psicología', 22, 'DEMO'),

  ('2026-2', 'Campus Guaymas', 'Ingeniería Industrial', 20, 'DEMO'),
  ('2026-2', 'Campus Guaymas', 'Ingeniería en Software', 25, 'DEMO'),
  ('2026-2', 'Campus Guaymas', 'Licenciatura en Administración', 18, 'DEMO'),
  ('2026-2', 'Campus Guaymas', 'Licenciatura en Psicología', 18, 'DEMO'),
  ('2026-2', 'Campus Navojoa', 'Ingeniería Industrial', 20, 'DEMO'),
  ('2026-2', 'Campus Navojoa', 'Ingeniería en Software', 25, 'DEMO'),
  ('2026-2', 'Campus Navojoa', 'Licenciatura en Administración', 18, 'DEMO'),
  ('2026-2', 'Campus Navojoa', 'Licenciatura en Psicología', 18, 'DEMO'),
  ('2026-2', 'Campus Obregón Centro', 'Ingeniería Industrial', 25, 'DEMO'),
  ('2026-2', 'Campus Obregón Centro', 'Ingeniería en Software', 35, 'DEMO'),
  ('2026-2', 'Campus Obregón Centro', 'Licenciatura en Administración', 22, 'DEMO'),
  ('2026-2', 'Campus Obregón Centro', 'Licenciatura en Psicología', 22, 'DEMO'),
  ('2026-2', 'Campus Obregón Náinari', 'Ingeniería Industrial', 25, 'DEMO'),
  ('2026-2', 'Campus Obregón Náinari', 'Ingeniería en Software', 35, 'DEMO'),
  ('2026-2', 'Campus Obregón Náinari', 'Licenciatura en Administración', 22, 'DEMO'),
  ('2026-2', 'Campus Obregón Náinari', 'Licenciatura en Psicología', 22, 'DEMO'),

  ('2027-1', 'Campus Guaymas', 'Ingeniería Industrial', 22, 'DEMO'),
  ('2027-1', 'Campus Guaymas', 'Ingeniería en Software', 30, 'DEMO'),
  ('2027-1', 'Campus Guaymas', 'Licenciatura en Administración', 20, 'DEMO'),
  ('2027-1', 'Campus Guaymas', 'Licenciatura en Psicología', 20, 'DEMO'),
  ('2027-1', 'Campus Navojoa', 'Ingeniería Industrial', 22, 'DEMO'),
  ('2027-1', 'Campus Navojoa', 'Ingeniería en Software', 30, 'DEMO'),
  ('2027-1', 'Campus Navojoa', 'Licenciatura en Administración', 20, 'DEMO'),
  ('2027-1', 'Campus Navojoa', 'Licenciatura en Psicología', 20, 'DEMO'),
  ('2027-1', 'Campus Obregón Centro', 'Ingeniería Industrial', 30, 'DEMO'),
  ('2027-1', 'Campus Obregón Centro', 'Ingeniería en Software', 40, 'DEMO'),
  ('2027-1', 'Campus Obregón Centro', 'Licenciatura en Administración', 24, 'DEMO'),
  ('2027-1', 'Campus Obregón Centro', 'Licenciatura en Psicología', 24, 'DEMO'),
  ('2027-1', 'Campus Obregón Náinari', 'Ingeniería Industrial', 30, 'DEMO'),
  ('2027-1', 'Campus Obregón Náinari', 'Ingeniería en Software', 40, 'DEMO'),
  ('2027-1', 'Campus Obregón Náinari', 'Licenciatura en Administración', 24, 'DEMO'),
  ('2027-1', 'Campus Obregón Náinari', 'Licenciatura en Psicología', 24, 'DEMO')
ON CONFLICT (periodo, campus, carrera) DO NOTHING;
