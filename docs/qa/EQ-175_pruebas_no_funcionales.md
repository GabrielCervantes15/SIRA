# EQ-175 · QA-3 — Pruebas no funcionales: seguridad, rendimiento y usabilidad

**Proyecto:** SIRA · Equipo 4 · Sprint 3  
**Ticket:** EQ-175 · **Estimación Jira:** 5 puntos  
**Responsable Jira:** Nomar Alberto Limón Quintero  
**Fuente Jira:** `Jira(20261209-163016).csv`  
**Commit base de `main`:** `548cdb1`  
**Fecha de ejecución:** 9 de diciembre de 2026  
**Estado de aceptación:** técnico parcial; falta sesión de usabilidad con personas reales y validación PostgreSQL/HTTPS de despliegue.

> Esta evidencia se limita al código y al entorno que se ejecutaron. No certifica producción, Active Directory real, WhatsApp Cloud API, PostgreSQL ni la aceptación del PO.

## 1. Objetivo y alcance

Comprobar aspectos no funcionales de SIRA en tres frentes:

1. **Seguridad:** autenticación, autorización por rol, aislamiento de cartera, manejo de cookies y cabeceras HTTP.
2. **Rendimiento:** comportamiento de las consultas principales de Monitoreo con conjuntos sintéticos de 2,000 y 10,000 aspirantes.
3. **Usabilidad:** preparar y ejecutar una evaluación guiada de las pantallas con personas que representen los roles de administrador y colaborador.

Se respetan los límites del plan de pruebas `docs/qa/plan-pruebas.md`: no se inventa un SLA, no se equipara un repositorio en memoria con PostgreSQL y no se registra aceptación del PO sin evidencia.

## 2. Entorno y reproducibilidad

| Elemento | Valor de esta ejecución |
|---|---|
| Commit base | `548cdb1` |
| Node.js | `v22.16.0` |
| Runner | `node:test` |
| Persistencia de pruebas de seguridad | Repositorios en memoria |
| Persistencia de medición | `RepositorioMonitoreoMemoria` |
| Docker | No utilizado |
| PostgreSQL | No ejecutado |
| Servicios externos | No utilizados |
| Datos | Usuarios, aspirantes y mensajes sintéticos |
| Navegador / usuarios reales | Pendiente de ejecución manual en laptop |

Comandos:

```powershell
node --test test/eq175-seguridad.test.js
node scripts/eq175-rendimiento.js
npm test
npm run lint
```

La medición acepta tamaños personalizados:

```powershell
node scripts/eq175-rendimiento.js 2000 10000
```

También se puede cambiar la cantidad de muestras (mínimo 10, máximo 500):

```powershell
$env:EQ175_MUESTRAS = "50"
node scripts/eq175-rendimiento.js 2000 10000
```

El script genera o actualiza `docs/qa/evidencias/EQ-175_rendimiento.json`.

## 3. Seguridad

### 3.1 Casos automatizados

Archivo: `test/eq175-seguridad.test.js`.

| Caso | Verificación | Resultado |
|---|---|---|
| S1 | Rutas protegidas rechazan solicitudes sin sesión (401). | Aprobado |
| S2 | Un colaborador no accede a APIs administrativas (403). | Aprobado |
| S3 | Cookie de sesión `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age`; respuestas no cacheables y cabeceras de seguridad. | Aprobado |
| S4 | Cookie con codificación inválida se rechaza como sesión inválida (401), sin provocar HTTP 500. | Aprobado |
| S5 | Expediente, historial y conversación ajenos a la cartera devuelven 403. | Aprobado |
| S6 | Una cadena con sintaxis tipo SQL se trata como texto y no amplía la cartera en el repositorio en memoria. | Aprobado |

**Resultado de la suite específica:** 6/6 aprobadas.

### 3.2 Corrección incorporada

Durante la inspección se encontró que `cookiesDe(req)` ejecutaba `decodeURIComponent` sin capturar `URIError`. Una cookie malformada podía provocar un HTTP 500 al consultar la sesión.

Se corrigió `src/servidor.js` para descartar únicamente el valor de cookie malformado y continuar procesando las demás cookies. La sesión ausente o inválida responde ahora 401. La regresión está cubierta por S4.

También se agregaron a respuestas JSON y archivos estáticos estas cabeceras:

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

### 3.3 Observaciones de endurecimiento pendientes

| Hallazgo | Estado / recomendación |
|---|---|
| Política CSP | No se encontró `Content-Security-Policy` en el servidor activo `src/servidor.js`. El archivo legado `src/servidor/servidor.js` sí contiene una política, pero `src/index.js` importa `src/servidor.js`. Definir y probar CSP antes de activarla para no romper recursos del frontend. |
| HSTS | No se emite desde el servidor local. Configurarlo en el proxy/reverse proxy cuando el despliegue esté detrás de HTTPS. No activarlo en HTTP local. |
| Intentos de login | No se encontró limitación de intentos/rate limiting en el servidor activo. Evaluar límite por cuenta/IP y respuesta de bloqueo sin revelar si la cuenta existe. |
| CSRF | La cookie usa `SameSite=Lax`, pero no se encontró validación explícita de `Origin`/token CSRF para operaciones que cambian estado. Revisar el modelo de despliegue y agregar protección si el frontend/API comparte cookies entre orígenes. |
| SQL injection real | El caso S6 usa el repositorio en memoria. No acredita seguridad de consultas PostgreSQL; esa validación requiere ejecutar el adaptador con PostgreSQL y revisar parámetros SQL. |
| Identidad institucional | Las pruebas usan el proveedor simulado. No certifican Active Directory/Kerberos real. |

Los puntos de esta tabla son pendientes de endurecimiento o de validación de infraestructura; no se reportan como vulnerabilidades explotadas.

## 4. Rendimiento

### 4.1 Metodología

El script `scripts/eq175-rendimiento.js` crea datos sintéticos deterministas y ejecuta directamente el `RepositorioMonitoreoMemoria`.

- Volúmenes: 2,000 y 10,000 aspirantes.
- Una cartera de colaborador contiene todos los registros para medir el caso de mayor volumen en memoria.
- 5 ejecuciones de calentamiento por operación.
- 30 muestras medidas por operación.
- Se reportan p50, p95 y máximo.
- Operaciones: listado paginado, filtros combinados, búsqueda por nombre y detalle por ID.
- Las llamadas son secuenciales y directas; no son HTTP ni pruebas de concurrencia.
- No se usa PostgreSQL ni Docker.

### 4.2 Resultados observados

Los valores se guardan con mayor detalle en `docs/qa/evidencias/EQ-175_rendimiento.json`.

| Volumen | Operación | p50 | p95 | Máximo |
|---:|---|---:|---:|---:|
| 2,000 | Listado paginado | 0.923 ms | 1.191 ms | 1.520 ms |
| 2,000 | Filtros combinados | 1.140 ms | 2.613 ms | 6.102 ms |
| 2,000 | Búsqueda por nombre | 0.600 ms | 1.155 ms | 2.094 ms |
| 2,000 | Detalle por ID | 0.020 ms | 0.059 ms | 0.161 ms |
| 10,000 | Listado paginado | 4.851 ms | 7.370 ms | 9.656 ms |
| 10,000 | Filtros combinados | 5.553 ms | 7.564 ms | 9.124 ms |
| 10,000 | Búsqueda por nombre | 2.803 ms | 4.562 ms | 5.108 ms |
| 10,000 | Detalle por ID | 0.104 ms | 0.126 ms | 0.127 ms |

### 4.3 Interpretación y límites

Los resultados muestran el costo de las operaciones del repositorio en memoria en el entorno donde se ejecutó el script. **No son tiempos de respuesta HTTP ni de PostgreSQL**, y no se comparan contra un SLA porque el plan de pruebas no define un umbral aprobado.

Para completar el análisis de persistencia se necesita medir, en un entorno PostgreSQL 16:

- Listado y filtros con índices reales.
- Detalle e historial.
- Consultas agregadas cuando EQ-186/187/188 estén integradas.
- Volumen, hardware, configuración, concurrencia, p50/p95/p99 y plan `EXPLAIN ANALYZE`.

La ausencia de Docker en la laptop no impide ejecutar las pruebas actuales. La validación PostgreSQL puede realizarse posteriormente en un entorno del equipo o en CI.

## 5. Usabilidad: protocolo de ejecución con personas reales

**Estado:** preparado; no ejecutado en esta entrega. Jira indica que la evaluación requiere personas reales. No se marcan resultados ni aceptación ficticios.

### 5.1 Participantes

- Participante A: administrador.
- Participante B: colaborador.
- Moderador: integrante del equipo que observa sin guiar la solución.

No registrar contraseñas, teléfonos ni datos reales de aspirantes. Utilizar cuentas y datos de demostración.

### 5.2 Tareas

| ID | Rol | Tarea | Resultado esperado | Resultado real |
|---|---|---|---|---|
| U1 | Ambos | Iniciar sesión y reconocer su rol. | Acceso correcto y navegación acorde al rol. | Pendiente |
| U2 | Colaborador | Abrir monitoreo y localizar un aspirante de su cartera. | Encontrar el registro sin acceder a otra cartera. | Pendiente |
| U3 | Colaborador | Aplicar un filtro y restablecerlo. | Comprender el filtro y recuperar el listado. | Pendiente |
| U4 | Colaborador | Abrir expediente e historial. | Identificar información y actividades. | Pendiente |
| U5 | Administrador | Abrir listado de colaboradores. | Reconocer estado y acciones disponibles. | Pendiente |
| U6 | Administrador | Abrir Centro de Conocimiento. | Localizar preparatorias y FAQ. | Pendiente |
| U7 | Administrador | Abrir prototipo de métricas, si se incluye en la demostración. | Identificar porcentaje, denominador y filtros de demostración. | Pendiente |
| U8 | Ambos | Navegar con teclado (Tab, Enter y Escape). | Poder identificar foco, activar controles y cerrar paneles. | Pendiente |

### 5.3 Registro por participante

Completar durante la sesión:

| Campo | Participante A | Participante B |
|---|---|---|
| Rol |  |  |
| Fecha y commit probado |  |  |
| Tareas completadas / total |  |  |
| Dificultad observada |  |  |
| Dudas o errores de comprensión |  |  |
| Tiempo aproximado por tarea |  |  |
| Evidencia (captura sin datos personales) |  |  |
| Comentarios del participante |  |  |

Clasificar cada tarea como **Completada sin ayuda**, **Completada con ayuda**, **No completada** o **No aplicable**. Registrar defectos en Jira y repetir la tarea después de corregirlos.

### 5.4 Criterio de cierre de usabilidad

La actividad solo se considera ejecutada cuando haya al menos una sesión documentada con una persona real y se registren rol, commit, tareas, observaciones y defectos. La aprobación del PO es un registro separado.

## 6. Ejecución de regresión

La línea base antes de EQ-175 se ejecutó desde el commit `548cdb1`:

| Validación | Resultado base |
|---|---:|
| `npm test` | 647 aprobadas |
| `npm run lint` | 221 archivos sin errores |

Después de incorporar los seis casos EQ-175 se debe volver a ejecutar:

```powershell
node --test test/eq175-seguridad.test.js
npm test
npm run lint
```

Registrar el resultado final del equipo en esta sección después de ejecutarlo en la copia que se vaya a integrar.

## 7. Archivos de la entrega

- `src/servidor.js` — manejo seguro de cookies y cabeceras HTTP.
- `test/eq175-seguridad.test.js` — seis casos de seguridad.
- `scripts/eq175-rendimiento.js` — medición reproducible de 2,000/10,000 registros.
- `docs/qa/evidencias/EQ-175_rendimiento.json` — resultados de la ejecución.
- `docs/qa/EQ-175_pruebas_no_funcionales.md` — metodología, resultados, hallazgos y protocolo de usabilidad.

## 8. Conclusión y estado de aceptación

**Seguridad:** seis casos automatizados aprobados; se corrigió el manejo de cookie malformada y se agregaron cabeceras HTTP. Quedan observaciones de endurecimiento y validación PostgreSQL.

**Rendimiento:** medición reproducible ejecutada sobre repositorio en memoria con 2,000 y 10,000 registros. No acredita tiempos de HTTP ni base de datos.

**Usabilidad:** protocolo preparado; falta ejecutarlo con personas reales y adjuntar sus observaciones.

**Estado de EQ-175:** evidencia técnica parcial lista para revisión. No marcar el ticket como completamente aceptado hasta completar la sesión de usabilidad y decidir/documentar los pendientes de seguridad y persistencia que correspondan. No se registra aceptación del PO sin su participación.
