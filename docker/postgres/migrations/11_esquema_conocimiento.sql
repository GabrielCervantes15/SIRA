-- ============================================================================
-- SIRA - CRM ITSON: DDL del Esquema Conocimiento (Centro de Conocimiento HU 10)
-- Tarea: EQ-148 · HU10-3 (Sprint 3)
-- Módulo: Conocimiento (esquema `conocimiento`)
-- Reglas de referencia: docs/EQ-146_Definicion_funcional.md y ADR-001
--   - Sin llaves foráneas hacia otros esquemas (propiedad exclusiva de esquema).
--   - CCT opcional y única cuando se captura (RN-146-03).
--   - Catálogo común y fijo de tipos de documento (RN-146-05).
--   - Trámites como lista hija independiente por preparatoria (RN-146-07).
--   - Categorías FAQ protegidas contra borrado si conservan preguntas (CA-146-08).
--   - Idempotente: puede ejecutarse múltiples veces de forma segura.
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS conocimiento;

-- ----------------------------------------------------------------------------
-- 1. Tabla: conocimiento.preparatoria
-- Catálogo unificado de preparatorias de procedencia (compartido con HU 2 / HU 3
-- mediante interfaz pública de lectura, sin cruzar esquemas).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conocimiento.preparatoria (
  id VARCHAR(60) PRIMARY KEY,
  alias VARCHAR(120) NOT NULL CHECK (length(btrim(alias)) > 0),
  nombre_completo VARCHAR(220) NOT NULL CHECK (length(btrim(nombre_completo)) > 0),
  cct VARCHAR(10) NULL
    CHECK (cct IS NULL OR cct ~ '^[0-9]{2}[A-Z]{3}[0-9]{4}[A-Z]$'),
  direccion TEXT NULL,
  logo_ruta VARCHAR(300) NULL,
  logo_mime VARCHAR(50) NULL,
  informacion_adicional TEXT NULL,
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_preparatoria_cct
  ON conocimiento.preparatoria (UPPER(BTRIM(cct)))
  WHERE cct IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_preparatoria_alias_norm
  ON conocimiento.preparatoria (LOWER(BTRIM(alias)));

CREATE INDEX IF NOT EXISTS idx_preparatoria_activo_alias
  ON conocimiento.preparatoria (activo, alias);

COMMENT ON TABLE conocimiento.preparatoria IS 'Planteles de preparatoria administrados en el Centro de Conocimiento (HU 10).';
COMMENT ON COLUMN conocimiento.preparatoria.cct IS 'Clave de Centro de Trabajo opcional, normalizada en mayúsculas sin espacios y única cuando se captura (RN-146-03).';

-- ----------------------------------------------------------------------------
-- 2. Tabla: conocimiento.tipo_documento
-- Catálogo común y fijo de tipos de documento (RN-146-05).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conocimiento.tipo_documento (
  id VARCHAR(40) PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL UNIQUE CHECK (length(btrim(nombre)) > 0),
  orden SMALLINT NOT NULL CHECK (orden > 0),
  activo BOOLEAN NOT NULL DEFAULT TRUE
);

COMMENT ON TABLE conocimiento.tipo_documento IS 'Catálogo inicial común y fijo de tipos de documento (RN-146-05).';

-- ----------------------------------------------------------------------------
-- 3. Tabla: conocimiento.preparatoria_documento
-- Instrucciones particulares de cada preparatoria para obtener cada tipo de documento (RN-146-06).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conocimiento.preparatoria_documento (
  id VARCHAR(60) PRIMARY KEY,
  preparatoria_id VARCHAR(60) NOT NULL
    REFERENCES conocimiento.preparatoria(id) ON DELETE CASCADE,
  tipo_documento_id VARCHAR(40) NOT NULL
    REFERENCES conocimiento.tipo_documento(id),
  instrucciones TEXT NOT NULL CHECK (length(btrim(instrucciones)) > 0),
  area_responsable VARCHAR(150) NULL,
  requisitos TEXT NULL,
  enlace_portal VARCHAR(300) NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_preparatoria_documento UNIQUE (preparatoria_id, tipo_documento_id)
);

CREATE INDEX IF NOT EXISTS idx_preparatoria_documento_prep
  ON conocimiento.preparatoria_documento (preparatoria_id);

COMMENT ON TABLE conocimiento.preparatoria_documento IS 'Instrucciones específicas por plantel para tramitar los tipos de documento del catálogo común.';

-- ----------------------------------------------------------------------------
-- 4. Tabla: conocimiento.preparatoria_tramite
-- Lista hija independiente de trámites por preparatoria (RN-146-07).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conocimiento.preparatoria_tramite (
  id VARCHAR(60) PRIMARY KEY,
  preparatoria_id VARCHAR(60) NOT NULL
    REFERENCES conocimiento.preparatoria(id) ON DELETE CASCADE,
  nombre VARCHAR(150) NOT NULL CHECK (length(btrim(nombre)) > 0),
  descripcion TEXT NOT NULL CHECK (length(btrim(descripcion)) > 0),
  orden SMALLINT NOT NULL DEFAULT 1 CHECK (orden > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_preparatoria_tramite_prep_orden
  ON conocimiento.preparatoria_tramite (preparatoria_id, orden, id);

COMMENT ON TABLE conocimiento.preparatoria_tramite IS 'Trámites administrativos propios de cada preparatoria (lista hija independiente, RN-146-07).';

-- ----------------------------------------------------------------------------
-- 5. Tabla: conocimiento.faq_categoria
-- Categorías administrables de preguntas frecuentes (RN-146-08).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conocimiento.faq_categoria (
  id VARCHAR(60) PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL CHECK (length(btrim(nombre)) > 0),
  orden SMALLINT NOT NULL DEFAULT 1 CHECK (orden > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_faq_categoria_nombre
  ON conocimiento.faq_categoria (LOWER(BTRIM(nombre)));

COMMENT ON TABLE conocimiento.faq_categoria IS 'Categorías de preguntas frecuentes institucionales (HU 10).';

-- ----------------------------------------------------------------------------
-- 6. Tabla: conocimiento.faq_pregunta
-- Preguntas frecuentes con alcance GENERAL o ESPECIFICO y vínculo lógico con HU 8.
-- Sin ON DELETE CASCADE en categoria_id para respaldar CA-146-08 en base de datos.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS conocimiento.faq_pregunta (
  id VARCHAR(60) PRIMARY KEY,
  categoria_id VARCHAR(60) NOT NULL
    REFERENCES conocimiento.faq_categoria(id),
  pregunta TEXT NOT NULL CHECK (length(btrim(pregunta)) > 0),
  respuesta TEXT NOT NULL CHECK (length(btrim(respuesta)) > 0),
  alcance VARCHAR(15) NOT NULL DEFAULT 'GENERAL'
    CHECK (alcance IN ('GENERAL', 'ESPECIFICO')),
  programa_o_proceso VARCHAR(150) NULL,
  llave_hu8 VARCHAR(120) NULL,
  mensaje_hu8_id VARCHAR(60) NULL,
  orden SMALLINT NOT NULL DEFAULT 1 CHECK (orden > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ck_faq_alcance_programa CHECK (
    (alcance = 'GENERAL' AND programa_o_proceso IS NULL)
    OR
    (alcance = 'ESPECIFICO' AND programa_o_proceso IS NOT NULL AND length(btrim(programa_o_proceso)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_faq_pregunta_categoria_orden
  ON conocimiento.faq_pregunta (categoria_id, orden, id);

CREATE INDEX IF NOT EXISTS idx_faq_pregunta_alcance
  ON conocimiento.faq_pregunta (alcance, programa_o_proceso);

COMMENT ON TABLE conocimiento.faq_pregunta IS 'Preguntas frecuentes institucionales y su referencia lógica hacia mensajes de respuesta de HU 8.';

-- ============================================================================
-- 7. Datos Semilla Idempotentes (unificados con datos-semilla/conocimiento.json,
--    datos-semilla/aspirantes.json y datos-semilla/mensajes-ia.json)
-- ============================================================================

INSERT INTO conocimiento.tipo_documento (id, nombre, orden, activo) VALUES
  ('constancia-calificaciones', 'Constancia de Calificaciones', 1, TRUE),
  ('certificado', 'Certificado', 2, TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO conocimiento.preparatoria (
  id, alias, nombre_completo, cct, direccion, informacion_adicional, activo
) VALUES
  ('prep-bachilleres-obregon', 'Bachilleres de Sonora Plantel Obregón', 'Colegio de Bachilleres del Estado de Sonora Plantel Obregón', NULL, 'Ciudad Obregón, Sonora', 'Atiende solicitudes de egresados y estudiantes de último semestre en servicios escolares.', TRUE),
  ('prep-cbta-36', 'CBTA 36', 'Centro de Bachillerato Tecnológico Agropecuario No. 36', '26DTA0036V', 'Valle del Yaqui, Sonora', NULL, TRUE),
  ('prep-cbtis-103', 'CBTIS 103', 'Centro de Bachillerato Tecnológico Industrial y de Servicios No. 103', NULL, 'Sonora', NULL, TRUE),
  ('prep-cbtis-188', 'CBTIS 188', 'Centro de Bachillerato Tecnológico Industrial y de Servicios No. 188', '26DCT0188M', 'Ciudad Obregón, Sonora', NULL, TRUE),
  ('prep-cbtis-37', 'CBTIS 37', 'Centro de Bachillerato Tecnológico Industrial y de Servicios No. 37', '26DCT0037G', 'Ciudad Obregón, Sonora', 'Cuenta con ventanilla de control escolar para constancias y portal institucional para certificados.', TRUE),
  ('prep-cecyte-esperanza', 'CECyTE Esperanza', 'Colegio de Estudios Científicos y Tecnológicos del Estado de Sonora Plantel Esperanza', '26ETC0012K', 'Esperanza, Cajeme, Sonora', 'Atención presencial en el área de servicios escolares del plantel.', TRUE),
  ('prep-cetmar-4', 'CETMAR 4', 'Centro de Estudios Tecnológicos del Mar No. 4', NULL, 'Guaymas, Sonora', NULL, TRUE),
  ('prep-cobach-guaymas', 'COBACH Guaymas', 'Colegio de Bachilleres del Estado de Sonora Plantel Guaymas', '26ECB0005Z', 'Guaymas, Sonora', NULL, TRUE),
  ('prep-cobach-guaymas-2', 'COBACH Guaymas 2', 'Colegio de Bachilleres del Estado de Sonora Plantel Guaymas 2', NULL, 'Guaymas, Sonora', NULL, TRUE),
  ('prep-cobach-obregon-1', 'COBACH Obregón 1', 'Colegio de Bachilleres del Estado de Sonora Plantel Obregón 1', '26ECB0001D', 'Ciudad Obregón, Sonora', 'Ventanilla de control escolar ubicada en el edificio frente a la explanada.', TRUE),
  ('prep-colegio-mexico', 'Colegio México', 'Colegio México de Ciudad Obregón', NULL, 'Ciudad Obregón, Sonora', NULL, TRUE),
  ('prep-conalep-navojoa', 'CONALEP Navojoa', 'Colegio Nacional de Educación Profesional Técnica Plantel Navojoa', '26DPT0004S', 'Navojoa, Sonora', NULL, TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO conocimiento.preparatoria_documento (
  id, preparatoria_id, tipo_documento_id, instrucciones, area_responsable, requisitos, enlace_portal
) VALUES
  (
    'doc-cobach1-constancia',
    'prep-cobach-obregon-1',
    'constancia-calificaciones',
    'Para obtener la constancia de calificaciones del COBACH Obregón 1, debes solicitarla en ventanilla, ubicada en el edificio que se encuentra en frente de la explanada.',
    'Ventanilla de Servicios Escolares',
    'Credencial escolar o identificación oficial vigente y matrícula del plantel.',
    NULL
  ),
  (
    'doc-cecyte-constancia',
    'prep-cecyte-esperanza',
    'constancia-calificaciones',
    'Para obtener la constancia de calificaciones de CECyTE Esperanza, debes solicitarla directamente en el plantel con el área de servicios escolares.',
    'Servicios Escolares',
    'Número de control del estudiante e identificación vigente.',
    NULL
  ),
  (
    'doc-cbtis37-certificado',
    'prep-cbtis-37',
    'certificado',
    'Para obtener tu certificado del CBTIS 37, solicita la validación en Control Escolar o descárgalo en formato PDF desde el portal de egresados cuando esté liberado.',
    'Control Escolar',
    'Historial académico concluido y comprobante de no adeudo.',
    NULL
  )
ON CONFLICT (preparatoria_id, tipo_documento_id) DO NOTHING;

INSERT INTO conocimiento.preparatoria_tramite (
  id, preparatoria_id, nombre, descripcion, orden
) VALUES
  (
    'tram-cobach1-01',
    'prep-cobach-obregon-1',
    'Solicitud de constancia sellada en ventanilla',
    'Acudir a la ventanilla del edificio frente a la explanada con matrícula vigente para solicitar el documento sellado.',
    1
  ),
  (
    'tram-cecyte-01',
    'prep-cecyte-esperanza',
    'Validación de documentos en servicios escolares',
    'Presentarse en el módulo de servicios escolares del plantel para solicitar constancia de calificaciones o sello institucional.',
    1
  ),
  (
    'tram-cbtis37-01',
    'prep-cbtis-37',
    'Revisión de liberación de certificado',
    'Verificar en Control Escolar la fecha de emisión y requisitos para recoger o descargar el certificado de bachillerato.',
    1
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO conocimiento.faq_categoria (id, nombre, orden) VALUES
  ('cat-documentos', 'Sobre los documentos', 1),
  ('cat-proceso', 'Sobre el proceso', 2)
ON CONFLICT (id) DO NOTHING;

INSERT INTO conocimiento.faq_pregunta (
  id, categoria_id, pregunta, respuesta, alcance, programa_o_proceso, llave_hu8, mensaje_hu8_id, orden
) VALUES
  (
    'faq-001',
    'cat-documentos',
    '¿Dónde entrego mi certificado?',
    'El certificado de preparatoria debe entregarse en el módulo de Registro Escolar. En Ciudad Obregón, Registro Escolar se ubica en Campus Náinari, justo en frente de la explanada.',
    'GENERAL',
    NULL,
    'FAQ: ¿Dónde entrego mi certificado?',
    'res-001',
    1
  ),
  (
    'faq-002',
    'cat-documentos',
    '¿Cuál es la fecha límite para entregar todos mis documentos?',
    'Para el periodo Agosto-Diciembre 2027, tienes como límite el 31 de julio para entregar todos tus documentos. Ten en cuenta que Registro Escolar debe revisar la validez de tus documentos.',
    'GENERAL',
    NULL,
    'FAQ: ¿Cuál es la fecha límite para entregar todos mis documentos?',
    'res-004',
    2
  ),
  (
    'faq-003',
    'cat-documentos',
    '¿Qué pasa si entrego mis documentos fuera de la fecha límite?',
    'Si entregas tus documentos fuera de la fecha límite, tu solicitud podría no ser considerada para el periodo de admisión en curso. Te recomendamos contactar a Registro Escolar lo antes posible.',
    'GENERAL',
    NULL,
    'FAQ: ¿Qué pasa si entrego mis documentos fuera de la fecha límite?',
    'res-006',
    3
  ),
  (
    'faq-004',
    'cat-proceso',
    '¿Dónde puedo consultar los requisitos para ser aceptado por la carrera que seleccioné?',
    'Para saber la puntuación requerida para ser aceptado por la carrera que seleccionaste, debes ingresar a la página oficial de la institución y entrar a la sección de Oferta Educativa.',
    'GENERAL',
    NULL,
    'FAQ: ¿Dónde puedo consultar los requisitos para ser aceptado por la carrera que seleccioné?',
    'res-003',
    1
  ),
  (
    'faq-005',
    'cat-proceso',
    '¿Puedo cambiar de carrera después de haber solicitado mi admisión?',
    'Sí, puedes solicitar un cambio de carrera mientras el periodo de admisión siga abierto. Debes comunicarte con un colaborador para realizar el trámite correspondiente.',
    'GENERAL',
    NULL,
    'FAQ: ¿Puedo cambiar de carrera después de haber solicitado mi admisión?',
    'res-007',
    2
  ),
  (
    'faq-006',
    'cat-proceso',
    '¿Cómo sé si mi solicitud fue aceptada?',
    'Recibirás una notificación por este medio y por correo electrónico en cuanto Registro Escolar concluya la validación de tu solicitud.',
    'GENERAL',
    NULL,
    'FAQ: ¿Cómo sé si mi solicitud fue aceptada?',
    'res-009',
    3
  ),
  (
    'faq-007',
    'cat-proceso',
    '¿Puedo hablar con una persona en lugar del asistente automático?',
    'Claro, puedes solicitar hablar con una persona en cualquier momento dentro del horario de atención y un colaborador continuará la conversación contigo.',
    'GENERAL',
    NULL,
    'FAQ: ¿Puedo hablar con una persona en lugar del asistente automático?',
    'res-010',
    4
  ),
  (
    'faq-008',
    'cat-proceso',
    '¿Dónde consulto los criterios de ingreso específicos para Ingeniería en Software?',
    'Los criterios específicos de ingreso y el plan de estudios de Ingeniería en Software se consultan en la sección de Oferta Educativa del portal oficial de ITSON.',
    'ESPECIFICO',
    'Ingeniería en Software',
    NULL,
    NULL,
    5
  )
ON CONFLICT (id) DO NOTHING;
