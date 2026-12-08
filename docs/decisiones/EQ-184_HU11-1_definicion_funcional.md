# EQ-184 · HU11-1 — Definición funcional de métricas y desempeño

**Proyecto:** SIRA · Equipo 4 · Sprint 3  
**Épica:** EQ-120 (HU11) · **Estimación:** 2 puntos  
**Responsable:** Nomar Alberto Limón Quintero  
**Fecha:** 8 de diciembre de 2026  
**Estado:** propuesta técnica para revisión del equipo y validación del PO; no constituye aceptación del PO.

## 1. Alcance y fuentes

El administrador consulta indicadores agregados del proceso de admisión. El acceso se realiza mediante el icono de métricas de la barra superior, con un panel lateral que conserva el diseño de Figma. La referencia visual muestra «Alumnos aceptados», 15 %, 300 de 2,000 y un selector de semestre. Estos valores son ilustrativos.

Fuentes revisadas: exportación Jira `Jira(20261208-223256).csv` (EQ-120, EQ-184–190), ZIP SIRA con commit `dec13f3`, captura de Figma de Administrador–Métricas, `docs/qa/plan-pruebas.md`, `docs/arquitectura/propiedad-esquemas.md`, `docs/contratos/monitoreo.md`, `src/modulos/registro-escolar/estados.js`, migraciones `01_esquema_aspirantes.sql`, `09_resultados_envio.sql` y `datos-semilla/aspirantes.json`.

Jira solicita cuatro filtros, seis métricas y una definición del cupo por carrera, sin enumerar sus fórmulas ni los filtros concretos. No se localizó una especificación aprobada de HU11 en las fuentes revisadas. Este documento propone esas decisiones para desbloquear el desarrollo; las decisiones deberán confirmarse con el PO. El equipo comunicó posteriormente la incorporación de HU11 al Sprint 3.

## 2. Unidad de análisis y estados

La unidad es el expediente de aspirante/solicitud identificado por `aspirantes.aspirantes.id` (folio único), no el número de mensajes, eventos ni de alumnos matriculados. Se cuenta cada ID una vez. La fuente de estado es el estado actual sincronizado de Registro Escolar, no la interpretación de un mensaje o el semáforo.

- ACEPTADA: solicitud aceptada (final favorable).
- RECHAZADA: solicitud rechazada definitivamente (final no favorable).
- RECIBIDA, EN_REVISION y CONSTANCIA_RECHAZADA: solicitudes pendientes/no concluidas. El rechazo de constancia no equivale al rechazo definitivo.
- Un estado desconocido no se clasifica silenciosamente: reportar inconsistencia, conservar el conteo total e informar que las tasas por estado no son fiables hasta resolverla.

El nombre «Alumnos aceptados» se conserva en el prototipo por fidelidad a Figma; su definición operativa es solicitudes ACEPTADA. No implica inscripción, matrícula ni asistencia a clases. No existe evidencia de un campo de inscripción definitiva en la versión revisada.

Los conteos son una fotografía actual de la cohorte de admisión seleccionada; no reconstruyen el estado histórico a una fecha pasada. Las reasignaciones cambian la cartera actual, no duplican aspirantes ni alteran el total institucional.

## 3. Filtros propuestos (EQ-187)

| Parámetro | Fuente | Comportamiento |
|---|---|---|
| `periodo` | `aspirantes.periodo` | Obligatorio para métricas; un periodo por consulta. Ejemplo: `2027-1`. |
| `campus` | `aspirantes.campus` | Opcional: Todos o un campus válido y autorizado. |
| `carrera` | `aspirantes.carrera_solicitada` | Opcional: Todas o una carrera válida para el alcance seleccionado. |
| `colaboradorId` | `aspirantes.colaborador_id` | Opcional: Todos, un ID válido o `sin-asignar` (NULL). Representa la cartera actual. |

Los filtros se combinan por intersección (AND). «Todos» se representa omitiendo el parámetro opcional, no con el literal Todos. Sin filtro de colaborador se incluyen aspirantes sin asignar. Se muestran colaboradores históricos/inactivos cuando conservan datos en el alcance, sin alterar autorizaciones. Los catálogos se obtienen del servidor y del alcance autorizado; no se inventan carreras ni campus.

El periodo es el código almacenado en la solicitud; su etiqueta legible debe proceder de un catálogo de periodos validado. No deducir que `2027-1` equivale a Agosto–Diciembre 2027. Por defecto se selecciona el periodo vigente configurado, y si no existe configuración se solicita elegir uno, sin asumir el calendario. El periodo no es un rango de fecha de envío.

Filtros incompatibles o mal formados: 400; combinación válida sin aspirantes: 200 y conteos en cero. Los filtros nunca amplían los permisos del actor.

## 4. Seis métricas propuestas (EQ-188)

Para el conjunto filtrado S: T = IDs distintos; A = aceptadas; R = rechazadas definitivamente; P = recibidas + en revisión + constancia rechazada; N = aspirantes de S con al menos una notificación automática HU1 exitosa registrada (`veces_notificado > 0`); C = cupo total autorizado/configurado del periodo, campus y carrera seleccionados.

| ID | Métrica | Fórmula porcentual | Interpretación |
|---|---|---|---|
| M01 | Avance del cupo (Alumnos aceptados) | 100 × A / C | Avance hacia el cupo de admisión. Mostrar A de C. |
| M02 | Tasa de aceptación | 100 × A / T | Proporción de solicitudes registradas que están aceptadas. |
| M03 | Tasa de rechazo definitivo | 100 × R / T | Proporción de solicitudes rechazadas definitivamente. |
| M04 | Procesos concluidos | 100 × (A + R) / T | Solicitudes con resultado final, favorable o no. |
| M05 | Procesos pendientes | 100 × P / T | Solicitudes aún abiertas. |
| M06 | Cobertura de notificación automática | 100 × N / T | Aspirantes con al menos un envío exitoso de HU1 registrado; no equivale a leído, respondido ni contactado manualmente. |

M06 utiliza el acumulado por expediente disponible mediante migración 09 (no una ventana de fechas de mensajes). No sumar `veces_notificado`: dos lotes para un aspirante siguen contando como un aspirante notificado. Confirmar con el PO si espera otra métrica de desempeño, como tiempos de respuesta o atención de alertas; ninguna se presume aprobada aquí. M02 + M03 = M04 y M04 + M05 = 100 % si todos los estados son válidos, antes de redondear.

Reglas numéricas:
- La API devuelve numerador, denominador y porcentaje numérico redondeado a dos decimales; redondear al final, no promediar porcentajes de carreras. UI puede ocultar ceros decimales.
- Denominador cero: porcentaje `null`, UI «N/D»; nunca NaN, infinito ni 100 %. Numerador cero con denominador positivo: 0 %.
- C faltante o incompleto: M01 no disponible, C y porcentaje `null`, mostrar «Cupo sin configurar»; conservar A. C explícitamente cero: porcentaje `null` y aviso «Cupo en cero». No sustituir cupo por T.
- Si A supera C, conservar porcentaje real (>100 %), limitar solamente el dibujo del anillo a 100 % y mostrar aviso de cupo superado.
- Si se filtra por colaborador o sin asignar, M01 = no aplicable: no existen cupos individuales y no se divide el cupo institucional entre carteras. M02–M06 sí responden a ese filtro.
- Cuando un estado desconocido afecta el desglose, M02–M05 se marcan `DATOS_INCONSISTENTES` (porcentaje null); los conteos crudos permiten diagnóstico. Los demás indicadores conservan su definición si sus datos son válidos.

## 5. Dato de cupo: propuesta para Sebastián (EQ-186/188)

Se propone un catálogo administrado por el módulo de métricas, con una fila por combinación de periodo, campus y carrera ofertada. Debe representar el universo completo de ofertas autorizadas (incluidas las que aún no tengan aspirantes), no inferirse de los expedientes existentes. Los cupos son enteros no negativos. El dueño institucional del dato debe ser confirmado por el PO/Registro Escolar; mientras tanto solo usar datos de demostración identificados como tales.

Modelo conceptual, **no migración ejecutable**:

| Campo | Restricción |
|---|---|
| `periodo`, `campus`, `carrera` | Clave compuesta única, no nulos, códigos/nombres canónicos compatibles con los catálogos existentes |
| `cupo` | Entero >= 0; NULL cuando la oferta existe pero no tiene cupo confirmado |
| `fuente` | Origen del dato (institucional o demo) |
| `actualizado_en` | Fecha/hora de última actualización UTC |
| `actualizado_por` | Identificador de actor autorizado, sin FK entre esquemas |

Para una consulta sin filtro de colaborador, C = SUM(cupo) sobre todas las ofertas autorizadas del periodo/campus/carrera. Incluir ofertas sin solicitudes; no duplicar cupos por cantidad de aspirantes, colaboradores o eventos. Si el catálogo no está declarado completo, alguna oferta del alcance tiene cupo NULL o existen expedientes con combinaciones no contempladas, C es desconocido. Una oferta inexistente no equivale a cupo cero. No mezclar datos demo con cupos institucionales. Definir con el PO quién captura, modifica y confirma el catálogo; EQ-184 no implementa mantenimiento ni carga real.

## 6. Contrato de API propuesto (no implementado)

`GET /api/metricas/conteos?periodo=2027-1&campus=...&carrera=...&colaboradorId=...` (EQ-187)

Devuelve `filtros`, `total`, `aceptadas`, `rechazadas`, `pendientes`, `concluidas`, `notificados`, `estadosDesconocidos`, `porEstado`, `generadoEn`.

`GET /api/metricas/indicadores?periodo=2027-1&...` (EQ-188)

Devuelve los mismos filtros, conteos, seis objetos `metricas` (id, numerador, denominador, porcentaje, estado, motivo), estado del cupo y fecha de generación. Estados propuestos: `DISPONIBLE`, `SIN_DATOS`, `CUPO_SIN_CONFIGURAR`, `CUPO_CERO`, `NO_APLICA`, `DATOS_INCONSISTENTES`. Un cupo superado es disponible con aviso adicional. Ambas respuestas comparten las mismas reglas de conteo; la UI puede usar una sola respuesta de indicadores para evitar inconsistencias entre peticiones.

Ejemplo M01 para datos ilustrativos de Figma:

```json
{"id":"M01","numerador":300,"denominador":2000,"porcentaje":15,"estado":"DISPONIBLE","motivo":null}
```

Solo Administrador activo (sesión verificada en servidor); sin sesión 401, colaborador o actor sin permiso 403, filtros inválidos 400, fallo interno 500/indisponibilidad 503 según el contrato del servidor. Reutilizar middleware real y política de alcance administrativo vigente; no confiar en roles enviados por el cliente. No exponer nombres, correos, teléfonos ni expedientes individuales en respuestas o logs. No ofrecer acceso administrativo global si el actor está limitado a campus. El cliente nunca calcula cupos reales a partir de datos de Figma.

## 7. Consideraciones de arquitectura y rendimiento

- Mantener el monolito modular y propiedad de esquemas; leer mediante puertos/consultas agregadas autorizadas y no escribir datos de otros módulos. No introducir FK entre esquemas.
- Agregar por ID de aspirante antes de combinar dimensiones o hechos; evitar multiplicación de filas al consultar lotes, mensajes o alertas. Preferir conteos condicionales y sumar cupos en una consulta separada; unificar resultados en una fotografía consistente (misma transacción de lectura si se hacen varias consultas).
- Revisar índices existentes y EXPLAIN antes de proponer índice compuesto por periodo, campus, carrera o colaborador. No fijar un SLA no acordado; documentar resultados en EQ-175/190. Si se usan resúmenes, especificar actualización e invalidación para cambios de estado, reasignación y cupos, e informar la fecha de corte.
- No realizar consultas por cada tarjeta ni enviar expedientes completos al navegador. No modificar estado de admisión ni enviar WhatsApp al consultar métricas.

## 8. Referencia visual para EQ-185 / EQ-189

Panel lateral derecho abierto desde icono de gráficas en barra superior; encabezado «Métricas», botón cerrar, tarjeta clara de bordes redondeados, anillo verde sobre gris, porcentaje centrado y conteo «A de C», periodo debajo. Mantener paleta azul y tipografía de SIRA. Filtro semestre visible como en Figma. Propuesta adicional: sección compacta de filtros campus, carrera y colaborador, y las otras cinco métricas en tarjetas debajo de la principal con desplazamiento interno. El panel no altera la pantalla de colaboradores de fondo.

Estados: carga, error con reintento, cero resultados, cupo pendiente/cero, no aplicable y acceso denegado. Texto accesible junto a la gráfica; no depender solo del color. En móvil ajustar panel a ancho disponible. La maqueta es independiente; el frontend real consume los endpoints de Sebastián.

## 9. Criterios de aceptación propuestos y oráculos para EQ-190

| ID | Dado / Cuando / Entonces |
|---|---|
| CA-184-01 | Dado un administrador autorizado, cuando abre el panel y elige periodo, entonces consulta exclusivamente agregados del alcance permitido. |
| CA-184-02 | Dadas 300 aceptadas y cupo 2000, cuando consulta M01, entonces muestra 15 % y 300 de 2000. |
| CA-184-03 | Dados expedientes duplicados por eventos o envíos, cuando agrega, entonces cada ID se cuenta una vez. |
| CA-184-04 | Dados filtros válidos combinados, cuando consulta, entonces se devuelve la intersección; sin asignar se incluye en Todos y se filtra explícitamente si se solicita. |
| CA-184-05 | Dado un rechazo de constancia, cuando se calcula M04, entonces no se considera concluido; ACEPTADA y RECHAZADA sí. |
| CA-184-06 | Dado un cupo faltante, incompleto o cero, cuando consulta M01, entonces devuelve porcentaje null y aviso correspondiente. |
| CA-184-07 | Dadas 120 aceptadas y cupo 100, cuando consulta, entonces muestra 120 %, anillo lleno y aviso de sobrecupo. |
| CA-184-08 | Dados cero expedientes y cupo conocido positivo, entonces M01 es 0 % y M02–M06 son N/D. |
| CA-184-09 | Dado filtro de colaborador, entonces M01 es no aplicable y M02–M06 se calculan con su cartera. |
| CA-184-10 | Dado un colaborador o sesión ausente, cuando invoca ambos endpoints, entonces recibe 403 o 401 respectivamente, sin datos. |
| CA-184-11 | Dada reasignación o cambio de estado, cuando consulta después de la actualización, entonces los conteos reflejan la fotografía actual sin duplicar registros. |
| CA-184-12 | Dada una oferta con cupo sin aspirantes, cuando agrega el cupo del periodo, entonces incluye esa oferta; no obtiene el catálogo solo de expedientes. |
| CA-184-13 | Dado un aspirante con varios envíos exitosos y otro solo con fallos, cuando calcula M06, entonces solo cuenta al primero una vez. |
| CA-184-14 | Dado un error de consulta, cuando se muestra el panel, entonces informa el error y permite reintentar, sin presentar ceros ficticios. |

### Conjunto de prueba artificial (no datos institucionales)

T=100, A=30, R=10, P=60 (20 recibidas, 30 en revisión y 10 constancia rechazada), N=75, C=200. Resultados M01=15 %, M02=30 %, M03=10 %, M04=40 %, M05=60 %, M06=75 %. Usar dos ofertas, una sin aspirantes, con cupos 150 y 50 para probar que se agrega el catálogo completo.

### Verificación independiente de la semilla del ZIP dec13f3

Conteo de `datos-semilla/aspirantes.json`, sin filtros adicionales. Son datos de desarrollo, no cifras institucionales ni resultados de endpoints HU11.

| Periodo | T | A | R | P | M02 | M03 | M04 | M05 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 2026-1 | 44 | 7 | 4 | 33 | 15.91 % | 9.09 % | 25.00 % | 75.00 % |
| 2026-2 | 43 | 11 | 3 | 29 | 25.58 % | 6.98 % | 32.56 % | 67.44 % |
| 2027-1 | 69 | 11 | 9 | 49 | 15.94 % | 13.04 % | 28.99 % | 71.01 % |

Total sin restringir periodo: 156 expedientes, 29 aceptados, 16 rechazados, 111 pendientes. No se conoce cupo real ni se ha comprobado el historial de notificaciones para estos oráculos, por lo que no se afirma resultado M01/M06 para la semilla. La semilla puede cambiar: registrar el commit de cada ejecución.

## 10. Dependencias y registro de decisión

| Ticket | Responsable | Entrega dependiente |
|---|---|---|
| EQ-185 | Nomar | Prototipo de panel y estados; datos ficticios |
| EQ-186, EQ-187, EQ-188 | Sebastián | Modelo de cupos y consultas, conteos y seis indicadores |
| EQ-189 | Leonel | Frontend productivo y autorización visible |
| EQ-190 | Nomar | Pruebas contra oráculos, permisos, UI y aceptación |

Decisiones a ratificar con el PO: (1) denominador cupo frente a meta, (2) fuente, responsable y completitud del cupo por oferta, (3) seis métricas propuestas, en especial M06, (4) cuatro filtros y alcance administrativo, (5) relación entre códigos y etiquetas de periodos, (6) significado de aceptado frente a inscrito.

Registro de revisión: fecha ___ · participantes ___ · versión/commit ___ · resultado (aprobado / con cambios / pendiente) ___ · observaciones ___.

**Cierre EQ-184:** documento disponible para revisión; no se atribuye aprobación al PO. No se modifica código productivo, base de datos, pipeline ni estados de Jira. Completar el registro de decisión antes de declarar las fórmulas definitivas y cerrar la tarea conforme al DoD.
