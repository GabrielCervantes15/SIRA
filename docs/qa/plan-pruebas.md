# Plan de pruebas — SIRA

**Tarea:** EQ-173 · QA-1 — Actualizar plan de pruebas y matriz de trazabilidad de las 11 historias
**Proyecto:** SIRA — CRM de Seguimiento de Aspirantes
**Sprint:** EQ Sprint 3
**Corte de fuentes:** `Jira(20261204-023218).csv` y `SIRA(20261204-023306).zip`
**Responsable del ticket:** Nomar Alberto Limón Quintero
**Estado en Jira al corte:** En curso

## 1. Objetivo

Establecer el enfoque, niveles, entorno, datos, criterios de entrada/salida y evidencias necesarios para verificar SIRA. Este plan acompaña a `docs/qa/matriz-trazabilidad.md`, que relaciona las 11 historias con criterios/reglas, casos de prueba, archivos de evidencia y tareas de Jira.

La cifra de 11 historias considera HU6A y HU6B como partes de una sola HU6. HU7 y HU11 se mantienen en la matriz por trazabilidad, aunque son opcionales en el Sprint 3.

## 2. Alcance

### 2.1 Núcleo

- HU1 — Disparo de mensajes automáticos.
- HU2 — Monitoreo y filtrado de aspirantes.
- HU3 — Consulta del expediente y trazabilidad.
- HU4 — Centro de mensajería híbrida y transición IA-humano.
- HU5 — Alertas y notificaciones de inactividad.
- HU6 — Registro, distribución, inactivación y transferencia de colaboradores.
- HU8 — Consulta de mensajes predefinidos.
- HU9 — Configuración de mensajes y jornada.
- HU10 — Preparatorias y preguntas frecuentes.

### 2.2 Opcionales

- HU7 — Baja con período y reactivación.
- HU11 — Métricas y desempeño.

Las historias opcionales se documentan para no perder trazabilidad, pero su implementación/pruebas no se consideran requisito de salida del núcleo mientras Jira mantenga esa clasificación.

### 2.3 Fuera del alcance de esta revisión

- Certificar el despliegue de producción.
- Afirmar que Meta Cloud API o Active Directory real están integrados y validados.
- Afirmar aceptación del PO cuando no existe acta o registro verificable.
- Inventar umbrales de rendimiento o criterios funcionales que no aparezcan en Jira o en los documentos del equipo.
- Convertir propuestas operativas del equipo en acuerdos del PO.

## 3. Fuentes de prueba y jerarquía

| Fuente | Uso dentro del plan | Consideración |
|---|---|---|
| Exportación Jira | Historias, tareas, responsables, estados y alcance | El estado de una tarea no sustituye la evidencia de ejecución |
| `docs/decisiones/HU1-reglas-lote-envio.md` | Reglas HU1 | Declara aprobación PO |
| `docs/decisiones/HU8-catalogo-mensajes.md` | Catálogo, reglas, roles y ventana WhatsApp | Declara definición cerrada con PO |
| `docs/decisiones/HU9-configuracion-parametros.md` | Jornada, zona horaria y contadores | Declara aprobación PO |
| `docs/decisiones/EQ-121_BASE-12_refinamiento_sprint3.md` | Escenarios propuestos y riesgos de HU4/HU5/HU10 | Refinamiento del equipo; no sustituye aprobación |
| `docs/decisiones/EQ-127_HU4-1_definicion_funcional.md` | Estados y criterios HU4 | Registro de validación PO pendiente |
| `docs/EQ-146_Definicion_funcional.md` | Criterios HU10 | Línea base operativa del equipo; PO no disponible |
| `docs/EQ-161_HU5-1_definicion_funcional.md` | Criterios HU5 | Propuestas operativas del equipo; no aprobadas por PO |
| `docs/qa/HU1-aceptacion-po.md` | Guion de demostración HU1 | Casillas y acta no completadas en el ZIP recibido |
| Código y `test/` | Evidencia técnica de lo implementado | No reemplaza criterios aprobados ni aceptación manual |

Cuando una regla no tenga un criterio de aceptación consolidado en el repositorio, se identificará como derivada de Jira/código o pendiente de definición. No se completará con supuestos silenciosos.

## 4. Estrategia de pruebas

### 4.1 Pruebas unitarias (U)

Verificar reglas de dominio y funciones aisladas:
- Validaciones de entradas, campos obligatorios, límites y normalización.
- Reglas de elegibilidad, semáforo, prioridad y orden.
- Idempotencia, deduplicación y transiciones de estado.
- Sustitución de variables y construcción de mensajes.
- Cálculo de tiempos con reloj controlado.

### 4.2 Pruebas de integración (I)

Verificar contratos entre módulos y adaptadores:
- Monitoreo, expediente, historial y conversación.
- HU1 con HU8 y HU9.
- HU4 con WhatsApp, HU9 y HU10.
- HU5 con eventos HU4, cambios de Registro Escolar y reasignación HU6.
- HU10 con HU8 y Monitoreo.
- Persistencia, transacciones, rollback, eventos y correo.
- Adaptadores simulados para proveedores externos.

### 4.3 Pruebas E2E

Ejecutar recorridos completos de usuario:
1. Inicio de sesión → lista de aspirantes → expediente → historial.
2. Selección de aspirantes → vista previa HU1 → envío simulado → historial/resultado.
3. Registro de colaborador → campus/carreras → propuesta → confirmación → notificación.
4. Mensaje entrante simulado → conversación → solicitud humana → toma por colaborador → devolución a IA.
5. Mensaje sin coincidencia FAQ → contingencia → alerta → atención del colaborador.
6. Administración de preparatoria/FAQ → consulta HU8 → respuesta del bot cuando HU4/HU10 estén integrados.
7. Panel de alertas → chat/expediente → atención o descarte cuando HU5 esté implementada.

Los recorridos de Sprint 3 que todavía no tienen implementación no se registran como ejecutados.

### 4.4 Seguridad (S)

- Sesión ausente: respuesta 401.
- Rol autenticado sin permiso: 403.
- Recurso inexistente: 404, cuando aplique.
- Aislamiento de cartera y campus en REST y SSE.
- Validación del lado servidor, no solo en frontend.
- Rechazo de IDs, cuerpos, tipos y rangos inválidos.
- Prevención de inyección y XSS; contenido de mensajes se trata como texto no confiable.
- No registrar tokens, contraseñas ni datos personales innecesarios.
- No permitir que una reentrega de evento produzca efectos duplicados.

### 4.5 Rendimiento (PERF)

- Medir lista de aspirantes, filtros, orden y paginación con volumen representativo.
- Medir consultas de expediente/historial y conteo por preparatoria.
- Medir detección programada de inactividad para miles de aspirantes.
- Medir SSE y actualización de alertas cuando exista la implementación.
- Registrar volumen de datos, concurrencia, equipo, tiempo de respuesta y percentiles.

**No se fija un umbral numérico no aprobado.** Antes de declarar aprobado el rendimiento, el equipo/PO debe acordar el objetivo cuantitativo y documentarlo. La prueba de rendimiento con miles de aspirantes de HU2 sigue pendiente de evidencia específica.

### 4.6 Usabilidad (USA) y pruebas manuales (M)

- Contrastar pantallas con los diseños Figma vigentes.
- Verificar estados de carga, error, vacío, confirmación y bloqueo.
- Confirmar que los textos indiquen claramente qué ocurrió y qué puede hacer el usuario.
- Validar navegación y comprensión con una o dos personas usuarias reales, según EQ-22/EQ-175.
- Registrar persona/rol, tarea, observación, resultado y evidencia visual, sin recopilar datos personales innecesarios.
- Realizar demostraciones con el PO cuando exista disponibilidad; guardar fecha, participantes, decisión y cambios solicitados.

## 5. Entorno de pruebas

### 5.1 Ejecución local comprobada en esta revisión

| Elemento | Valor observado |
|---|---|
| Sistema de ejecución | Entorno local de la copia ZIP recibida |
| Node.js | v22.16.0 |
| npm | 10.9.2 |
| Runner | `node:test` |
| Dependencias npm instaladas | No requeridas para la suite local observada (`node_modules` no estaba presente) |
| Suite | 480 pruebas aprobadas, 0 fallidas, 0 omitidas |
| Lint | 177 archivos JavaScript verificados, sin errores |

### 5.2 Entorno definido por el proyecto

- Node.js 20.x y 22.x en GitHub Actions.
- PostgreSQL 16.
- RabbitMQ 3.13.
- Docker Compose para backend y servicios.
- Adaptador de autenticación simulado.
- Adaptador de Registro Escolar simulado.
- SMTP de pruebas/Mailpit para correo en desarrollo.
- Simulador de WhatsApp y pruebas controladas para no enviar mensajes reales por accidente.
- Zona horaria institucional: `America/Hermosillo`.

El workflow `.github/workflows/ci.yml` declara `npm run lint`, `npm test`, demos con datos semilla, validación de Compose y builds Docker para Node 20/22. La existencia del workflow no significa que se haya ejecutado en esta revisión.

### 5.3 Precaución sobre contenedores y persistencia

`docker-compose.test.yml` define PostgreSQL 16 y RabbitMQ 3.13, pero el ZIP recibido monta en el servicio de prueba el esquema inicial, la migración 01 y la semilla 02. No se debe asumir que ese Compose prueba automáticamente todas las migraciones más recientes de HU8/HU9/HU10.

Las pruebas locales de adaptadores o repositorios simulados tampoco equivalen a ejecutar todos los casos contra una instancia PostgreSQL real.

## 6. Datos de prueba

1. Utilizar datos semilla y fixtures sintéticos del repositorio.
2. Mantener identificadores de prueba estables para reproducibilidad.
3. Preparar al menos dos colaboradores con carteras diferentes y, cuando aplique, campus distintos.
4. Preparar aspirantes con estados, semáforos, carreras, preparatorias y fechas controladas.
5. Preparar conversaciones con entradas, salidas, estados de entrega y ciclos diferentes.
6. Preparar alertas por solicitud humana, contingencia e inactividad cuando HU5 esté implementada.
7. Utilizar relojes inyectables o fechas controladas para fronteras de 24 h, 48 h, 7 días y jornada.
8. Simular fallos temporales/permanentes de WhatsApp y SMTP.
9. No utilizar números reales ni enviar comunicaciones reales salvo una prueba controlada y autorizada a un número de prueba registrado en Meta.
10. No incluir credenciales, tokens ni información real de aspirantes en archivos de evidencia o capturas.

## 7. Procedimiento de ejecución

### 7.1 Validación local de código

Desde la raíz del repositorio:

```bash
npm run lint
npm test
```

### 7.2 Demos con datos semilla

```bash
npm run demo:registro-escolar
npm run demo:autenticacion
```

### 7.3 Validación de Docker/Compose

Con Docker disponible y un `.env` creado desde `.env.example`:

```bash
cp .env.example .env
docker compose config
docker compose -f docker-compose.test.yml config
docker build --target development -t sira-crm-backend:dev .
docker build --target test -t sira-crm-backend:test .
docker build --target production -t sira-crm-backend:prod .
```

### 7.4 Validación manual

- Seguir el guion correspondiente a cada HU.
- Capturar evidencia sin datos sensibles.
- Registrar resultado por caso: Aprobado, Fallido, Bloqueado o No ejecutado.
- Crear/relacionar defecto Jira cuando el resultado sea Fallido.
- Registrar versión/commit, entorno, fecha, ejecutor y evidencia.
- No marcar aceptación del PO sin su registro verificable.

## 8. Criterios de entrada

Una prueba puede comenzar cuando:
- La historia y sus tareas relacionadas tienen alcance identificable.
- Los criterios de aceptación están disponibles o la regla se etiqueta expresamente como propuesta/derivada.
- El código correspondiente está integrado en la rama de prueba.
- El entorno y los datos semilla necesarios están disponibles.
- Se conoce el rol y la cartera/campus de cada usuario de prueba.
- Los adaptadores externos están configurados en modo simulado, salvo prueba externa autorizada.
- La matriz identifica el caso y la evidencia que se espera producir.

Para HU4, HU5 y HU10, la ejecución de aceptación funcional debe conservar la advertencia sobre validación PO pendiente. EQ-161 no debe presentarse como acuerdo del PO.

## 9. Criterios de salida

Una historia del núcleo podrá declararse probada cuando:
1. Los casos críticos y de seguridad aplicables tengan resultado registrado.
2. Las pruebas automatizadas relacionadas pasen en el entorno objetivo.
3. No existan defectos críticos/altos abiertos que comprometan datos, cartera, autorización o integridad de envíos.
4. Los flujos de error, vacío, reintento y recuperación relevantes estén cubiertos.
5. La matriz tenga evidencia verificable y no solo una marca de estado.
6. Las pruebas manuales requeridas estén registradas.
7. La aceptación del PO, cuando corresponda, tenga fecha, participantes, resultado y observaciones.

La ausencia de una prueba, una aceptación o una validación externa se registra como pendiente; no se convierte en aprobado por inferencia.

## 10. Línea base ejecutada sobre el ZIP recibido

| Validación | Resultado observado | Interpretación |
|---|---|---|
| `npm test` | 480 aprobadas · 0 fallidas · 0 omitidas | Suite local actual aprobada en Node 22.16.0 |
| `npm run lint` | 177 archivos JS · sin errores | Validación local de sintaxis/consistencia aprobada |
| Node 20.x | No ejecutado en esta revisión | Está configurado en CI; pendiente de evidencia de ejecución |
| Demos de semilla | No ejecutadas en esta revisión | Comandos disponibles en `package.json`/CI |
| Docker Compose config/build | No ejecutado en esta revisión | Workflow lo contempla; pendiente de evidencia |
| Cloud API real | No ejecutada en esta revisión | La suite usa simulación/modo de prueba |
| Aceptación PO HU1 | Acta/casillas sin completar en `HU1-aceptacion-po.md` | No acreditada en el artefacto recibido |
| Aceptación PO HU4 | EQ-127 deja el registro pendiente | No acreditada |
| Aceptación PO HU5 | EQ-161 declara propuestas del equipo, no acuerdos PO | No acreditada |
| Aceptación PO HU10 | EQ-146 indica validación PO no disponible | No acreditada |

**Resultado de línea base:** el repositorio actualizado conserva una suite automatizada verde de 480 pruebas y lint limpio en 177 archivos. Esta evidencia corresponde a la ejecución local descrita; no certifica CI, contenedores, servicios externos ni aceptación funcional de las historias pendientes.

## 11. Riesgos y dependencias de prueba

| Riesgo | Impacto | Tratamiento |
|---|---|---|
| HU4 sin suite propia aún | Alto: estados, webhook, SSE y control IA-humano no están cubiertos por pruebas específicas | Implementar EQ-144/EQ-145 y reutilizar pruebas base solo donde el contrato coincida |
| HU5 sin suite propia aún | Alto: deduplicación, inactividad y cartera pueden generar alertas incorrectas | Implementar EQ-171/EQ-172 con reloj controlado y casos de aislamiento |
| HU10 parcialmente implementada | Alto: FAQ, generación HU8, logo, trámites y bot no tienen cobertura completa | Completar EQ-152–160 y añadir pruebas por contrato |
| Criterios HU2/HU3/HU6 dispersos | Medio: difícil demostrar cobertura formal si solo se consulta el desglose | Mantener casos derivados identificados y localizar/adjuntar las decisiones aprobadas |
| HU7 se solapa con HU6B | Medio: riesgo de duplicar alcance o declarar reactivación terminada | Cerrar primero EQ-178 y separar baja ya cubierta de reactivación pendiente |
| HU11 carece de fórmulas/cupo definidos | Alto: no hay oráculo para validar resultados | No crear pruebas de aceptación hasta completar EQ-184 |
| Dependencias externas simuladas | Alto: la suite no acredita proveedor real | Prueba controlada separada, autorizada y con evidencia |
| Validación PO pendiente en Sprint 3 | Alto: las propuestas del equipo pueden diferir de aceptación final | Registrar expresamente quién validó y qué fue aprobado |
| Credenciales de demostración en documentación | Medio/alto: `docs/qa/HU1-aceptacion-po.md` contiene valores de acceso escritos en el guion | Sustituirlos por variables/placeholders antes de compartir el documento; si son credenciales activas, rotarlas. No se copian ni reproducen en esta matriz |
| Compose de prueba con migraciones parciales | Medio/alto: el contenedor puede no representar el esquema completo | Actualizar y validar montaje de migraciones antes de certificar integración PostgreSQL |

## 12. Entregables y mantenimiento

- `docs/qa/plan-pruebas.md`: estrategia, alcance, entorno, procedimiento, criterios y línea base.
- `docs/qa/matriz-trazabilidad.md`: relación de las 11 historias con criterios/reglas, casos, evidencia y Jira.
- `docs/qa/HU1-aceptacion-po.md`: se conserva como guion específico de demostración HU1; no se sustituye por este plan.
- Evidencias futuras: reportes de CI, capturas, actas PO, registros de defectos y resultados de pruebas no funcionales.

Actualizar la matriz al cerrar EQ-144/EQ-145, EQ-159/EQ-160, EQ-171/EQ-172 y las tareas de prueba opcionales que el equipo decida ejecutar.

---

**Criterio de cierre de EQ-173:** los dos documentos deben estar versionados en `docs/qa/`, revisados contra el Jira y repositorio vigentes, con cobertura de las 11 historias y con las limitaciones/pendientes visibles. EQ-173 no implementa pruebas nuevas ni declara aceptadas historias cuya validación todavía no esté documentada.
