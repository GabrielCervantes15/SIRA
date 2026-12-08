#!/usr/bin/env bash
# Ejecutar exclusivamente contra un contenedor PostgreSQL de pruebas desechable.
set -euo pipefail
cd "$(dirname "$0")/.."
container="${1:?Indica el ID o nombre del contenedor PostgreSQL de prueba}"
db=sira_test_db
user=sira_test_user
# El contenedor debe usar la base y usuario dedicados de CI. Nunca usar produccion.
psql_test() { docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U "$user" -d "$db" "$@"; }
# Exige base vacia para evitar modificar instalaciones existentes.
schemas="$(psql_test -Atc "SELECT count(*) FROM information_schema.schemata WHERE schema_name IN ('usuarios','aspirantes','alertas','conocimiento','mensajes','mensajeria','disparo')")"
if [[ "$schemas" != 0 ]]; then
  echo 'ERROR: se requiere una base de pruebas nueva, sin esquemas SIRA.' >&2
  exit 1
fi
apply() { echo "Aplicando $1"; psql_test < "$1"; }
apply docker/postgres/init-schemas.sql
# Orden lexicografico: ambas migraciones 11 tienen nombres distintos y se ejecutan.
export LC_ALL=C
for migration in docker/postgres/migrations/*.sql; do
  apply "$migration"
done
apply datos-semilla/02_aspirantes_semilla.sql
apply datos-semilla/05_catalogo_mensajes_semilla.sql
apply test/helpers/eq174-postgres-smoke.sql
echo 'EQ-174: migraciones, semillas y smoke SQL aprobados.'
