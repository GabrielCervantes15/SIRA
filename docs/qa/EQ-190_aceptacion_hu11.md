# EQ-190 · HU11-7 — Pruebas y aceptación con el PO de HU11

**Proyecto:** SIRA · Equipo 4 · Sprint 3  
**Responsable Jira:** Nomar Alberto Limón Quintero  
**Estimación:** 3 puntos  
**Alcance:** Opcional (incorporado al Sprint 3 según el Jira compartido)  
**Base funcional:** `docs/decisiones/EQ-184_HU11-1_definicion_funcional.md`  
**Prototipo evaluado:** `prototipos/metricas/` (EQ-185)  
**Estado de esta entrega:** pruebas automatizadas de reglas/prototipo preparadas; aceptación integral y aprobación del PO pendientes.

## 1. Objetivo

Verificar las seis fórmulas propuestas en EQ-184 con un conjunto sintético conocido, confirmar la aplicación de filtros y reglas de cupo, y preparar la sesión de aceptación del PO. Este documento no declara aprobadas por el PO las fórmulas propuestas ni certifica una integración productiva que aún no está presente en la versión revisada.

## 2. Fuentes y límites

Se revisó el repositorio SIRA entregado con `main` en `548cdb1`, la definición funcional EQ-184 y el prototipo EQ-185. En ese commit solo se encontraron los archivos del prototipo y sus pruebas (`prototipos/metricas/{app.js,datos.js,reglas.js,estilos.css,index.html,servidor.js}` y `test/eq185-prototipo-metricas.test.js`). No se encontraron en el árbol de Git archivos de implementación de backend para EQ-186, EQ-187 o EQ-188 ni frontend productivo EQ-189.

Por tanto, las pruebas de este ticket ejecutan la función de cálculo del prototipo (`calcular`) con datos sintéticos controlados. No prueban endpoints HTTP de métricas, autorización real del servidor, consultas PostgreSQL, índices, consistencia transaccional ni el tablero productivo. El rol de administrador que presenta el prototipo es una simulación visual y no una barrera de seguridad.

## 3. Oráculo de aceptación sintético

Fixture controlado para reproducir el ejemplo de EQ-184. No representa datos institucionales:

| Dato | Valor esperado |
|---|---:|
| Expedientes únicos T | 100 |
| Aceptadas A | 30 |
| Rechazadas definitivamente R | 10 |
| Pendientes P | 60 (20 RECIBIDA, 30 EN_REVISION, 10 CONSTANCIA_RECHAZADA) |
| Aspirantes con al menos una notificación HU1 exitosa N | 75 |
| Cupo total C | 200 (150 con aspirantes + 50 de una oferta sin aspirantes) |

| Métrica | Fórmula | Resultado esperado |
|---|---|---:|
| M01 Avance del cupo | 100 × A / C | 15 % |
| M02 Tasa de aceptación | 100 × A / T | 30 % |
| M03 Tasa de rechazo definitivo | 100 × R / T | 10 % |
| M04 Procesos concluidos | 100 × (A + R) / T | 40 % |
| M05 Procesos pendientes | 100 × P / T | 60 % |
| M06 Cobertura de notificación automática | 100 × N / T | 75 % |

M06 cuenta expedientes únicos con `vecesNotificado > 0` en el prototipo. Para aceptar el indicador productivo, el backend debe demostrar que ese dato representa al menos un envío HU1 exitoso, no simplemente un intento o un envío fallido.

## 4. Ejecución automatizada

Archivo: `test/eq190-hu11-aceptacion.test.js`.

Comando específico:

```powershell
node --test test/eq190-hu11-aceptacion.test.js
```

Cobertura incluida:

1. Reproducción del oráculo y de las seis métricas.
2. Deduplicación por ID de expediente.
3. Intersección de periodo, campus y carrera.
4. Filtro por colaborador y M01 no aplicable.
5. Filtro `sin-asignar`.
6. Inclusión de ofertas/cupos sin aspirantes.
7. `CONSTANCIA_RECHAZADA` como pendiente, no rechazo definitivo.
8. M06 cuenta personas notificadas, no cantidad de envíos.
9. Cupo faltante, incompleto y catálogo no confirmado.
10. Cupo explícitamente igual a cero.
11. Sobrecupo sin truncar el porcentaje numérico.
12. Denominador cero y estado `SIN_DATOS`.
13. Estado desconocido e invalidación de tasas M02–M05.
14. Aislamiento por periodo.
15. Redondeo de porcentaje a dos decimales.

## 5. Matriz de aceptación y estado de evidencia

| Criterio EQ-184 | Evidencia disponible en EQ-190 | Estado honesto |
|---|---|---|
| CA-184-01 Administrador consulta agregados de su alcance | No existe endpoint HU11 en el commit revisado; rol de prototipo es simulado | Pendiente EQ-186–189 |
| CA-184-02 300 aceptados / cupo 2000 = 15 % | Oráculo sintético; además el fixture de aceptación usa 30/200 = 15 % | Aprobado en regla de prototipo |
| CA-184-03 Cada ID se cuenta una vez | Prueba de duplicación de registros | Aprobado en regla de prototipo |
| CA-184-04 Intersección de filtros y sin asignar | Pruebas de campus/carrera/periodo/colaborador | Aprobado en regla de prototipo |
| CA-184-05 Rechazo de constancia no es rechazo definitivo | Prueba de `CONSTANCIA_RECHAZADA` | Aprobado en regla de prototipo |
| CA-184-06 Cupo faltante/incompleto/cero | Pruebas de catálogo incompleto, cupo nulo y cero | Aprobado en regla de prototipo |
| CA-184-07 Sobrecupo conserva porcentaje real | Prueba con 30 aceptados / cupo 15 = 200 % | Aprobado en regla de prototipo |
| CA-184-08 Cero expedientes | M01=0 % si cupo positivo; M02–M06=N/D | Aprobado en regla de prototipo |
| CA-184-09 M01 no aplica por colaborador | Pruebas para colaborador específico y sin asignar | Aprobado en regla de prototipo |
| CA-184-10 401/403 en endpoints | Endpoints no encontrados en el commit revisado | Pendiente EQ-187/188 |
| CA-184-11 Reflejar cambios de estado/reasignación | Cálculo vuelve a ejecutarse con datos recibidos, sin integración/eventos productivos | Pendiente integración |
| CA-184-12 Incluir oferta sin aspirantes | Oferta Navojoa sin expedientes conserva su cupo | Aprobado en regla de prototipo |
| CA-184-13 M06 cuenta un aspirante una vez | Fixture con varios envíos por persona | Aprobado en regla de prototipo; confirmar origen de éxito en backend |
| CA-184-14 Error de consulta y reintento | UI de prototipo contempla estado de error/reintento; no hay endpoint integrado | Parcial; validación manual y EQ-189 pendientes |

## 6. Ejecución manual del prototipo

Desde la raíz del repositorio:

```powershell
node prototipos/metricas/servidor.js
```

Abrir `http://localhost:8004` y verificar:

- [ ] El panel de métricas se abre y cierra.
- [ ] El rol Administrador puede abrir el panel de demostración.
- [ ] El modo Colaborador no presenta acceso al panel.
- [ ] El modo Sin sesión muestra el aviso de sesión requerida.
- [ ] Los seis indicadores aparecen y se entienden sin depender solo del color.
- [ ] Periodo, campus, carrera y colaborador se pueden combinar.
- [ ] El escenario sin datos muestra estado vacío, sin ceros engañosos para porcentajes indefinidos.
- [ ] Cupo faltante, cupo cero, sobrecupo y estado desconocido presentan el mensaje correcto.
- [ ] El escenario de error ofrece reintentar.
- [ ] Escape y el botón de cierre permiten salir del panel.
- [ ] El panel sigue siendo utilizable en un ancho móvil.

Esta revisión valida la maqueta y sus datos ficticios, no la seguridad de una aplicación productiva.

## 7. Sesión de aceptación con el PO

**No rellenar esta sección hasta realizar la reunión real.**

| Dato | Registro |
|---|---|
| Fecha y hora | ______________________________ |
| PO / participantes | ______________________________ |
| Commit de backend EQ-186/187/188 | ______________________________ |
| Commit de frontend EQ-189 | ______________________________ |
| Ambiente / URL de prueba | ______________________________ |
| Resultado | Pendiente / Aprobado / Aprobado con observaciones / Rechazado |
| Observaciones y acuerdos | ______________________________ |
| Evidencia (captura, acta o comentario Jira) | ______________________________ |

Preguntas que el PO debe ratificar antes de la aceptación:

- ¿Las seis métricas y sus fórmulas propuestas en EQ-184 son las definitivas?
- ¿El cupo representa oferta institucional autorizada por periodo, campus y carrera? ¿Quién mantiene y confirma ese catálogo?
- ¿M06 debe medir aspirantes con al menos un envío HU1 exitoso o se espera otro indicador de desempeño?
- ¿El nombre visual «Alumnos aceptados» debe mantenerse aunque la fuente sea la solicitud con estado `ACEPTADA`, sin implicar inscripción definitiva?
- ¿El filtro de colaborador representa la cartera actual y M01 debe quedar como no aplicable para una cartera individual?
- ¿Los cuatro filtros, los estados vacíos y los permisos cumplen lo esperado?

## 8. Dependencias para la aceptación integral

| Ticket | Responsable según Jira exportado | Requisito para EQ-190 |
|---|---|---|
| EQ-186 | Sebastián | Consultas agregadas/catálogo de cupos |
| EQ-187 | Sebastián | Endpoint de conteos y filtros |
| EQ-188 | Sebastián | Endpoint de seis métricas |
| EQ-189 | Leonel | Tablero productivo y autorización |

Cuando estas tareas se integren a `main`, ampliar este archivo con evidencias HTTP/PostgreSQL/UI, repetir los oráculos contra los endpoints reales y completar la sesión de PO. No cerrar EQ-190 como aceptación integral antes de ello.

## 9. Criterios de salida

- [ ] Prueba automatizada EQ-190 pasa localmente.
- [ ] Regresión completa y lint pasan.
- [ ] GitHub Actions queda en verde tras el PR.
- [ ] Se validan endpoints reales y permisos después de integrar EQ-186–188.
- [ ] Se valida el frontend productivo después de integrar EQ-189.
- [ ] El PO ratifica fórmulas, cupos, filtros y resultados.
- [ ] Se adjunta evidencia verificable de aceptación.

**Estado de cierre de esta entrega:** base de pruebas de reglas/prototipo preparada; aceptación productiva y aprobación del PO pendientes.
