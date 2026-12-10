# EQ-172 · HU5-12 — Pruebas E2E y aceptación de alertas

## Alcance y evidencia

Base inspeccionada: `dec13f3` (ZIP de SIRA del 8 de diciembre de 2026), más los dos archivos de EQ-145 entregados posteriormente. Reglas y criterios: `docs/EQ-161_HU5-1_definicion_funcional.md`, secciones 12–14. Referencia visual: `prototipos/panel-alertas/` (EQ-162).

Los recorridos de `test/eq172-hu5-aceptacion.test.js` usan el servidor ensamblado, el repositorio real de alertas en memoria, el bus real en memoria y el adaptador simulado de Registro Escolar. R4 también comprueba funciones del prototipo. Las altas y transiciones de alerta se invocan directamente: no se simula que existan los endpoints, el consumidor de generación, la tarea programada ni el frontend productivo. Se utiliza reloj fijo y un proveedor WhatsApp simulado; no se contactan servicios externos.

| Recorrido | Evidencia |
|---|---|
| R1 | Alta directa, combinación de motivos, deduplicación funcional, descarte persistido, consulta sin transición y nuevo ciclo. |
| R2 | Listado y contador con filtros explícitos, orden, paginación, bandeja sin asignar y transferencia del mismo registro. |
| R3 | Registro Escolar simulado → bus → módulo Alertas ensamblado en el servidor. Cierre por aceptación y rechazo definitivo, no por rechazo de constancia; conservación de estados finales y trazabilidad; reentrega del evento. |
| R4 | Umbral justo antes y al alcanzar 168 h, nuevo episodio, atención por motivo en dominio y funciones del prototipo. |

## Matriz de aceptación EQ-161

**Integración aprobada:** recorrido entre módulos ejecutado en memoria. **Parcial:** se verifica dominio, repositorio o prototipo, pero falta el flujo productivo. **Pendiente:** no existe evidencia del criterio. Ningún resultado implica aprobación del PO ni validación de PostgreSQL.

| Criterio | Estado | Evidencia y pendiente |
|---|---|---|
| CA-HU5-01 | Parcial | R1: alta directa con ciclo; falta consumidor de solicitud humana (EQ-164). |
| CA-HU5-02 | Parcial | R1: llave del ciclo deduplica; falta reentrega real desde HU4. |
| CA-HU5-03 | Parcial | R1: nuevo ciclo genera otro registro; falta flujo de devolución a IA y nueva solicitud. |
| CA-HU5-04 | Pendiente | Falta contingencia real HU4/HU10, comprobación de no envío proactivo. |
| CA-HU5-05 | Parcial | R1: combina motivos por mensaje; falta procesamiento del origen real. |
| CA-HU5-06 | Parcial | R4: límite de 168 h y ausencia de entrantes; falta tarea programada y exclusión de estados finales. |
| CA-HU5-07 | Pendiente | Falta consulta real del último entrante independiente de HU1 y semáforo. |
| CA-HU5-08 | Parcial | R4: nuevo identificador de episodio; falta avance de reloj y evaluación programada. |
| CA-HU5-09 | Parcial | R2/R4: orden correcto en repositorio y reglas del prototipo; falta panel real. |
| CA-HU5-10 | Parcial | R4: tiempo relativo y formato Hermosillo; falta detalle visual real de creación y origen. |
| CA-HU5-11 | Parcial | R1: lectura de repositorio no cambia estado; falta navegación real a chat y expediente. |
| CA-HU5-12 | Parcial | R3: atención directa con TOMAR_CONVERSACION; falta transición autorizada HU4. |
| CA-HU5-13 | Parcial | R4: acción de dominio y simulación ENVIADO/FALLIDO; falta confirmación real del proveedor. |
| CA-HU5-14 | Parcial | R1/R4: descarte persistido, reentrega sin reapertura, cancelación simulada; falta endpoint, autorización y línea de tiempo HU3. |
| CA-HU5-15 | Integración aprobada | R3: aceptación cierra pendientes por evento y registra causa, instante e identificador. |
| CA-HU5-16 | Integración aprobada | R3: rechazo definitivo cierra pendientes con causa diferenciada. |
| CA-HU5-17 | Integración aprobada | R3: rechazo de constancia conserva pendientes. |
| CA-HU5-18 | Parcial | R2: transferencia directa conserva identificador e historial; falta evento real HU6. |
| CA-HU5-19 | Parcial | R2: filtros explícitos del repositorio y R4 reglas de demo; esto NO acredita autorización HTTP/SSE. |
| CA-HU5-20 | Parcial | R1/R3/R4: deduplicación en repositorio y reentrega de evento de cierre; falta consumidor de creación y tarea real. |

Resumen: 3 criterios aprobados en integración en memoria, 15 parciales, 2 pendientes. Aceptación integral pendiente.

## Dependencias y hallazgos

El CSV de Jira `Jira(20261208-223256).csv` registra EQ-163, EQ-165, EQ-166 y EQ-167 como finalizados. Sin embargo, el ZIP inspeccionado contiene el modelo, los repositorios y el cierre automático (EQ-163/EQ-166); no contiene las rutas HTTP de alertas ni la implementación de la tarea de inactividad. Confirmar con Leonel si EQ-165 y EQ-167 están en otra rama o en commits posteriores. EQ-164, EQ-168, EQ-169, EQ-170 y EQ-171 aún aparecían por hacer en esa exportación. Los filtros del repositorio no son por sí mismos controles de autorización: deben aplicarse en la capa de aplicación/HTTP con la sesión autenticada. No se modificó código de producción.

## Ejecución

Desde la raíz de SIRA (PowerShell):

```powershell
node --test test/eq172-hu5-aceptacion.test.js
npm test
npm run lint
```

Resultados observados en Node 22.16.0: 4/4 pruebas específicas, 574/574 pruebas de regresión, 0 fallidas, 0 omitidas; lint de 206 archivos sin errores. El total puede cambiar al integrarse otros tickets. CI en GitHub, PostgreSQL y Docker no ejecutados localmente para esta entrega. El usuario debe comprobar Actions tras el push.

## Checklist de aceptación integral pendiente

- [ ] Generar alertas desde solicitudes reales de HU4 y contingencias; verificar reentrega sin duplicados y sin WhatsApp proactivo.
- [ ] Avanzar reloj hasta 167 h 59 min y 168 h; comprobar último mensaje entrante, estados finales, nuevos episodios y contador independiente de HU1.
- [ ] Autenticar dos colaboradores de carteras y campus distintos; comprobar listado, contador, descarte ajeno y SSE con sesiones reales.
- [ ] Consultar expediente sin atender; pulsar tarjeta de solicitud humana para tomar y abrir chat; confirmar envío de respuesta para contingencia/inactividad (fallido no atiende).
- [ ] Cancelar/confirmar descarte en la UI; comprobar contador, persistencia y trazabilidad en HU3.
- [ ] Reasignar por HU6; comprobar transferencia del mismo identificador y actualización del panel.
- [ ] Verificar orden, fechas en Hermosillo, estados vacíos y errores, actualización en tiempo real y reconexión.
- [ ] Ejecutar flujos contra PostgreSQL 16 y frontend productivo; adjuntar evidencias de CI.
- [ ] Obtener revisión por par y aceptación del PO; registrar fecha, participantes y resultado real.

**Estado de aceptación:** pendiente. Este documento no sustituye la demostración integral ni registra una firma inexistente.


### Notificación por correo de nuevas alertas

- [ ] Al crearse una alerta asignada, se envía un correo al colaborador responsable mediante el servicio SMTP existente.
- [ ] El correo identifica aspirante, motivo y fecha, e incluye el enlace de acceso a SIRA.
- [ ] Una reentrega del mismo evento no duplica el correo.
- [ ] Las alertas de bandeja por campus sin responsable individual no se envían masivamente.
