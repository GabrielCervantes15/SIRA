# EQ-178 — HU7-1: Análisis de alcance de HU6B y brechas de HU7

**Proyecto:** SIRA  
**Sprint:** 3  
**Historia padre:** HU7 — Baja con período y reactivación  
**Ticket:** EQ-178 — HU7-1: Confirmar qué cubrió HU6B y qué falta de HU7  
**Estimación:** 1 punto  
**Responsable en Jira:** Nomar Alberto Limón Quintero  
**Alcance en Jira:** Opcional  
**Estado del ticket en la exportación revisada:** Tareas por hacer  
**Estado de este documento:** Análisis de repositorio y línea base operativa del equipo  
**Validación del PO:** No realizada para las decisiones nuevas de HU7 documentadas aquí.

> **Nota de trazabilidad:** EQ-178 solicita confirmar con el PO qué cubrió HU6B y qué falta de HU7. El PO ya no está disponible. Por ello, este documento combina evidencia verificable de Jira y del repositorio con seis decisiones seleccionadas por el responsable del análisis para permitir la continuidad del equipo. Estas seis decisiones se registran como **línea base operativa del equipo**, no como recuerdos confirmados ni como acuerdos aprobados por el PO.

---

## 1. Objetivo

Identificar qué funcionalidad de HU6B ya fue implementada, qué capacidades de baja ya existen en el repositorio y qué brechas permanecen para completar HU7.

El análisis tiene cuatro propósitos:

1. Evitar duplicar la baja temporal o indefinida que ya está parcialmente implementada.
2. Separar la inactivación de un colaborador de la reactivación de un aspirante de HU1.
3. Establecer una línea base operativa para la reactivación manual y automática de colaboradores.
4. Entregar a Gabriel y Leonel las dependencias y decisiones técnicas que deben resolver antes o durante la implementación.

Este documento corresponde al alcance de análisis de EQ-178. No implementa endpoints, migraciones, tareas programadas, correos ni cambios de interfaz.

## 2. Fuentes revisadas

### 2.1 Jira

Se revisó la exportación de Jira adjunta al proyecto. Los tickets relevantes son:

| Ticket | Descripción | Estado en la exportación | Responsable | Puntos |
|---|---|---|---|---:|
| EQ-5 | HU6B — Inactivación con reasignación y casos especiales | Finalizada | — | — |
| EQ-69 | HU6-10 — Marcar inactivo, bloquear si es único activo y reasignar equitativamente | Finalizada | Sebastián Bórquez Huerta | — |
| EQ-70 | HU6-11 — Transferencia manual de casos especiales con bitácora | Finalizada | Gabriel Cervantes Trujillo | — |
| EQ-71 | HU6-12 — Listado de colaboradores por campus, estado, carreras y carga | Finalizada | Sebastián Bórquez Huerta | — |
| EQ-72 | HU6-18 — Interfaz para marcar inactivo y revisar reasignación | Finalizada | Leonel Carballo | — |
| EQ-73 | HU6-19 — Casos especiales y transferencia manual en interfaz | Finalizada | Leonel Carballo | — |
| EQ-178 | HU7-1 — Confirmar qué cubrió HU6B y qué falta de HU7 | Tareas por hacer | Nomar Alberto Limón Quintero | 1 |
| EQ-179 | HU7-2 — Modelo y servicio de baja con período o indefinida y bitácora | Tareas por hacer | Leonel Carballo | 3 |
| EQ-180 | HU7-3 — Reactivación manual y automática con redistribución | Tareas por hacer | Gabriel Cervantes Trujillo | 5 |
| EQ-181 | HU7-4 — Correos de aviso del reajuste | Tareas por hacer | Gabriel Cervantes Trujillo | 2 |
| EQ-182 | HU7-5 — Frontend de período o indefinido y botón reactivar | Tareas por hacer | Leonel Carballo | 3 |
| EQ-183 | HU7-6 — Pruebas unitarias, de integración y E2E de HU7 | Tareas por hacer | Leonel Carballo | 3 |

EQ-178 y HU7 aparecen clasificados como alcance opcional en la exportación. La documentación no cambia esa clasificación.

### 2.2 Repositorio

Se revisó el ZIP más reciente de SIRA compartido para este análisis. Entre los archivos inspeccionados se encuentran:

- `docker/postgres/migrations/10_baja_colaboradores.sql`
- `src/modulos/colaboradores/aplicacion/confirmar-baja.caso-uso.js`
- `src/modulos/colaboradores/aplicacion/plan-baja.js`
- `src/modulos/colaboradores/aplicacion/previsualizar-baja.caso-uso.js`
- `src/modulos/colaboradores/dominio/validaciones-baja.js`
- `src/modulos/colaboradores/infraestructura/repositorio-colaboradores-postgres.js`
- `src/modulos/colaboradores/infraestructura/repositorio-colaboradores-memoria.js`
- `src/modulos/colaboradores/infraestructura/controlador-colaboradores.js`
- `src/modulos/colaboradores/rutas.js`
- `src/modulos/colaboradores/eventos.js`
- `src/modulos/distribucion-carreras/reasignacion-baja.js`
- `src/modulos/notificaciones/consumidor-baja.js`
- `frontend/colaboradores/baja.js`
- `frontend/colaboradores/listado-colaboradores.js`
- `frontend/colaboradores/listado.js`
- `frontend/colaboradores/registro.js`
- `frontend/colaboradores/validaciones.js`
- `docs/modelado/modelo-de-datos.md`
- `docs/contratos/colaboradores.md`
- `test/hu6-baja-colaborador.test.js`
- `test/hu6-inactivar-colaborador.test.js`
- `test/reasignacion-baja.test.js`
- `test/hu6-21-integracion.test.js`

---

## 3. Qué cubrió HU6B

La descripción de EQ-5 corresponde a la inactivación de colaboradores con reasignación de cartera y transferencia manual de casos especiales. Sus cinco subtareas EQ-69 a EQ-73 aparecen finalizadas en Jira y cuentan con evidencia identificable en el repositorio.

| Ticket | Alcance | Evidencia revisada |
|---|---|---|
| EQ-69 | Inactivar colaborador, bloquear si es el único activo que cubre el campus y reasignar cartera | `confirmar-baja.caso-uso.js`, `plan-baja.js`, `reasignacion-baja.js` y pruebas de baja |
| EQ-70 | Transferencia manual de casos especiales con bitácora | Rutas, controlador, repositorio y contrato de colaboradores |
| EQ-71 | Listado de colaboradores por campus, estado, carreras y carga | Caso de uso de listado y frontend del listado |
| EQ-72 | Interfaz para marcar inactivo y revisar reasignación | `frontend/colaboradores/baja.js` y `frontend/colaboradores/registro.js` |
| EQ-73 | Casos especiales y transferencia manual en interfaz | `frontend/colaboradores/listado-colaboradores.js` y flujo de transferencias |

### 3.1 Reglas de inactivación y reasignación existentes

El flujo actual de baja:

1. Identifica al colaborador activo que se desea inactivar.
2. Construye una vista previa de la distribución.
3. Recalcula la reasignación con el estado actual antes de confirmar; no confía en la distribución recibida desde el cliente.
4. Reparte unidades de cartera por campus y carrera entre colaboradores activos elegibles.
5. Bloquea la operación si una unidad no tiene colaborador de relevo (`409 SIN_COLABORADOR_RELEVO`).
6. Dentro de una transacción, reasigna la cartera, marca al colaborador como inactivo, registra transferencias y actualiza las carreras de los receptores.
7. Si ocurre un error, intenta compensar la transferencia.
8. Publica `colaboradores.baja.confirmada` después de confirmar la operación.
9. El consumidor de notificaciones avisa por correo a los colaboradores que reciben aspirantes.

El algoritmo `src/modulos/distribucion-carreras/reasignacion-baja.js` considera la carga proyectada, campus/zona, carrera, registro y otros criterios de desempate. La unidad de reparto descrita en el código es campus + carrera.

### 3.2 Baja temporal e indefinida: implementación parcial ya existente

La migración `10_baja_colaboradores.sql` agrega a `usuarios.usuario`:

- `baja_desde DATE`
- `baja_hasta DATE`

La implementación actual también:

- Valida la duración de la baja en `validaciones-baja.js`.
- Acepta baja indefinida con `baja_hasta = NULL`.
- Acepta baja por periodo con fechas de inicio y fin.
- Persiste las fechas mediante los repositorios de memoria y PostgreSQL.
- Expone el periodo en el listado de colaboradores.
- Presenta controles de baja indefinida o por periodo en `frontend/colaboradores/baja.js`.
- Incluye pruebas para la captura y persistencia de ambos tipos de baja.

**Conclusión para EQ-179:** no se debe volver a crear desde cero la captura y persistencia del periodo. Sin embargo, EQ-179 incluye también modelo/servicio y bitácora; el equipo debe comprobar si la bitácora actual de transferencias satisface el registro de la baja como operación o si falta una auditoría específica de baja. La existencia de `baja_desde` y `baja_hasta` no demuestra por sí sola que EQ-179 esté completo.

---

## 4. Brechas de HU7 en el repositorio revisado

| Ticket | Alcance | Diagnóstico |
|---|---|---|
| EQ-179 | Modelo y servicio de baja temporal/indefinida y bitácora | Parcial. Fechas, validación y persistencia ya existen; falta verificar la auditoría completa de la operación de baja. |
| EQ-180 | Reactivación manual y automática con redistribución | Pendiente. No se encontró caso de uso, endpoint ni tarea programada de reactivación. |
| EQ-181 | Correos de aviso del reajuste | Parcial. Existe aviso por baja a los receptores; no se encontró flujo equivalente de reactivación. |
| EQ-182 | Frontend de periodo/indefinido y botón reactivar | Parcial. El formulario de baja existe. El listado contempla `alReactivar`, pero el flujo no está conectado. |
| EQ-183 | Pruebas unitarias, integración y E2E de HU7 | Parcial. Hay pruebas de baja y reasignación; no se encontró una suite específica de reactivación manual/automática. |

### 4.1 Reactivación manual y automática

En el snapshot revisado no se encontraron:

- Endpoint para reactivar un colaborador.
- Caso de uso que cambie al colaborador de inactivo a activo.
- Tarea programada que detecte el vencimiento de `baja_hasta`.
- Contrato/evento específico de reactivación.
- Lógica para que el colaborador reactivado vuelva a ser elegible para futuras asignaciones.
- Control de idempotencia entre la ejecución automática y una eventual reactivación manual.

### 4.2 Interfaz

`frontend/colaboradores/listado-colaboradores.js` contempla el callback `alReactivar` y dibuja una acción de reactivación para colaboradores inactivos. Sin embargo:

- El callback inicia como `null`.
- `frontend/colaboradores/registro.js` conecta `alInactivar`, pero no pasa `alReactivar`.
- Por tanto, el botón no tiene un flujo funcional conectado en el snapshot revisado.

El control visual no debe reportarse como reactivación implementada hasta que exista un flujo real de servidor, autorización y actualización del listado.

### 4.3 Notificaciones

`src/modulos/notificaciones/consumidor-baja.js` escucha `colaboradores.baja.confirmada` y envía correos a los receptores de la cartera transferida por la baja.

No se encontró un evento o consumidor equivalente para la reactivación. EQ-181 debe ampliar el flujo sin duplicar el consumidor actual ni notificar a personas cuya distribución no haya cambiado.

### 4.4 Diferencia entre HU1 y HU7

- **HU1:** reactivación del proceso de admisión del aspirante, por ejemplo mediante el mensaje `reactivacion_hu1`.
- **HU7:** reactivación administrativa de un colaborador que estuvo temporal o indefinidamente inactivo.

La plantilla de WhatsApp `reactivacion_hu1` no implementa ni sustituye la reactivación de colaboradores.

---

## 5. Decisiones seleccionadas para la línea base operativa del equipo

Las siguientes seis decisiones corresponden a las opciones seleccionadas por Nomar para poder continuar el proyecto. Todas coinciden con las recomendaciones presentadas en el cuestionario. **No se cuenta con evidencia de que el PO haya aprobado estas seis reglas ni se registran como recuerdos confirmados de aquella reunión.**

| # | Tema | Decisión seleccionada | Tratamiento |
|---:|---|---|---|
| 1 | Redistribución al reactivar | Se conserva la distribución actual. No se devuelven automáticamente al colaborador reactivado los aspirantes que fueron transferidos durante su baja. El colaborador participa en futuras asignaciones. | Línea base operativa del equipo |
| 2 | Reactivación temporal automática | La reactivación ocurre al llegar la fecha `baja_hasta`, utilizando la zona horaria institucional. No se difiere intencionalmente al día siguiente. | Línea base operativa del equipo |
| 3 | Reactivación indefinida | Una baja indefinida solo puede terminar mediante reactivación manual; nunca por vencimiento automático. | Línea base operativa del equipo |
| 4 | Permisos de reactivación manual | Solamente el administrador general puede ejecutar la reactivación manual. | Línea base operativa del equipo |
| 5 | Notificaciones | Se notifica al colaborador reactivado y a los colaboradores cuya distribución resulte efectivamente modificada. | Línea base operativa del equipo |
| 6 | Estado posterior | Una vez completada correctamente la reactivación, el colaborador queda activo y disponible para futuras asignaciones. | Línea base operativa del equipo |

### 5.1 Efectos de la decisión de conservar la distribución

La reactivación no debe:

- Recuperar automáticamente la cartera histórica.
- Retirar expedientes a los colaboradores que los recibieron durante la baja.
- Crear una transferencia retroactiva de aspirantes.
- Cambiar la asignación actual únicamente por el hecho de reactivar al colaborador.

La reactivación permite que el colaborador vuelva a participar en futuras asignaciones, conforme a las reglas generales de distribución y a las carreras para las que resulte elegible.

**Dependencia importante:** el repositorio actual elimina las relaciones del colaborador con `usuarios.colaborador_carrera` durante la baja y las asigna a los receptores. Por ello, EQ-180 debe resolver cómo se determina el conjunto de carreras elegibles del colaborador reactivado. La decisión de no devolver la cartera no resuelve por sí sola la elegibilidad futura por carrera.

### 5.2 Fecha y zona horaria

La columna `baja_hasta` es de tipo `DATE`, no contiene hora. El proyecto ya utiliza la zona horaria institucional `America/Hermosillo` en la configuración de HU9.

La regla seleccionada establece que el vencimiento se procesa en la fecha `baja_hasta`, con la zona horaria institucional, y no al día siguiente. La hora exacta de ejecución del proceso programado debe definirse en la implementación para que el comportamiento sea determinista y comprobable.

### 5.3 Permisos y reactivación automática

La restricción de administrador general aplica a la acción manual realizada desde la interfaz o API.

La reactivación automática debe ser ejecutada por un proceso del sistema autorizado, no simulando una sesión de administrador ni exponiendo un endpoint público sin autenticación.

El equipo debe comprobar cómo representa el proyecto el rol de administrador general: el modelo de usuario revisado documenta los roles `colaborador` y `administrador`, pero no muestra una distinción explícita entre administrador general y administrador de campus. No se debe inventar un rol nuevo sin revisar el contrato de autorización vigente.

### 5.4 Notificaciones y distribución

Con la decisión de conservar la cartera, el escenario normal de reactivación no modifica los expedientes actuales de otros colaboradores. En ese escenario, se notifica al colaborador que vuelve a estar activo.

Si una operación asociada modifica realmente la distribución de algún otro colaborador, también se notifica a las personas afectadas. No se envía un aviso masivo a todo el campus por defecto.

---

## 6. Pendientes que deben resolver los desarrolladores

Los siguientes puntos son dependencias técnicas o precisiones de implementación. No invalidan el análisis de EQ-178, pero deben resolverse en los tickets técnicos correspondientes.

| Tema | Pendiente para desarrollo | Ticket sugerido |
|---|---|---|
| Elegibilidad por carrera | Definir cómo se asignan carreras elegibles al colaborador reactivado, dado que la baja actual elimina sus relaciones de `colaborador_carrera`. Evitar duplicar o alterar las asignaciones actuales. | EQ-180 |
| Momento del vencimiento | Definir la hora exacta en que se ejecuta la reactivación el día `baja_hasta`, usando `America/Hermosillo`. | EQ-180 |
| Tarea programada | Implementar un proceso que encuentre colaboradores inactivos con `baja_hasta` vencida y los reactive de forma segura. | EQ-180 |
| Idempotencia | Evitar que una ejecución repetida, una reintento o una reactivación manual y automática dupliquen la transición o las notificaciones. | EQ-180 |
| Baja indefinida | Excluir siempre registros con `baja_hasta = NULL` del proceso automático. | EQ-180 |
| Reactivación anticipada | Definir si el administrador general puede reactivar manualmente una baja temporal antes de su fecha de fin. La respuesta no quedó determinada por el cuestionario. | EQ-180 |
| Estado y fechas | Definir si al reactivar se limpian `baja_desde` y `baja_hasta` del registro vigente y cómo se conserva el historial de la baja. | EQ-179 / EQ-180 |
| Auditoría | Verificar si la bitácora actual de transferencias basta o si se necesita registrar la operación de baja/reactivación con actor, fecha, tipo y resultado. | EQ-179 / EQ-180 |
| Permisos | Mapear “administrador general” al modelo de autorización existente o documentar la ampliación necesaria. | EQ-180 / EQ-182 |
| Evento | Definir el contrato del evento de reactivación para enlazar el servicio con notificaciones y auditoría. | EQ-180 / BASE-14 |
| Correos | Notificar al colaborador reactivado y, solo si hay un cambio real de distribución, a los colaboradores afectados. Reutilizar el servicio de correo existente. | EQ-181 |
| Interfaz | Conectar el botón Reactivar con el endpoint, autorización, confirmación y actualización del listado. | EQ-182 |
| Pruebas | Cubrir reactivación manual, automática, baja indefinida, fecha de vencimiento, permisos, idempotencia, elegibilidad por carrera, notificaciones y conservación de la cartera. | EQ-183 |

### 6.1 Criterios técnicos mínimos de seguridad y consistencia

Los desarrolladores deben considerar:

- Ejecutar la transición de estado y la actualización de fechas dentro de una transacción.
- Bloquear o condicionar la actualización para que solo se reactive un colaborador que siga inactivo y cuyo periodo corresponda.
- Hacer idempotente la tarea programada.
- No reactivar automáticamente bajas indefinidas.
- No devolver aspirantes ya transferidos durante la baja.
- No habilitar nuevas asignaciones hasta que el colaborador tenga definida su elegibilidad por carrera.
- Registrar quién o qué proceso ejecutó la reactivación.
- Evitar que un fallo de correo revierta una reactivación ya confirmada; el aviso debe poder reintentarse.
- No permitir que un administrador de campus ejecute la reactivación manual si la regla de equipo mantiene la atribución exclusiva al administrador general.

---

## 7. Dependencias y orden recomendado de HU7

### EQ-179 — Modelo y servicio de baja con período o indefinida y bitácora

Revisar y completar lo que falte en la implementación actual. No duplicar las columnas, validaciones y persistencia que ya existen. Confirmar la auditoría de la operación y la conservación del historial.

### EQ-180 — Reactivación manual y automática con redistribución

Implementar la reactivación según la línea base operativa:

- Manual, solo por administrador general.
- Automática al llegar `baja_hasta`, con `America/Hermosillo`.
- Nunca automática para bajas indefinidas.
- Sin recuperar automáticamente los expedientes transferidos.
- Disponible para futuras asignaciones después de resolver elegibilidad por carrera.
- Estado final activo.
- Operación idempotente y auditable.

### EQ-181 — Correos de aviso del reajuste

Ampliar la infraestructura de correo para notificar al colaborador reactivado y a cualquier otro colaborador cuya distribución se modifique realmente.

### EQ-182 — Frontend de período o indefinido y botón reactivar

Conectar el botón existente con el flujo real de reactivación. Mantener la acción disponible únicamente para el administrador general.

### EQ-183 — Pruebas unitarias, de integración y E2E de HU7

Cubrir el ciclo completo, incluyendo escenarios manuales y automáticos, fechas límite, permisos, notificaciones, elegibilidad por carrera y conservación de cartera.

---

## 8. Criterios de aceptación de EQ-178

### CA-178-01 — Inventario de HU6B

**Dado** que EQ-5 agrupa HU6B, **cuando** se revisan sus subtareas, **entonces** se identifican EQ-69 a EQ-73 como finalizadas en Jira y se documenta la evidencia de implementación localizada.

### CA-178-02 — Reutilización de la baja existente

**Dado** que el repositorio contiene migración, validación, servicio, repositorios, interfaz y pruebas de baja temporal/indefinida, **cuando** se revisa EQ-179, **entonces** se identifican esos elementos para evitar duplicar su implementación y se señala la verificación pendiente de auditoría.

### CA-178-03 — Identificación de brechas de reactivación

**Dado** que se inspecciona el código y los contratos actuales, **cuando** se compara con EQ-180 a EQ-183, **entonces** se identifican las piezas de reactivación, tarea programada, permisos, evento, notificaciones, interfaz y pruebas que aún no están conectadas.

### CA-178-04 — Diferenciación de conceptos

**Dado** que el repositorio contiene el mensaje `reactivacion_hu1`, **cuando** se documenta HU7, **entonces** se aclara que ese mensaje corresponde al proceso del aspirante y no a la reactivación de un colaborador.

### CA-178-05 — Distribución conservada

**Dado** que un colaborador vuelve de una baja, **cuando** se completa su reactivación, **entonces** los aspirantes que fueron transferidos durante la baja permanecen con sus responsables actuales y no se transfieren de vuelta automáticamente.

### CA-178-06 — Reactivación temporal

**Dado** que un colaborador tiene una baja temporal con `baja_hasta` informada, **cuando** llega esa fecha conforme a la zona horaria institucional, **entonces** el proceso automático debe poder reactivarlo sin esperar deliberadamente al día siguiente.

### CA-178-07 — Reactivación indefinida

**Dado** que un colaborador tiene `baja_hasta = NULL`, **cuando** se ejecuta el proceso automático, **entonces** ese colaborador no debe reactivarse automáticamente.

### CA-178-08 — Permisos manuales

**Dado** que se solicita una reactivación manual, **cuando** la acción la ejecuta un usuario, **entonces** solo el administrador general puede realizarla.

### CA-178-09 — Notificaciones

**Dado** que la reactivación se completa, **cuando** se determina quién fue afectado por la operación, **entonces** se notifica al colaborador reactivado y únicamente a los colaboradores cuya distribución haya cambiado efectivamente.

### CA-178-10 — Estado posterior

**Dado** que la reactivación termina correctamente, **cuando** se consulta al colaborador, **entonces** aparece activo y disponible para futuras asignaciones, sujeto a que su elegibilidad por carrera esté resuelta.

### CA-178-11 — Transparencia de validación

**Dado** que no se cuenta con disponibilidad del PO, **cuando** se publica el análisis, **entonces** las seis decisiones seleccionadas se identifican como línea base operativa del equipo y no como acuerdos aprobados por el PO.

---

## 9. Definición de terminado de EQ-178

- [x] Se revisó la descripción de EQ-5 y el estado de EQ-69 a EQ-73.
- [x] Se identificaron los artefactos de código y pruebas de la baja existente.
- [x] Se documentó el alcance ya cubierto por HU6B.
- [x] Se identificó la funcionalidad de baja temporal/indefinida que ya existe.
- [x] Se identificaron las brechas de reactivación manual y automática.
- [x] Se distinguió reactivación de colaboradores (HU7) de reactivación de aspirantes (HU1).
- [x] Se incorporaron las seis opciones seleccionadas como línea base operativa del equipo.
- [x] Se aclaró que no son acuerdos atribuidos al PO.
- [x] Se documentó que la cartera transferida no regresa automáticamente.
- [x] Se identificó la brecha de elegibilidad por carrera causada por la eliminación de relaciones `colaborador_carrera` durante la baja.
- [x] Se documentaron las brechas de permisos, tarea programada, notificaciones, interfaz y pruebas.
- [x] Se preparó el orden recomendado para EQ-179 a EQ-183.
- [ ] Revisión interna del análisis por otro integrante.
- [ ] Incorporar el documento al repositorio y registrar el commit en Jira.

## 10. Alcance y criterio de cierre

EQ-178 es un ticket de análisis de alcance de 1 punto. Este documento deja:

- Inventario de HU6B y evidencia de sus subtareas finalizadas.
- Identificación de funcionalidad existente para baja temporal e indefinida.
- Brechas reales de HU7.
- Seis decisiones operativas seleccionadas por el equipo.
- Separación explícita entre decisiones del equipo y acuerdos del PO no confirmados.
- Dependencias técnicas concretas para Gabriel y Leonel.
- Criterios de aceptación para verificar el análisis.

**No incluye** desarrollar la reactivación, cambiar la base de datos, agregar endpoints, modificar la interfaz ni implementar notificaciones.

**Resultado esperado:** EQ-178 queda documentado como análisis de alcance y brechas realizado por el equipo. La confirmación directa del PO no se declara realizada. Las tareas técnicas de HU7 deberán implementar y probar las reglas de esta línea base y resolver los pendientes indicados.
