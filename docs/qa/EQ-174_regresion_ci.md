# EQ-174 · QA-2 — Regresión completa automatizada en CI

Corte: 8 de diciembre de 2026. Base: `99dd21a` (main). Jira: EQ Sprint 3.

## Diagnóstico y corrección

`npm test` inicial: 560 pruebas, 548 aprobadas, 12 fallidas (EQ-148: 2; EQ-149: 6; EQ-152: 4). El diff `ac86eae^..ac86eae` muestra que EQ-131 retiró rutas, casos de uso FAQ, conteo de preparatorias y ensamblaje de Conocimiento. Se recuperan las partes previamente integradas, conservando `buscarPorTelefono`, el módulo de mensajería y la suscripción al webhook. No se modifican ni se omiten pruebas existentes. Tras restaurar: 560/560 aprobadas.

## Recorridos nuevos

| Caso | Flujo | Verificación | Resultado local |
|---|---|---|---|
| R1 | Login colaborador → lista → catálogo HU8 → vista previa → envío simulado → historial HU3 → espera HU9 → acceso ajeno → logout | HTTP real, contador e historial por aspirante, no altera actividad académica, espera de 48 h, 403 cartera ajena y 401 sin sesión | Aprobado |
| R2 | Login admin y colaborador → alta preparatoria y FAQ → filtros de monitoreo → webhook firmado → reentrega → consulta FAQ/HU8 | 201, catálogo compartido, 403, rechazo firma inválida, evento con aspirante correcto, mismo ID de mensaje ante reentrega, FAQ conserva integridad | Aprobado |

Los recorridos están en `test/eq174-regresion-e2e.test.js`; se ejecutan en el servidor HTTP real local con datos semilla, bus/repositorios en memoria y adaptadores explícitamente simulados. No prueban UI de navegador, proveedores reales ni la totalidad de HU4/HU5/HU10. HU6 y el modelo HU5 se siguen comprobando con la suite existente; HU7/HU11 opcionales no se declaran aceptados.

## Evidencia local

Node v22.16.0, Linux. Ejecución de la copia del ZIP con los cambios de este paquete (sin push ni CI remoto).

| Comando | Resultado |
|---|---|
| `npm test` antes | 548/560, 12 fallidas |
| `npm test` con restauración HU10 | 560/560 |
| `node --test test/eq174-regresion-e2e.test.js` | 2/2 |
| `npm test` final | 562/562, 0 fallidas, 0 omitidas |
| `npm run lint` | 203 archivos, 0 errores |
| `npm run demo:registro-escolar` | Código de salida 0 |
| `npm run demo:autenticacion` | Código de salida 0 |
| `bash -n scripts/eq174-postgres.sh` | Sintaxis aprobada |
| PostgreSQL 16, Docker/Compose, Node 20 y Actions | Pendientes de ejecución en entorno objetivo |

## CI y ejecución local (PowerShell)

Desde la raíz, con Node 20 o 22 y sin credenciales de producción:

```powershell
$env:WHATSAPP_MOCK_ENABLED = 'true'
npm run lint
node --test test/eq174-regresion-e2e.test.js
npm test
```

El workflow existente conserva la matriz Node 20/22 y los builds de Docker. Añade evidencia TAP/lint por versión (también si falla) y un job PostgreSQL 16 aislado, que aplica init, todas las migraciones versionadas y semillas SQL. El smoke verifica tablas, semillas y restricciones de CCT/FAQ; falla ante errores SQL. Los jobs deben quedar verdes, no se usa `continue-on-error`. Los artefactos quedan en Actions durante 14 días.

Para probar el smoke desde PowerShell con Docker Desktop (usar un contenedor nuevo; no ejecutar en la base del proyecto):

```powershell
docker run -d --name sira-eq174-pg -e POSTGRES_DB=sira_test_db -e POSTGRES_USER=sira_test_user -e POSTGRES_PASSWORD=sira_test_password postgres:16-alpine
docker exec sira-eq174-pg pg_isready -U sira_test_user -d sira_test_db
# Repetir pg_isready hasta que acepte conexiones. En Git Bash o WSL con Docker habilitado, desde la raíz:
bash scripts/eq174-postgres.sh sira-eq174-pg
# Al concluir, eliminar únicamente ese contenedor desechable:
docker rm -f sira-eq174-pg
```

La base de pruebas debe estar vacía. Para repetir, crear otro contenedor nuevo. No usar `docker compose down -v` sobre el entorno de desarrollo. PostgreSQL smoke no acredita la integración HTTP con repositorios PostgreSQL ni RabbitMQ. Las migraciones 06/10 son condicionales si existe `usuarios.usuario`; en un esquema limpio no se acredita esa tabla ni su persistencia. No se modifica el Compose de desarrollo/test.

## Hallazgos pendientes y cierre

- El consumidor EQ-131 deduplica el almacenamiento por ID WhatsApp pero vuelve a publicar `mensajeria.respuesta_recibida` al reentregarse. R2 acredita el mismo ID de mensaje, no la ausencia de eventos duplicados. Coordinar con responsables HU4/HU5 para idempotencia de efectos posteriores.
- HU4/HU5/HU10 tienen tickets de desarrollo y aceptación pendientes; no se han simulado como aprobados los criterios ausentes.
- No se acreditan aceptación PO, seguridad exhaustiva, rendimiento, usabilidad ni ejecución remota de Actions. Corresponden a tickets/validaciones separados.
- Cerrar EQ-174 después de comprobar CI Node 20/22, PostgreSQL y Docker en la rama/PR, adjuntar evidencia y obtener revisión por par. Repetir regresión tras integrar cambios posteriores.
