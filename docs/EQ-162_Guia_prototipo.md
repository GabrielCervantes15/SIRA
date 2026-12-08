# EQ-162 · HU5-2 — Prototipo del panel de alertas

## Alcance
Prototipo independiente, basado en la captura Figma «Aspirantes - Mensajes automáticos» compartida por el equipo y en `docs/EQ-161_HU5-1_definicion_funcional.md`. Mantiene el panel de alertas en la columna izquierda del dashboard. La tabla de monitoreo, navegación y mensajes automáticos son contexto visual estático; los datos de la demostración son ficticios. No se modifica la aplicación productiva, API, base de datos ni WhatsApp.

## Ejecutar
Desde la raíz de SIRA, con Node.js 20 o superior:

```bash
node prototipos/panel-alertas/servidor.js
```

Abrir http://localhost:8002. Para otro puerto: `PORT=8003 node prototipos/panel-alertas/servidor.js`. No requiere Docker ni instalar dependencias. Ctrl+C detiene el servidor.

## Diseño y decisiones
- Tarjeta blanca, bordes grises, título con campana amarilla, contador rojo, lista con desplazamiento independiente y menú de tres puntos. Colores azules basados en el frontend y la captura.
- Cada tarjeta abre el chat simulado del aspirante correcto; su menú incluye Abrir conversación, Ver expediente, Ver detalle y Descartar alerta. El detalle presenta creación, origen y, cuando corresponde, último mensaje entrante, con zona America/Hermosillo.
- Orden inicial: solicitud humana, contingencia del bot, inactividad; más antiguas primero en cada grupo (RN-HU5-11). El menú general ofrece una vista temporal por antigüedad global, que es una propuesta de interfaz a validar con el PO; no cambia el orden inicial exigido. «Ordenar por prioridad» lo restaura.
- Marcar todas como vistas y mostrar solo no vistas son operaciones de interfaz propuestas. No cambian el estado funcional ni el contador de pendientes. «Mostrar todas las pendientes» desactiva el filtro. No se incluye una opción redundante de «solo no atendidas», pues el panel siempre contiene solo pendientes.
- Descartar requiere confirmación. El descarte reduce el contador y genera historial simulado en el expediente. La repetición de la misma ID simulada no la recupera. No sustituye la deduplicación por ocurrencia funcional del backend.
- La atención simulada exige tomar la conversación (solicitud humana) o confirmar ENVIADO (contingencia e inactividad). Abrir o leer no equivale a atender.
- El selector de cartera simula aislamiento de alertas, no constituye una frontera de seguridad. No se implementan permisos de servidor en el prototipo.

## Verificación manual
| Acción | Resultado esperado |
|---|---|
| Abrir página | 4 pendientes para Edgar; solicitud humana primero (Daniel y Mariana), contingencia (Diego), inactividad (Valeria). |
| Clic sobre Daniel | Chat simulado de Daniel, 4 pendientes. |
| Pulsar «Simular tomar conversación» | 3 pendientes; alerta atendida. |
| Restablecer; abrir menú de Daniel y Ver detalle | Fecha de creación y origen, motivo principal y complementario. No reduce el contador. |
| Descartar alerta y Cancelar | Continúan 4 pendientes. |
| Descartar alerta y confirmar | Quedan 3 pendientes; expediente muestra descarte simulado. |
| Marcar todas como vistas | El contador sigue en 3. |
| Mostrar solo no vistas | Lista vacía; contador sigue en 3. Mostrar todas las pendientes recupera la lista. |
| Ordenar por antigüedad / prioridad | Cambia vista temporal; prioridad restaura el orden definido. |
| Cambiar cartera a Ana | 1 pendiente, sin alertas de Edgar. |
| Restablecer; simular nueva alerta dos veces | 5 pendientes en ambos casos, sin duplicado. |
| Seleccionar Cargando / Error / Sin alertas | Estados correspondientes; Reintentar recupera la lista. |
| Restablecer; abrir chat de Diego y simular envío fallido | Permanece pendiente; simular envío confirmado reduce el contador. |
| Reducir el ancho a 390 px | Columna de alertas arriba, tabla desplazable horizontalmente, sin desbordamiento general. |

## Pruebas automatizadas
```bash
node --test test/eq162-prototipo-alertas.test.js
npm run lint
```
Las seis pruebas verifican reglas del prototipo (orden, cartera, fecha, descarte, atención y cierre); no son pruebas de integración ni E2E del backend.

## Entrega y DoD
- [x] Prototipo navegable con menú contextual, menú general y modal.
- [x] Reglas de demostración y pruebas unitarias.
- [x] Documentación de ejecución y revisión.
- [ ] Validar visualmente y aprobar opciones propuestas con PO/equipo.
- [ ] Revisión por par y PR a main.
- [ ] Implementación productiva e integración de HU5 en tickets correspondientes.
