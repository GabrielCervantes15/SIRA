# EQ-128 · Registro de validación y cierre

**Proyecto:** SIRA · Sprint 3  
**Ticket:** EQ-128 — HU4-2 · Prototipo del centro de mensajería  
**Historia padre:** EQ-116 — HU 4: Centro de mensajería híbrida y transición IA-humano  
**Responsable:** Nomar Alberto Limón Quintero  
**Estimación:** 3 puntos  
**Tipo de entrega:** prototipo navegable, aislado de producción

## 1. Resultado

El prototipo de EQ-128 queda preparado como referencia visual y funcional para la implementación posterior. Nomar confirmó la revisión en navegador de los ocho escenarios visuales derivados de las capturas compartidas y señaló que todos fueron comprobados.

La validación se realizó contra las ocho capturas de referencia proporcionadas en la conversación de trabajo. No se dispuso del archivo editable de Figma, por lo que esta revisión valida la composición observable y los comportamientos representados, no las medidas internas o los componentes editables del archivo fuente.

## 2. Matriz de las ocho referencias

| # | Contexto | Escenario | Vista | Validación |
|---:|---|---|---|---|
| 1 | Contacto | Envío bloqueado | Pantalla completa | Aprobado por Nomar |
| 2 | Contacto | Envío bloqueado | Integrada | Aprobado por Nomar |
| 3 | Contacto | Intervención humana | Integrada | Aprobado por Nomar |
| 4 | Contacto | Mensajes automáticos | Integrada | Aprobado por Nomar |
| 5 | Historial | Envío bloqueado | Pantalla completa | Aprobado por Nomar |
| 6 | Historial | Intervención humana | Integrada | Aprobado por Nomar |
| 7 | Historial | Intervención humana | Pantalla completa | Aprobado por Nomar |
| 8 | Historial | Mensajes automáticos | Integrada | Aprobado por Nomar |

### Comprobaciones específicas confirmadas

- El centro se abre desde el icono global de Mensajes; no se agrega un acceso duplicado.
- La vista integrada conserva el dashboard de Aspirantes como fondo.
- La vista de pantalla completa ocupa el área de trabajo y conserva la lista de conversaciones.
- En el escenario de envío bloqueado, el aviso se muestra y el campo de escritura permanece visible, pero deshabilitado.
- El botón de envío también permanece deshabilitado cuando no se cumplen las condiciones.
- En intervención humana se identifica la participación del colaborador y el estado de atención.
- Los controles de demostración están identificados como exclusivos del prototipo y no forman parte de la interfaz final.

## 3. Escenarios funcionales adicionales

Además de las ocho referencias visuales, el prototipo permite revisar:

- Solicitud humana pendiente (`PENDIENTE_ASESOR`).
- Conversación sin colaborador asignado y acceso de administrador autorizado del mismo campus.
- Rechazo de acceso para un actor sin permisos.
- Conversación cerrada en modo de consulta, sin envío ni acción para cerrarla.
- Toma de conversación y devolución explícita a la IA.
- Bloqueo de escritura cuando la primera respuesta `BOT_IA` no está confirmada como `ENVIADO`.

## 4. Reglas funcionales representadas

Las reglas se mantienen alineadas con `docs/decisiones/EQ-127_HU4-1_definicion_funcional.md`:

- `ACTIVA`: IA habilitada para FAQ; no existe solicitud humana pendiente.
- `PENDIENTE_ASESOR`: existe solicitud humana; la IA puede seguir respondiendo FAQ mientras espera.
- `EN_ATENCION_HUMANA`: un actor autorizado tomó la conversación; la IA queda pausada.
- `CERRADA`: solo consulta; no se ofrece acción de cierre ni se permite responder.
- Abrir el chat no equivale a tomar la conversación.
- La IA se pausa al ejecutar «Tomar conversación» y se reanuda mediante «Devolver a la IA».
- La primera respuesta `BOT_IA` debe quedar confirmada como `ENVIADO` para desbloquear la caja, además de cumplirse las condiciones de estado y permisos.
- La intervención administrativa es temporal y respeta el campus y los permisos.
- Una conversación sin asignación vuelve a `PENDIENTE_ASESOR` en la bandeja sin asignar al terminar la intervención administrativa.

El preset «Mensajes automáticos» representa `ACTIVA` cuando no existe solicitud humana pendiente. `PENDIENTE_ASESOR` cuenta con un escenario funcional separado. «Contacto» e «Historial» son contextos de consulta, no estados.

## 5. Evidencia técnica

Pruebas reportadas para el ZIP actualizado de SIRA y el prototipo:

| Verificación | Resultado |
|---|---:|
| Pruebas específicas del prototipo EQ-128 | 20/20 aprobadas |
| Suite general de SIRA (`npm test`) | 464/464 aprobadas |
| Lint (`npm run lint`) | 160 archivos sin errores |
| Smoke test del servidor Node.js | HTTP 200 en `/` y `/app.js` |
| Dependencias nuevas | Ninguna |

Comandos reproducibles desde la raíz del repositorio:

```powershell
node --test prototipos/centro-mensajeria/pruebas.js
npm test
npm run lint
node prototipos/centro-mensajeria/servidor.js
```

Abrir `http://localhost:8000/`. Detener el servidor con `Ctrl+C`.

## 6. Alcance excluido de EQ-128

El prototipo no implementa:

- Conexión real a WhatsApp Cloud API.
- Persistencia ni consulta de conversaciones reales.
- Endpoints REST, webhooks o SSE.
- Autenticación y autorización productivas.
- Migraciones ni cambios de base de datos.
- Auditoría persistida ni envío real de mensajes.

La integración del icono global y de los componentes productivos queda en los tickets de implementación correspondientes (incluidos EQ-140, EQ-141 y EQ-142, según la planeación del Sprint 3). EQ-128 entrega la referencia navegable y los comportamientos demostrativos.

## 7. Archivos del entregable

- `prototipos/centro-mensajeria/index.html`
- `prototipos/centro-mensajeria/estilos.css`
- `prototipos/centro-mensajeria/app.js`
- `prototipos/centro-mensajeria/reglas.js`
- `prototipos/centro-mensajeria/pruebas.js`
- `prototipos/centro-mensajeria/servidor.js`
- `docs/EQ-128_Guia_prototipo.md`
- `docs/EQ-128_Validacion_y_cierre.md`

## 8. Criterio de cierre

El entregable cubre el alcance de prototipo navegable de EQ-128, los ocho escenarios visuales fueron revisados por el responsable y las verificaciones automatizadas reportan resultados satisfactorios.

**Estado recomendado:** listo para revisión final del equipo y transición de EQ-128 a «Hecho», una vez que los cambios estén incorporados a la rama de trabajo y el equipo confirme la recepción del entregable.

No se afirma que el ticket ya esté cerrado en Jira. La transición debe realizarse manualmente por una persona con permisos en el tablero.
