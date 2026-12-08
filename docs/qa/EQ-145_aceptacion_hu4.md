# EQ-145 · HU4-19 — E2E, seguridad y aceptación con el PO

**Estado:** entrega parcial de QA; aceptación integral pendiente.  
**Base:** `dec13f3`, ZIP compartido el 08/12/2026.  
**Referencias:** EQ-127 (`docs/decisiones/EQ-127_HU4-1_definicion_funcional.md`), EQ-121 (`docs/decisiones/EQ-121_BASE-12_refinamiento_sprint3.md`), plan de pruebas y Jira exportado el 08/12/2026.

## 1. Alcance y ejecución

Cuatro recorridos automatizados en `test/eq145-hu4-e2e.test.js`. Se usa el servidor HTTP de SIRA, bus y repositorios reales en memoria, proveedor WhatsApp simulado, sesiones y datos semilla. No se contacta a Meta. El cierre de conversación se prepara mediante el repositorio, no mediante una acción de usuario inexistente. R4 ejecuta las funciones de renderizado del expediente HU3 en un DOM mínimo de prueba; no es una prueba de navegador ni del frontend final HU4.

```powershell
$env:WHATSAPP_MOCK_ENABLED = "true"
$env:AUTH_MOCK_ENABLED = "true"
$env:REGISTRO_ESCOLAR_MOCK_ENABLED = "true"
node --test test/eq145-hu4-e2e.test.js
npm test
npm run lint
```

Resultados observados en Node.js 22.16.0, entorno Linux de revisión: 4/4 nuevas, 570/570 en la suite completa, 0 fallidas, 0 omitidas, lint 205 archivos sin errores. CI de esta entrega, PostgreSQL y navegador productivo no ejecutados en este entorno. El workflow existente detecta las pruebas automáticamente.

| Recorrido | Resultado observado | Límite |
|---|---|---|
| R1: webhook, reutilización y conversación cerrada | Aprobado: conserva el historial anterior y crea una conversación ACTIVA nueva | No cubre colisiones concurrentes ni múltiples abiertas históricas |
| R2: firma y reentrega | Aprobado: firma ausente/alterada rechazada; un mensaje persistido y un incremento de no leídos | Dos publicaciones del evento semántico; estados de entrega pendientes |
| R3: cartera y sesión | Aprobado: lista disjunta, GET/POST ajeno 403, sin sesión 401, mensaje vacío 400, sin modificación tras rechazo, logout | Endpoints existentes de Monitoreo, no endpoints finales ni SSE |
| R4: XSS en contenido de chat | Aprobado: JSON y renderizador HU3 conservan texto literal sin innerHTML | DOM mínimo, no navegador ni otras superficies de renderizado |

## 2. Trazabilidad EQ-121

| Criterio | Estado | Evidencia o dependencia |
|---|---|---|
| HU4-C01 | Parcial | R3 verifica cartera; EQ-133, 139–143: historial incremental, lectura, UI y reconexión |
| HU4-C02 | Pendiente | EQ-132, 134, 142: confirmación ENVIADO de BOT_IA y bloqueo servidor, conforme a EQ-127 (prevalece sobre el refinamiento inicial) |
| HU4-C03 | Pendiente | EQ-135, 142: tomar, pausar, enviar, devolver y auditar |
| HU4-C04 | Parcial | R1/R2 prueban entrada; EQ-136, 137, 154: detección, FAQ, contingencia y alerta |
| HU4-C05 | Pendiente | EQ-138: horario y siguiente apertura HU9 |
| HU4-C06 | Parcial | R2: almacenamiento idempotente, no efectos completos ni transiciones de entrega (EQ-132) |
| HU4-C07 | Parcial | R3/R4: REST actual y renderizador HU3; EQ-133, 135, 139, 141: seguridad final, campus, SSE y navegador |

## 3. Matriz EQ-127 (29 criterios)

| CA | Descripción | Estado y evidencia/dependencia |
|---|---|---|
| 01 | Reutilizar conversación abierta | Aprobado en memoria y HTTP, R1 |
| 02 | Mensaje a conversación cerrada | Aprobado en memoria y HTTP, R1 |
| 03 | No duplicar conversaciones abiertas | Parcial: R1/R2 secuenciales; inconsistencias históricas y concurrencia pendientes |
| 04 | Solicitud explícita humana | Pendiente EQ-136 |
| 05 | IA mientras espera | Pendiente EQ-137 |
| 06 | No duplicar alerta durante espera | Pendiente EQ-136/HU5; hallazgo H1 |
| 07 | Nuevo ciclo de solicitud | Pendiente EQ-135/136 |
| 08 | Toma explícita | Pendiente EQ-135 |
| 09 | No responder en paralelo | Pendiente EQ-135/137 |
| 10 | Devolver a IA | Pendiente EQ-135/142 |
| 11 | Frase ambigua | Pendiente EQ-136 |
| 12 | Negación y lista blanca | Pendiente EQ-136 |
| 13 | Normalización | Pendiente EQ-136 |
| 14 | FAQ y solicitud humana combinadas | Pendiente EQ-136/137 |
| 15 | FAQ fuera de horario | Pendiente EQ-137/138 |
| 16 | Apertura mismo día | Pendiente EQ-138 |
| 17 | Apertura posterior | Pendiente EQ-138 |
| 18 | Sin apertura encontrada | Pendiente EQ-138 |
| 19 | Primera respuesta automática ENVIADO | Pendiente EQ-132/134 |
| 20 | HTTP 200 no desbloquea | Pendiente EQ-134 |
| 21 | Solicitud antes de primera respuesta | Pendiente EQ-134/136/137 |
| 22 | Colaborador sin asignación | Pendiente EQ-133/136 |
| 23 | Administrador mismo campus y permiso | Pendiente EQ-133/135 |
| 24 | Acceso administrativo no autorizado | Pendiente EQ-133/135; R3 solo cubre colaboradores |
| 25 | Intervención administrativa con asignación | Pendiente EQ-135 |
| 26 | Intervención administrativa sin asignación | Pendiente EQ-135/136 |
| 27 | Reasignación permanente mediante HU6 | Pendiente integración final HU4/HU6 |
| 28 | Cerrada sin botón | Pendiente EQ-141/142; R1 prepara cierre sin UI |
| 29 | Auditoría administrativa | Pendiente EQ-135/133 |

## 4. Hallazgos y riesgos

- **H1 — Idempotencia de efectos:** una reentrega firmada del mismo `whatsappMessageId` conserva el ID, el mensaje y el contador, pero publica dos eventos `mensajeria.respuesta_recibida`. R2 registra el diagnóstico sin afirmar que HU4-C06 esté satisfecho por completo. Coordinar corrección con Gabriel (EQ-131/136) y consumidores de HU5. Repetir la prueba y exigir una sola ocurrencia funcional cuando se corrija el productor/consumidor.
- **H2 — Chat provisional y canónico separados:** el webhook escribe en `moduloMensajeria`, mientras los endpoints `/api/monitoreo/.../conversacion` leen/escriben el repositorio de Monitoreo. No se ha acreditado que el mensaje entrante aparezca en el chat productivo. El POST provisional guarda un mensaje ENVIADO sin aplicar explícitamente la regla de desbloqueo de EQ-127; no debe confundirse con envío real ni aprobación de EQ-134/135. Coordinar con Gabriel y Leonel.
- **H3 — XSS parcial:** JSON literal no basta para garantizar seguridad. R4 verifica las funciones actuales de HU3; repetir en navegador con el frontend definitivo, incluyendo lista, historial, vista previa, buscador y notificaciones. No ejecutar código externo; usar marcador local de prueba y comprobar que no se active.

## 5. Guion de aceptación pendiente (cuando estén listas las dependencias)

1. Colaborador A abre centro global y expediente; verifica identidad, origen, estado, paginación, no leídos y reconexión. Colaborador B intenta acceder por ID y canal SSE, sin obtener contenido. Probar administrador de mismo campus con y sin permiso, y otro campus. Verificar auditoría.
2. Simular aspirante sin primera respuesta BOT_IA confirmada ENVIADO; intentar enviar directamente por HTTP y UI. Confirmar bloqueo con PENDIENTE/FALLIDO y con HTTP 200 sin confirmación. Confirmar desbloqueo solo al recibir el estado ENVIADO.
3. Solicitar humano con expresión aprobada, variante normalizada, negación y frase ambigua; verificar un ciclo, una alerta, FAQ en espera y ausencia de duplicados. Tomar explícitamente, enviar, comprobar pausa, devolver a IA y repetir solicitud para nuevo ciclo. Probar casos sin asignación e intervención administrativa temporal.
4. Probar pregunta con/sin coincidencia HU10, solicitud combinada, fuera de horario y siguiente apertura (mismo día, otro día, sin apertura en 7 días). Usar reloj controlable America/Hermosillo. Verificar que no se inventen respuestas ni fechas.
5. Enviar texto sintético con caracteres HTML en el simulador; verificar visualmente que no se creen elementos ni se ejecute el marcador local. Repetir reentrega y estados de entrega, incluyendo orden invertido. Comprobar conservación de historial, ausencia de dobles efectos y protección en todos los endpoints.
6. Repetir recorridos sobre ambiente integrado, registrar evidencia de CI, navegador y PostgreSQL. No registrar secretos ni datos reales de aspirantes.

## 6. Registro de aceptación

Fecha: pendiente. Participantes/PO: pendiente. Ambiente y commit final: pendiente. Evidencias: pendiente. Resultado y observaciones: pendiente. Aprobación del PO: no obtenida. No cerrar EQ-145 como aceptación integral solo por el resultado de estas cuatro pruebas. Completar dependencias y aplicar DoD del equipo.
