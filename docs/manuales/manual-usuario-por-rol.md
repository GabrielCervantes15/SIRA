# Manual de usuario por rol — SIRA

**Proyecto:** SIRA — CRM de seguimiento de aspirantes del ITSON
**Versión documental:** EQ-176 · QA-5
**Base de elaboración:** código y configuración del repositorio entregado para la revisión de EQ-176.
**Roles documentados:** `administrador` y `colaborador`.

> Este manual describe únicamente las funciones que se identifican en la implementación revisada. No convierte prototipos, pantallas de Figma, contratos futuros o endpoints no conectados a una interfaz en funcionalidades disponibles.

---

## 1. Acceso al sistema

1. Abrir la dirección del entorno proporcionado por el equipo. En desarrollo local, el backend muestra `http://localhost:3000`.
2. En la pantalla de inicio de sesión, capturar el ID institucional o correo institucional y la contraseña que corresponda al entorno.
3. Seleccionar **Iniciar sesión**.
4. Al terminar, utilizar **Cerrar sesión** en la barra superior.

### Consideraciones de acceso

- SIRA usa una cookie de sesión `sira_session` con atributos `HttpOnly` y `SameSite=Lax`; en `NODE_ENV=production` agrega `Secure`.
- La duración predeterminada de la sesión es de 30 minutos (`SIRA_SESSION_TTL_MS=1800000`), salvo que el entorno la configure de otra manera.
- La implementación entregada utiliza el proveedor de autenticación simulado. No debe presentarse como integración productiva con Active Directory/Kerberos.
- Las cuentas de demostración provienen de los datos semilla del repositorio. Este manual no publica usuarios ni contraseñas de prueba.
- La sesión se mantiene en memoria del proceso. Un reinicio del backend invalida las sesiones existentes.

## 2. Funciones disponibles por rol

| Función | Colaborador | Administrador |
|---|---:|---:|
| Consultar aspirantes | Sí, solo su cartera | Sí, todas las carteras y sin asignar (solo lectura) |
| Consultar expediente, actividades y conversación | Sí, dentro de su cartera | Sí, cualquier aspirante (solo lectura) |
| Consultar catálogo de mensajes predefinidos | Sí, solo lectura | Sí, solo lectura |
| Consultar listado de colaboradores | Sí, solo lectura | Sí |
| Ver colaboradores inactivos | No | Sí |
| Registrar colaboradores | No | Sí |
| Dar de baja colaboradores y revisar la reasignación | No | Sí |
| Habilitar/deshabilitar recepción de casos especiales | No | Sí |
| Transferir manualmente un expediente | No | Sí |
| Consultar/modificar configuración de mensajes HU9 | No | Sí |
| Iniciar un lote real de mensajes automáticos HU1 | Sí | No; el servidor rechaza el envío para este rol |
| Administrar el Centro de Conocimiento desde una pantalla | No | No hay pantalla de administración integrada en esta versión |

**Importante sobre la cartera:** el colaborador solo consulta los aspirantes de su propia cartera. El administrador puede consultar globalmente las carteras de todos los colaboradores y los aspirantes sin asignar; su acceso a expedientes, actividades e historial de conversación es de solo lectura. El administrador no puede enviar mensajes desde esas vistas.

---

## 3. Manual del colaborador

### 3.1. Consultar aspirantes

1. Entrar a **Aspirantes**.
2. Utilizar el campo de búsqueda para localizar un aspirante por nombre.
3. Aplicar los filtros disponibles, como semáforo, carrera, preparatoria, periodo o estado, según los controles que muestre el entorno.
4. Utilizar los encabezados de la tabla para cambiar el orden.
5. Usar la paginación para recorrer los resultados.
6. Activar **Mostrar aspirantes aceptados** para ver exclusivamente las solicitudes aceptadas, identificadas con semáforo verde. Al desactivarlo, la tabla vuelve a mostrar los aspirantes que no están aceptados.
7. Seleccionar una fila para abrir el panel del expediente.

### 3.2. Consultar el expediente

El panel del aspirante contiene las vistas disponibles en la interfaz:

- **Contacto:** datos de identificación y contacto del aspirante.
- **Actividades:** historial de eventos registrado para el expediente. Se pueden indicar fechas de inicio y fin cuando los controles estén disponibles.
- **Chat:** consulta de los mensajes de conversación registrados.

La vista de Chat de la interfaz entregada es de consulta. No debe utilizarse como canal de envío manual de mensajes: el campo de escritura no está implementado en esta vista y el endpoint REST de demostración no equivale a una transmisión real a WhatsApp.

### 3.3. Consultar mensajes predefinidos

1. Seleccionar **Mensajes** en la barra superior.
2. Elegir la categoría **ENVÍO** o **RESPUESTA**.
3. Si se requiere, filtrar por semáforo.
4. Consultar las tarjetas y utilizar la paginación.

El catálogo es de solo lectura para ambos roles. No se pueden crear, editar ni eliminar mensajes desde esta pantalla. Los textos son plantillas predefinidas; la existencia de este catálogo no significa que haya un modelo de IA generativa conectado.

### 3.4. Preparar y enviar un lote de mensajes automáticos (HU1)

Esta operación corresponde al flujo del botón **Enviar mensajes automáticos** de la pantalla principal, no a la tarjeta de demostración EQ-78.

1. Abrir **Enviar mensajes automáticos**.
2. Seleccionar los semáforos disponibles.
3. Seleccionar una o varias carreras.
4. Indicar el tiempo mínimo de inactividad y su unidad.
5. Activar **Enviar por correo** solo si el caso de uso lo requiere.
6. Revisar el conteo, los mensajes de ejemplo y el aviso de horario.
7. Si la vista previa es válida y el horario lo permite, seleccionar **Enviar** y confirmar la operación.
8. Revisar el resumen del lote devuelto por el servidor.

El servidor valida la cartera del colaborador, los filtros, el horario y la clave de idempotencia. Un reintento de la misma solicitud con la misma clave no debe crear otro lote.

**Diferencia entre envío real y demostración:**

- El flujo HU1 anterior usa el endpoint `/api/v1/disparo-mensajes/enviar`. WhatsApp usa Cloud API real únicamente cuando `WHATSAPP_MOCK_ENABLED=false` y existen `WHATSAPP_ACCESS_TOKEN` y `WHATSAPP_PHONE_NUMBER_ID`; si faltan credenciales, el proveedor cae al simulador.
- El envío por correo de lotes se construye con el servicio simulado en el servidor de esta versión. No debe anunciarse como correo productivo.
- La tarjeta/modal de demostración EQ-78 utiliza datos ficticios y finaliza indicando que **no se transmitió ningún mensaje real**. Su resultado no demuestra un envío a Meta.
- Un envío aceptado por Meta no equivale por sí solo a entregado o leído. La recepción del webhook está implementada, pero el procesamiento posterior de estados todavía no tiene un consumidor activo en esta versión.

### 3.5. Consultar colaboradores

1. Seleccionar **Colaboradores**.
2. Buscar por nombre.
3. Filtrar por campus.
4. Ordenar por nombre o campus.
5. Utilizar la paginación.

El rol colaborador tiene acceso de solo consulta. No puede ver inactivos, registrar, dar de baja, transferir expedientes ni cambiar la autorización de casos especiales.

---

## 4. Manual del administrador

### 4.1. Consultar y administrar colaboradores

1. Seleccionar **Colaboradores**.
2. Utilizar búsqueda, filtros de campus, orden y paginación.
3. Activar **Mostrar inactivos** cuando se necesite consultar colaboradores dados de baja.
4. Revisar en cada tarjeta campus, carreras, datos de contacto y carga de aspirantes.

El administrador puede activar o desactivar la casilla **Casos especiales (otros campus)** en colaboradores activos. Esta autorización permite que el colaborador aparezca como destino elegible para transferencias manuales de expedientes de otros campus.

### 4.2. Registrar un colaborador

El formulario de registro se presenta en tres pasos:

1. **Datos del colaborador:** capturar el ID institucional y seleccionar **Buscar**. El sistema consulta el directorio configurado y muestra los datos personales como solo lectura. Después se selecciona el campus.
2. **Distribución de carreras:** seleccionar las carreras que atenderá el colaborador. El flujo de demostración permite guardar un borrador y revisar la distribución.
3. **Revisión y confirmación:** revisar el colaborador, campus, carreras y la cantidad de aspirantes que recibirá. Confirmar únicamente cuando la distribución sea correcta.

Guardar un borrador no equivale a registrar al colaborador. Los borradores se mantienen en memoria del backend; un reinicio del proceso puede perderlos. Cancelar el formulario limpia el estado local, pero no elimina un borrador que ya se haya guardado durante la ejecución actual.

La contraseña no se crea ni se almacena en SIRA. La interfaz indica que el colaborador entra con su ID y contraseña institucional. En la versión revisada, la consulta del directorio es simulada.

### 4.3. Dar de baja a un colaborador

1. En la tarjeta del colaborador, seleccionar la acción **Dar de baja**.
2. Revisar la vista previa de la distribución de aspirantes y carreras.
3. Elegir baja indefinida o por periodo; si es por periodo, indicar las fechas solicitadas.
4. Confirmar **Dar de baja**.
5. Revisar el resultado, incluyendo el número de aspirantes reasignados y los colaboradores receptores.

El servidor vuelve a calcular la distribución al confirmar. Si no existe relevo permitido, la operación se rechaza. La baja puede generar notificaciones por correo; el transporte seleccionado depende de `SMTP_HOST` y de la configuración del entorno.

La interfaz revisada no conecta una acción operativa de reactivación para colaboradores inactivos. No debe asumirse que el botón visual de reactivación está disponible.

### 4.4. Transferir manualmente un expediente

1. Abrir **Colaboradores** y seleccionar **Transferencia manual**.
2. Capturar el identificador del aspirante.
3. Filtrar los colaboradores destino por campus o nombre.
4. Elegir un colaborador activo que tenga habilitada la casilla **Casos especiales**.
5. Revisar el resumen de origen y destino.
6. Confirmar la transferencia.

La operación cambia la asignación del expediente y conserva su historial asociado al aspirante. Solo el administrador puede ejecutarla.

### 4.5. Configurar mensajes automáticos (HU9)

La opción de configuración aparece para el administrador. Desde ella puede consultar y guardar:

- Tiempo máximo de espera de respuesta.
- Tiempo de espera de contacto previo.
- Jornada de envío por día de la semana.

El servidor valida los valores y registra una bitácora de cambios. La configuración de jornada se evalúa en `America/Hermosillo`. Antes de modificarla, revisar las reglas y límites mostrados por el formulario.

El administrador puede consultar el catálogo de mensajes predefinidos, pero ese catálogo sigue siendo de solo lectura.

### 4.6. Restricción para enviar lotes

El endpoint de creación de lotes HU1 permite el envío al rol `colaborador` y rechaza al rol `administrador` con `403 SIN_PERMISO`. La interfaz de preparación del prototipo EQ-78 se encuentra en la tarjeta lateral **Mensajes automáticos**, mediante el botón **Iniciar**, visible únicamente para colaboradores. No existe un botón duplicado de envío en la barra de la tabla de aspirantes.

---

## 5. Centro de Conocimiento: disponibilidad actual

El backend expone endpoints administrativos para consultar tipos de documento y realizar operaciones CRUD de preparatorias. Sin embargo, en la versión revisada no hay una pantalla del Centro de Conocimiento integrada en el frontend.

Tampoco hay rutas HTTP implementadas para administrar categorías FAQ, preguntas frecuentes o trámites. Aunque el modelo de datos y los datos semilla contemplan FAQ y trámites, no se deben presentar como operaciones disponibles para el usuario hasta que se implementen sus endpoints e interfaz.

---

## 6. Seguridad y buenas prácticas

- No compartir cuentas ni sesiones.
- No escribir contraseñas, tokens o secretos en comentarios, tickets, capturas ni archivos versionados.
- Cerrar sesión al terminar de utilizar un equipo compartido.
- Verificar el ID y la identidad del aspirante antes de consultar o transferir un expediente.
- Confirmar filtros, horario, conteo y destinatarios antes de ejecutar un lote.
- Tratar las tarjetas de demostración como simulaciones; no utilizarlas para afirmar que se envió un mensaje real.
- Reportar errores con el código y el mensaje mostrado, sin adjuntar credenciales ni datos personales innecesarios.

## 7. Limitaciones conocidas de esta versión

| Área | Estado documentado |
|---|---|
| Autenticación institucional | Proveedor simulado; no hay adaptador LDAP/Active Directory productivo. |
| Sesiones | Cookie `HttpOnly`, pero el almacenamiento de sesión es en memoria del proceso. |
| Persistencia | Hay adaptadores PostgreSQL y migraciones, pero el punto de entrada `src/index.js` no inyecta un pool; los módulos se crean con adaptadores en memoria por defecto. |
| Bus de eventos | Se utiliza el bus en memoria. No hay adaptador AMQP/RabbitMQ conectado en el código revisado. |
| WhatsApp saliente | Adaptador Cloud API real disponible si se configura; de lo contrario se utiliza el simulador. |
| WhatsApp entrante/webhook | Se valida la autenticidad y se publica `whatsapp.webhook.recibido`; no hay consumidor activo que convierta el evento en mensajes de conversación o actualice estados. |
| Correo de lotes HU1 | Simulado en el servidor revisado. El módulo de notificaciones de colaboradores puede usar SMTP si se configura `SMTP_HOST`. |
| Chat manual | La vista es de consulta; el endpoint de demostración no constituye envío real a Meta. |
| IA | El catálogo de mensajes es predefinido y de solo lectura; no se confirma un motor generativo conectado. |
| Alertas HU5 | La definición funcional está documentada, pero el módulo de alertas y su interfaz no están implementados en esta versión. |
| Centro de Conocimiento | CRUD de preparatorias disponible por API; no hay pantalla integrada ni API de FAQ/trámites. |

---

## 8. Referencias del repositorio

- API: `docs/api/openapi.yaml`.
- Autenticación: `docs/contratos/autenticacion.md`.
- Colaboradores: `docs/contratos/colaboradores.md`.
- Monitoreo: `docs/contratos/monitoreo.md`.
- Catálogo HU8: `docs/contratos/catalogo-mensajes.md`.
- Configuración HU9: `docs/README-HU9-INTEGRACION.md`.
- WhatsApp Cloud API y webhook: `docs/infraestructura/whatsapp-cloud-api.md`.
- Alertas HU5: `docs/decisiones/EQ-161_HU5-1_definicion_funcional.md`.
- Centro de Conocimiento: `docs/EQ-146_Definicion_funcional.md`.
