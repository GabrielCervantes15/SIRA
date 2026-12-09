# EQ-183 — HU7-6: Pruebas unitarias, de integración y E2E de HU7

**Proyecto:** SIRA  
**Responsable en la exportación Jira:** Nomar Alberto Limón Quintero  
**Estimación:** 3 puntos  
**Estado Jira en el CSV revisado:** Tareas por hacer  
**Historia padre:** EQ-119 — HU7: Baja con período y reactivación  
**Alcance:** Opcional, Sprint 3

## 1. Alcance de esta entrega

Esta entrega agrega pruebas adicionales sobre la línea base funcional que sí existe en el repositorio y deja trazados los escenarios que requieren la implementación de EQ-179, EQ-180, EQ-181 y EQ-182.

No se declara aceptada la reactivación de HU7: en el snapshot revisado no existe todavía el caso de uso ni el endpoint de reactivación manual, el proceso automático, el evento/correo de reactivación ni la conexión del botón Reactivar.

## 2. Línea base revisada

El ZIP recibido contiene `main` en el commit `548cdb19020a12a40991172d157cfcac53953a2e` (`EQ-134 (HU4-8)`). Este snapshot es anterior a la integración de EQ-175 que Nomar confirmó posteriormente. La prueba nueva no modifica `src/servidor.js` ni otros archivos productivos; debe ejecutarse después de actualizar la rama local al `main` actual.

Archivos funcionales revisados:

- `docker/postgres/migrations/10_baja_colaboradores.sql`
- `src/modulos/colaboradores/dominio/validaciones-baja.js`
- `src/modulos/colaboradores/aplicacion/plan-baja.js`
- `src/modulos/colaboradores/aplicacion/confirmar-baja.caso-uso.js`
- `src/modulos/colaboradores/infraestructura/repositorio-colaboradores-memoria.js`
- `src/modulos/colaboradores/infraestructura/repositorio-colaboradores-postgres.js`
- `src/modulos/colaboradores/rutas.js`
- `frontend/colaboradores/baja.js`
- `frontend/colaboradores/listado-colaboradores.js`
- `frontend/colaboradores/registro.js`
- `docs/decisiones/EQ-178_HU7-1_analisis_alcance_y_brechas.md`

## 3. Cobertura que ya existía

La suite del repositorio ya cubre buena parte de la baja e inactivación heredada de HU6B:

| Área | Evidencia existente | Cobertura observada |
|---|---|---|
| Validación de baja indefinida y por periodo | `test/hu6-20-unitarias-reparto-validaciones.test.js` | Tipos, fechas reales, rango, fechas vencidas y reglas de distribución |
| Vista previa y confirmación HTTP | `test/hu6-baja-colaborador.test.js` | Vista previa no mutante, reasignación, persistencia del periodo y bloqueo si no hay relevo |
| Autorización | `test/hu6-baja-colaborador.test.js` | Rechazo sin sesión y para rol colaborador |
| Compensación | `test/hu6-baja-colaborador.test.js`, `test/hu6-inactivar-colaborador.test.js` | Rollback/compensación cuando falla la persistencia de bitácora |
| Evento y transacción PostgreSQL simulada | `test/hu6-inactivar-colaborador.test.js` | Contrato del evento, COMMIT/ROLLBACK y login bloqueado después de baja |
| Correo por baja | `test/hu6-notificaciones-correo.test.js` | Avisos a receptores, idempotencia y reintentos del consumidor de baja |

Las tres suites relacionadas que se ejecutaron antes de añadir esta entrega terminaron con **31 pruebas aprobadas y 0 fallidas**.

## 4. Pruebas nuevas incluidas

El archivo `test/eq183-hu7-pruebas.test.js` agrega:

| ID | Tipo | Escenario | Resultado en el snapshot |
|---|---|---|---|
| U1 | Unitaria | Fin igual a hoy, periodo futuro y baja indefinida | Aprobada |
| I1 | Integración HTTP | Dos bajas concurrentes para el mismo colaborador: una confirma, la otra recibe `409 YA_INACTIVO`; se publica un solo evento | Aprobada |
| I2 | Integración de caso de uso | Si falla la bitácora, se compensa la cartera, el colaborador permanece activo y no se publica `colaboradores.baja.confirmada` | Aprobada |

## 5. Escenarios pendientes de reactivación

El archivo registra ocho casos `TODO`. Permanecen pendientes hasta integrar sus dependencias:

| ID | Tipo previsto | Escenario | Dependencia |
|---|---|---|---|
| E1 | E2E/API | Administrador general reactiva manualmente a un colaborador inactivo | EQ-180 |
| E2 | Seguridad/API | Colaborador y administrador de campus no pueden reactivar manualmente | EQ-180 |
| E3 | Integración/servicio | Reactivación automática al llegar `baja_hasta`, con `America/Hermosillo` | EQ-180 |
| E4 | Integración/servicio | Baja indefinida (`baja_hasta = NULL`) nunca se reactiva automáticamente | EQ-180 |
| E5 | Concurrencia/idempotencia | Reintentos automáticos y reactivación manual concurrente no duplican transición ni avisos | EQ-180 / EQ-181 |
| E6 | Integración | La cartera transferida permanece con sus receptores y el reactivado queda elegible solo para asignaciones futuras definidas | EQ-180 |
| E7 | Integración | Se notifica al reactivado y únicamente a los colaboradores afectados, sin correos duplicados | EQ-181 |
| E8 | E2E/UI | El botón Reactivar llama al endpoint, actualiza el listado y muestra errores recuperables | EQ-182 |

## 6. Decisiones de negocio y trazabilidad

El documento EQ-178 registra seis decisiones como **línea base operativa del equipo**, no como acuerdos aprobados por el PO:

1. No devolver automáticamente al colaborador reactivado la cartera transferida durante su baja.
2. Reactivar la baja temporal al llegar `baja_hasta`, usando la zona horaria institucional `America/Hermosillo`.
3. Una baja indefinida requiere reactivación manual.
4. La reactivación manual se reserva al administrador general.
5. Notificar al reactivado y a los colaboradores cuya distribución realmente cambie.
6. Después de reactivar, el colaborador queda activo y elegible para futuras asignaciones según las carreras definidas.

La hora exacta del proceso automático y la representación técnica del administrador general aún requieren confirmación/definición del equipo. No se debe presentar esta línea base como aprobación del PO.

## 7. Resultados reproducibles

En el snapshot de código recibido, después de añadir esta prueba:

- Suite completa: **650 aprobadas, 8 TODO, 0 fallidas** (658 en total).
- Lint: **222 archivos evaluados sin errores**.
- Las ocho TODO corresponden a capacidades que todavía no están implementadas en el snapshot.

Los resultados anteriores se obtuvieron en el snapshot `548cdb1`, previo al merge de EQ-175 reportado por el responsable. Por eso deben repetirse sobre el `main` actualizado antes de abrir el PR.

## 8. Comandos

Prueba específica:

```powershell
node --test test/eq183-hu7-pruebas.test.js
```

Regresión y lint sobre el `main` actualizado:

```powershell
npm test
npm run lint
```

Resultado esperado de la prueba específica mientras las dependencias sigan pendientes: 3 aprobadas, 8 TODO, 0 fallidas.

## 9. Criterio para cerrar EQ-183

Esta entrega es una **base parcial de pruebas**, no la aceptación integral de HU7. EQ-183 debe permanecer en curso hasta que EQ-179, EQ-180, EQ-181 y EQ-182 estén integrados y se sustituyan los ocho `TODO` por pruebas ejecutables.

Para cerrar EQ-183 se requiere además ejecutar los recorridos reales contra el servidor integrado, validar persistencia PostgreSQL/bitácora, probar el proceso automático con reloj controlable o mecanismo determinista, revisar permisos y correos, y registrar la aceptación disponible del PO o del responsable funcional designado.
