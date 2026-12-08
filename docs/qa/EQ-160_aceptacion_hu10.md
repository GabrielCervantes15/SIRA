# EQ-160 · HU10-15 — E2E y aceptación del Centro de Conocimiento

**Estado:** cobertura HTTP inicial ejecutada; aceptación integral pendiente.
**Base reproducida:** ZIP de SIRA en `99dd21a`, más los 13 archivos entregados en EQ-174 y las dos sustituciones RECIBIDO → ENTREGADO de la semilla comunicadas posteriormente. No es una descarga del HEAD remoto posterior a la corrección. No se han alterado archivos productivos para EQ-160.

## 1. Fuentes y alcance

- `docs/EQ-146_Definicion_funcional.md` (CA-146-01 a 13, línea base del equipo; no aprobada formalmente por PO).
- `docs/decisiones/EQ-121_BASE-12_refinamiento_sprint3.md` (HU10-C01 a C06).
- Jira exportado en `Jira (1)(1).csv`: EQ-160, HU10-15, 3 puntos; EQ-150/151/153–159 aún figuraban por hacer. Reconfirmar estado en Jira/main antes de aceptación final.
- Pruebas existentes EQ-148, EQ-149, EQ-152 y EQ-174; prototipo independiente EQ-147.

Los recorridos nuevos utilizan el servidor HTTP real, sesiones independientes, datos de semilla y repositorios en memoria. Cada prueba levanta su servidor en un puerto efímero, usa datos ficticios y lo cierra. No requieren Docker ni conexiones externas. No equivalen a E2E de navegador productivo, ni demuestran persistencia en PostgreSQL tras reinicio.

## 2. Ejecución reproducible (PowerShell)

```powershell
$env:WHATSAPP_MOCK_ENABLED = "true"
$env:AUTH_MOCK_ENABLED = "true"
$env:REGISTRO_ESCOLAR_MOCK_ENABLED = "true"
node --test test/eq160-hu10-e2e.test.js
npm test
npm run lint
```

La CI existente de EQ-174 ejecuta `npm test` en Node 20 y 22 y publica la evidencia de regresión; no requiere modificaciones al workflow.

## 3. Evidencia de ejecución en la base reproducida

Node.js 22.16.0, 8 de diciembre de 2026.

| Recorrido | Verificaciones | Resultado |
|---|---|---|
| R1 | Alta de dos planteles, CCT opcional y única, conteo no manipulable, búsqueda/paginación, edición de documentos, repetición sin duplicados de tipo, rechazo de tipo desconocido, reconsulta tras nuevo login, independencia de planteles y eliminación | Aprobado |
| R2 | Alta de categoría con dos preguntas, rechazo de alta inválida sin categoría parcial, edición inválida sin cambios, edición de nombre y respuesta, reconsulta en otra sesión, protección de categoría con preguntas y de última pregunta | Aprobado |
| R3 | Alcance general/específico en API administrativa, requisito de programa, filtros y limpieza de programa al pasar a general | Aprobado |
| R4 | Intentos de modificación anónima y de colaborador (incluido encabezado de rol falso), comparación del estado antes/después y acceso de lectura HU8 sin escritura | Aprobado |

- Pruebas nuevas: 4 aprobadas, 0 fallidas, 0 omitidas.
- Suite completa: 566 aprobadas, 0 fallidas, 0 omitidas.
- Lint: 204 archivos sin errores.
- CI remota de EQ-160, PostgreSQL real y prueba de navegador productivo: no ejecutados aquí.

## 4. Matriz de criterios EQ-146

| Criterio | Cobertura y estado |
|---|---|
| CA-146-01 | Parcial: rutas independientes y prototipo EQ-147; navegación productiva por validar (EQ-155/157). |
| CA-146-02 | Aprobado HTTP R1: alta sin CCT. |
| CA-146-03 | Aprobado HTTP R1 y EQ-149: rechazo duplicada normalizada y formato inválido. |
| CA-146-04 | Aprobado HTTP R1: catálogo fijo y rechazo de tipo desconocido; editor productivo pendiente. |
| CA-146-05 | Aprobado HTTP R1: instrucciones diferentes por plantel y reconsulta. |
| CA-146-06 | Aprobado HTTP R1 y EQ-149: conteo calculado y no manipulable. |
| CA-146-07 | Pendiente: CRUD de trámites y editor EQ-151/156. La lectura de datos de semilla no acredita edición. |
| CA-146-08 | Parcial: R2 cubre guardado y eliminación; EQ-152 permite reasignar la última pregunta y luego eliminar su categoría de origen. La categoría puede quedar vacía entre solicitudes, tensión con RN-146-09; acordar si se requiere operación atómica. |
| CA-146-09 | Aprobado HTTP R2/R3: conservación de datos y edición de FAQ. |
| CA-146-10 | Parcial R3: filtros administrativos; falta probar selección contextual del bot EQ-154. |
| CA-146-11 | Pendiente EQ-153: el servidor de la base acepta un hook opcional de sincronización, pero no demuestra generación real HU8. |
| CA-146-12 | Pendiente EQ-153: llave estable y regeneración sin duplicados de mensajes HU8. No confundir con repetición del guardado de documentos en R1. |
| CA-146-13 | Aprobado HTTP R4 y pruebas previas EQ-149/152: autorización y ausencia de cambios tras intentos no permitidos. |

## 5. Escenarios BASE-12 y pasos de aceptación pendientes

| ID | Estado | Paso de aceptación restante |
|---|---|---|
| HU10-C01 | Parcial | Entrar como administrador en UI productiva, buscar/paginar, dar alta y editar; probar logo válido, inválido, ausencia de logo; recargar y verificar el resultado. EQ-150/155. |
| HU10-C02 | Parcial | En editor productivo agregar/editar documentos y trámites, guardar dos veces y comprobar reconsulta sin duplicación. EQ-151/156. |
| HU10-C03 | Parcial | Crear categoría con varias FAQ; probar guardado vacío, errores visibles, edición y cancelación/eliminación; verificar tratamiento de última pregunta reasignada. EQ-157. |
| HU10-C04 | Bloqueado en esta base | Crear FAQ, consultar mensaje tipo respuesta de HU8, guardar de nuevo, editar respuesta y comprobar misma identidad sin duplicados; eliminar/desactivar y verificar retiro; comprobar aviso y enlace al catálogo. EQ-153/158. |
| HU10-C05 | Bloqueado en esta base | Consultar bot con FAQ general, específica del programa correcto, otro programa y consulta sin coincidencia; verificar puntuación/umbral y ausencia de respuesta utilizable cuando no aplica; verificar contingencia HU4. EQ-154/137. |
| HU10-C06 | Aprobado HTTP en memoria | Repetir denegación en UI y persistencia real al completar integración; HU8 lectura permitida. |

## 6. Hallazgo a revisar con equipo

La prueba existente EQ-152 permite mover la última pregunta a otra categoría en una llamada PUT y borrar la categoría vacía en una llamada DELETE posterior. EQ-146 establece que una categoría persistida debe tener al menos una pregunta válida. Se requiere aclarar la excepción o garantizar eliminación/reasignación atómica, sin modificar el comportamiento por cuenta de QA. No se introduce una prueba que pretenda aprobar ese criterio completo ni se modifica código de compañeros.

## 7. Cierre y acta de aceptación (por completar)

- [ ] Revisar último `main` y ejecutar la suite, conservar enlace de ejecución CI exitosa.
- [ ] Confirmar entrega de EQ-150, EQ-151, EQ-153 a EQ-159 y dependencias de HU4 relevantes.
- [ ] Ejecutar los escenarios restantes contra UI y servicios integrados, con evidencia de persistencia/validación real.
- [ ] Resolver o aceptar explícitamente el hallazgo de categorías con el equipo.
- [ ] Obtener revisión de compañero y aceptación del PO; si no está disponible, registrar acuerdo explícito del equipo sobre sustitución, sin atribuirle una aprobación al PO.
- [ ] Actualizar matriz, registrar evidencia, commit/PR y cierre de Jira conforme al DoD.

| Campo | Registro |
|---|---|
| Commit evaluado final | Pendiente |
| URL de CI | Pendiente |
| Revisor | Pendiente |
| Fecha de aceptación | Pendiente |
| PO o acuerdo explícito de equipo | Pendiente |
| Observaciones | Pendiente |

**Conclusión:** los cuatro recorridos automatizados HTTP iniciales aprobaron. EQ-160 puede integrarse como avance de QA, pero no debe declararse aceptación integral de HU10 hasta verificar las dependencias y registrar la aceptación correspondiente.
