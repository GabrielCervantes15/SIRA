-- EQ-174: pruebas contra PostgreSQL real, no contra mocks.
-- Ejecutar despues de aplicar las migraciones en una base desechable.
BEGIN;
DO $$
DECLARE
  cct_existente varchar(10);
  cat_existente varchar(60);
BEGIN
  IF (SELECT count(*) FROM aspirantes.aspirantes) < 6 THEN
    RAISE EXCEPTION 'Faltan aspirantes semilla';
  END IF;
  IF (SELECT count(*) FROM conocimiento.preparatoria) < 12 THEN
    RAISE EXCEPTION 'Faltan preparatorias semilla';
  END IF;
  IF (SELECT count(*) FROM conocimiento.faq_pregunta) < 7 THEN
    RAISE EXCEPTION 'Faltan FAQ semilla';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM mensajes.catalogo_mensaje WHERE categoria = 'ENVIO') THEN
    RAISE EXCEPTION 'Falta catalogo HU8';
  END IF;
  IF to_regclass('mensajeria.mensaje') IS NULL OR to_regclass('alertas.alerta') IS NULL
     OR to_regclass('disparo.envio') IS NULL THEN
    RAISE EXCEPTION 'Faltan tablas HU4, HU5 o HU1';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='aspirantes' AND table_name='aspirantes' AND column_name='fecha_ultima_notificacion') THEN
    RAISE EXCEPTION 'Falta columna HU1';
  END IF;
  INSERT INTO conocimiento.preparatoria(id, alias, nombre_completo) VALUES
    ('qa174-a', 'QA174 A', 'Plantel de prueba A'),
    ('qa174-b', 'QA174 B', 'Plantel de prueba B');
  SELECT cct INTO STRICT cct_existente FROM conocimiento.preparatoria WHERE cct IS NOT NULL LIMIT 1;
  BEGIN
    INSERT INTO conocimiento.preparatoria(id, alias, nombre_completo, cct)
      VALUES ('qa174-c', 'QA174 C', 'Plantel duplicado', cct_existente);
    RAISE EXCEPTION 'La base permitio una CCT duplicada';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  SELECT categoria_id INTO STRICT cat_existente FROM conocimiento.faq_pregunta LIMIT 1;
  BEGIN
    DELETE FROM conocimiento.faq_categoria WHERE id = cat_existente;
    RAISE EXCEPTION 'La base permitio eliminar una categoria con preguntas';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO conocimiento.faq_pregunta(id,categoria_id,pregunta,respuesta,alcance)
      VALUES ('qa174-faq',cat_existente,'Pregunta sintetica','Respuesta sintetica','ESPECIFICO');
    RAISE EXCEPTION 'La base permitio alcance especifico sin programa';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
ROLLBACK;
SELECT 'EQ-174: restricciones SQL verificadas' AS resultado;
