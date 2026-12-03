# EQ-128 · HU4-2 — Prototipo del centro de mensajería

**Proyecto:** SIRA · Sprint 3
**Ticket:** EQ-128
**Historia padre:** EQ-116 — HU 4: Centro de mensajería híbrida y transición IA-humano
**Responsable:** Nomar Alberto Limón Quintero
**Estimación Jira:** 3 puntos
**Tipo de entregable:** prototipo navegable; no es implementación productiva.

## 1. Objetivo

Representar el centro de mensajería híbrida de SIRA a partir de las ocho capturas de referencia compartidas para EQ-128. El prototipo permite revisar la lista de conversaciones, el panel de chat, los estados de atención, la caja bloqueada/habilitada, la bandeja sin asignar, las acciones autorizadas y los dos modos de visualización: ventana integrada y pantalla completa.

La referencia visual son las capturas de Figma compartidas por Nomar en la conversación de trabajo. No se afirma que se haya inspeccionado el archivo fuente de Figma ni sus componentes editables. Las dimensiones y estilos son una aproximación visual basada en esas capturas y en los tokens existentes de SIRA.

El dashboard que queda detrás del chat es una maqueta HTML/CSS de la pantalla visible en las capturas (bienvenida, Mensajes automáticos y Alertas). No se carga dentro de un `iframe` la pantalla productiva: en el ZIP de trabajo, `frontend/index.html` corresponde a la vista Monitoreo con tabla, distinta de la composición mostrada en las referencias. Esta maqueta permite validar el overlay sin alterar el frontend productivo.

El documento EQ-127 registra las decisiones funcionales consolidadas por Nomar y deja pendiente la validación formal del Product Owner. Este prototipo las representa como base de revisión; no declara que EQ-127 o el diseño hayan recibido aprobación formal del PO.

## 2. Alcance de EQ-128

Incluye:

- Acceso al centro únicamente mediante el icono global de Mensajes en la barra superior de SIRA.
- Ventana integrada sobre el dashboard de Aspirantes.
- Expansión a pantalla completa y regreso a ventana integrada.
- Lista de conversaciones con búsqueda, selección, vista previa, fecha e indicador de no leídos.
- Encabezado de conversación con avatar, nombre y programa.
- Burbujas diferenciadas para ASPIRANTE, BOT_IA y COLABORADOR.
- Representación de ACTIVA, PENDIENTE_ASESOR, EN_ATENCION_HUMANA y CERRADA.
- Campo de escritura siempre visible; deshabilitado antes de la primera respuesta BOT_IA confirmada como ENVIADO, en conversaciones cerradas, ante falta de permiso o mientras otro actor humano conserva el control.
- Acciones de tomar conversación, devolver a la IA e intervención administrativa temporal, según rol y campus.
- Escenario de bandeja sin asignar y rechazo de acceso no autorizado.

No incluye:

- Conexión real a WhatsApp Cloud API.
- Persistencia o consulta de conversaciones reales.
- Endpoints REST, webhook, SSE, migraciones ni cambios de base de datos.
- Autenticación real, permisos consultados en servidor o auditoría persistida.
- Envío de archivos, selector real de emojis o búsqueda real en el historial.
- Implementación del icono global en el frontend productivo. En este ticket se representa únicamente dentro del prototipo; la implementación real del icono corresponde a EQ-140.

## 3. Referencias visuales representadas

| Referencia | Contexto | Estado mostrado | Vista |
|---|---|---|---|
| 1 | Contacto | Envío bloqueado | Pantalla completa |
| 2 | Contacto | Envío bloqueado | Integrada |
| 3 | Contacto | Intervención humana | Integrada |
| 4 | Contacto | Mensajes automáticos | Integrada |
| 5 | Historial | Envío bloqueado | Pantalla completa |
| 6 | Historial | Intervención humana | Integrada |
| 7 | Historial | Intervención humana | Pantalla completa |
| 8 | Historial | Mensajes automáticos | Integrada |

Los controles superiores identificados como «Controles de demostración» son exclusivos del prototipo. Permiten recorrer las ocho referencias y los escenarios funcionales adicionales sin agregar controles de diseño al producto final.

## 4. Reglas funcionales representadas

Las reglas se toman de `docs/decisiones/EQ-127_HU4-1_definicion_funcional.md`:

- Estados: `ACTIVA`, `PENDIENTE_ASESOR`, `EN_ATENCION_HUMANA` y `CERRADA`.
- Abrir el chat no toma la conversación ni pausa la IA.
- La IA puede responder FAQ en `ACTIVA` y `PENDIENTE_ASESOR`; se pausa en `EN_ATENCION_HUMANA`.
- El colaborador asignado puede tomar una conversación `PENDIENTE_ASESOR`.
- Un administrador requiere permiso explícito de intervención y pertenecer al mismo campus. Su intervención es temporal.
- Si no había colaborador asignado, la intervención administrativa termina devolviendo la conversación a `PENDIENTE_ASESOR` en la bandeja sin asignar; no duplica la alerta.
- Una reasignación permanente no se realiza desde el chat; corresponde a HU6.
- La caja se desbloquea únicamente cuando la primera salida `BOT_IA` está confirmada como `ENVIADO` por webhook. Un HTTP 200 de aceptación, `PENDIENTE` o `FALLIDO` no desbloquean.
- La caja también respeta el estado, los permisos y quién conserva el control humano.
- `CERRADA` se muestra en modo de consulta, sin acción para cerrar ni responder.

## 5. Comportamiento del prototipo

### Acceso y vistas

1. La vista inicia en el dashboard de Aspirantes.
2. El usuario abre el centro con el icono de chat ubicado en la barra superior.
3. El chat aparece integrado sobre el dashboard.
4. El control de expandir lleva a pantalla completa; el mismo control devuelve a la vista integrada.
5. El icono global cierra/abre el centro; no se agrega un segundo acceso dentro del dashboard.

### Caja de escritura

- **Bloqueada:** el campo permanece visible, pero deshabilitado cuando la primera salida `BOT_IA` aún no está confirmada como `ENVIADO`.
- **Desbloqueada:** se habilita en la simulación cuando la primera salida `BOT_IA` tiene estado `ENVIADO`, el actor tiene acceso y no existe otro actor humano con el control.
- **Cerrada:** el campo permanece visible y deshabilitado.
- **Sin asignar:** el administrador autorizado debe tomar la intervención temporal antes de escribir.

### Toma y devolución

- En una solicitud pendiente, el menú de tres puntos muestra «Tomar conversación» para el colaborador asignado o el administrador autorizado.
- Al tomarla, el prototipo cambia a `EN_ATENCION_HUMANA` y muestra que la IA está pausada.
- «Devolver a la IA» restaura `ACTIVA` para el flujo normal del colaborador.
- En intervención administrativa temporal, se restaura el estado previo; si no había responsable, vuelve a la bandeja sin asignar en `PENDIENTE_ASESOR`.

El envío de un mensaje en los escenarios automáticos/pediente muestra una confirmación de toma de control y simula la transición a atención humana. Es una interacción de demostración basada en la pausa de IA al intervenir; el contrato productivo exacto de envío corresponde a EQ-135 y no se implementa aquí.

## 6. Cómo ejecutar

Desde la raíz del repositorio, con Node.js 20 o superior:

```powershell
node prototipos/centro-mensajeria/servidor.js
```

Abrir en el navegador:

```text
http://localhost:8000/
```

El servidor está incluido en el prototipo y utiliza únicamente módulos nativos de Node.js. No requiere Python ni instalar dependencias. Para detenerlo, presionar `Ctrl + C`.

Para ejecutar las pruebas de reglas y del contrato visual:

```powershell
node --test prototipos/centro-mensajeria/pruebas.js
```

También se puede usar `PORT=8080` (o `$env:PORT=8080` en PowerShell) antes de iniciar el servidor si el puerto 8000 está ocupado.

## 7. Cómo revisar las ocho referencias

En «Controles de demostración», seleccionar una opción del grupo «Ocho referencias compartidas». Después, pulsar el icono global de Mensajes para abrir el centro. La vista y el escenario se pueden cambiar con el selector, sin modificar archivos.

Escenarios funcionales adicionales:

- **Solicitud humana pendiente:** prueba el menú «Tomar conversación».
- **Bandeja sin asignar:** por defecto usa un administrador autorizado del mismo campus. Cambiar el actor a administrador sin permiso debe mostrar acceso denegado.
- **Conversación cerrada:** permite consultar el historial, sin habilitar el compositor ni ofrecer un botón de cierre.

## 8. Archivos

- `prototipos/centro-mensajeria/index.html`
- `prototipos/centro-mensajeria/estilos.css`
- `prototipos/centro-mensajeria/app.js`
- `prototipos/centro-mensajeria/reglas.js`
- `prototipos/centro-mensajeria/pruebas.js`
- `prototipos/centro-mensajeria/servidor.js`
- `docs/EQ-128_Guia_prototipo.md`

## 9. Pendientes de validación visual

- Comparar dimensiones y espaciados exactos con el archivo editable de Figma si se comparte el enlace.
- Confirmar si el estado «Mensajes automáticos» corresponde a `ACTIVA` o `PENDIENTE_ASESOR` en la nomenclatura final de HU4.
- Confirmar con PO/equipo el comportamiento exacto del envío manual cuando la conversación todavía está en `ACTIVA`; el prototipo lo representa como toma de control para evitar respuestas paralelas.
- Validar si el contador de conversaciones no leídas y el comportamiento de reconexión se muestran en EQ-128 o quedan para EQ-140.

## 10. Ajustes visuales de la revisión

- La ventana integrada comienza debajo de la barra de controles de demostración y de la navegación de SIRA; ya no queda cubierta por la barra superior.
- El dashboard de referencia presenta las tarjetas de Mensajes automáticos y Alertas en una sola columna, como en las capturas compartidas.
- El encabezado de conversación tiene un identificador explícito para que la lógica de permisos pueda mostrarlo u ocultarlo sin errores.
- La selección de otra conversación vuelve a renderizar encabezado, mensajes, estado y permisos.
- El avatar de `BOT_IA` utiliza un icono de asistente en lugar de un carácter provisional.

## 11. Estado del entregable

Prototipo local y navegable preparado para una nueva revisión visual de Nomar. No se han modificado módulos de producción, no se han agregado endpoints ni migraciones y no se ha realizado commit o push. EQ-128 no debe cerrarse hasta validar las ocho referencias y resolver los pendientes indicados.
