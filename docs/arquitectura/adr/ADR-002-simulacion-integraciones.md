# ADR-002: Estrategia de Simulación de Integraciones Externas mediante Puertos y Adaptadores

- **Estado:** Aprobado como estrategia; implementación parcial en el repositorio revisado
- **Fecha:** 2026-11-26
- **Tickets relacionados:** `BASE-7` (Autenticación), `BASE-8` (Registro Escolar), `BASE-9` (Correo SMTP), `BASE-10` / `EQ-85` (WhatsApp Cloud API), `BASE-11` / `EQ-115` (Webhook WhatsApp), `EQ-24` (`QA-5`)

---

## 1. Contexto

El CRM **SIRA** interactúa con cinco sistemas e infraestructuras externas cuya disponibilidad o credenciales productivas no dependen directamente del equipo de desarrollo durante los sprints de construcción:
1. **Directorio Institucional del ITSON (Active Directory / Kerberos):** validación de credenciales y consulta de perfil institucional (`idInstitucional`, `nombreCompleto`, `correoInstitucional`, `telefono`, `fotoUrl`).
2. **Sistema de Registro Escolar del ITSON:** consulta del estado oficial de la solicitud de admisión y emisión de eventos cuando una constancia o solicitud cambia de estado (`RECIBIDA`, `EN_REVISION`, `CONSTANCIA_RECHAZADA`, `ACEPTADA`, `RECHAZADA`).
3. **Meta WhatsApp Cloud API (`graph.facebook.com/v26.0`):** envío de plantillas HSM de reactivación (`HU 1`) y recepción de webhooks firmados con `X-Hub-Signature-256`.
4. **Servidor de Correo Institucional (SMTP):** envío de correos de bienvenida al registrar colaboradores (`HU6-14`), avisos de reasignación de cartera por baja (`HU6-18`) y respaldo por correo de lotes (`HU 1`).
5. **Infraestructura de Persistencia y Mensajería (PostgreSQL 16 y RabbitMQ 3.13):** necesaria en despliegues integrados, pero que no debe impedir ejecutar pruebas unitarias o de integración en entornos sin Docker.

Si los casos de uso dependieran directamente de llamadas de red a Active Directory, Registro Escolar o Meta, el desarrollo y las pruebas automatizadas quedarían bloqueados ante caídas externas, límites de cuota o falta de cuentas productivas.

---

## 2. Decisión

Se decidió **aislar cada integración externa detrás de un Puerto explícito (interfaz de dominio)** y proveer **Adaptadores Simulados deterministas en memoria** junto con Adaptadores Reales de protocolo cuando existan. La selección depende de la integración: algunas usan variables de entorno, otras requieren inyección explícita y otras todavía no tienen adaptador real.

1. **Contratos idénticos entre adaptador simulado y adaptador real:**
   - Todo adaptador simulado implementa exactamente los mismos métodos, firmas asíncronas (`Promise`), validaciones y códigos de error tipados (`ErrorAutenticacion`, `ErrorRegistroEscolar`, `ErrorWhatsApp`) que el adaptador real.
   - Los adaptadores simulados incluyen banderas para inyectar fallos controlados en pruebas (p. ej. `simularIndisponibilidad(true)` -> `503 SERVICIO_NO_DISPONIBLE`, fallos temporales `reintentable: true` vs. permanentes `reintentable: false` en WhatsApp y SMTP).
2. **Selección automática por configuración del entorno:**
   - Por defecto (`npm start` y `npm test`), el servidor arranca con los adaptadores en memoria precargados con los archivos de `datos-semilla/`, permitiendo probar el 100% de los flujos sin servicios externos.
   - Cuando una fábrica cuenta con adaptador real y está conectada al punto de ensamblado, puede seleccionarlo por entorno (SMTP con `SMTP_HOST`; WhatsApp con `WHATSAPP_MOCK_ENABLED=false` y sus credenciales). La presencia de variables para Active Directory, Registro Escolar, PostgreSQL o RabbitMQ no crea por sí sola adaptadores ni conexiones.

---

## 3. Matriz de Equivalencia: Puerto $\rightarrow$ Adaptador Simulado $\rightarrow$ Adaptador Real

| Dominio / Integración | Puerto / Contrato | Adaptador Simulado (Sprints 1–2 / CI) | Adaptador Real / Productivo | Conmutación por Entorno |
|---|---|---|---|---|
| **Identidad Institucional (`BASE-7`)** | `IProveedorAutenticacion` (`src/modulos/autenticacion/interfaz.js`) | Adaptador simulado (`datos-semilla/autenticacion.json`) | No se encontró adaptador LDAP / Active Directory implementado | El arranque de `crearServidor()` utiliza el proveedor simulado; `AUTH_MOCK_ENABLED` aparece en `.env.example`, pero no selecciona un adaptador real en el código revisado |
| **Registro Escolar (`BASE-8`)** | `IRegistroEscolar` (`src/modulos/registro-escolar/interfaz.js`) | Adaptador simulado y `simularCambioDeEstado()` | No se encontró cliente HTTP productivo ni consumidor AMQP implementado | Adaptador simulado; `REGISTRO_ESCOLAR_MOCK_ENABLED` no conmuta a un adaptador real en el servidor revisado |
| **Envío WhatsApp (`BASE-10` / `EQ-85`)** | Puerto `IProveedorWhatsApp` (`src/modulos/whatsapp/interfaz.js`) | Adaptador simulado | Adaptador Cloud API real con `fetch` a Graph API v26.0 | Se selecciona si `WHATSAPP_MOCK_ENABLED=false` y existen `WHATSAPP_PHONE_NUMBER_ID` y `WHATSAPP_ACCESS_TOKEN`; si falta alguna credencial, la fábrica conserva el simulador |
| **Webhook WhatsApp (`BASE-11` / `EQ-115`)** | `crearServicioWebhookWhatsApp` (`src/modulos/whatsapp/webhook.js`) | Pruebas con firmas HMAC | Endpoint `/api/v1/webhooks/whatsapp` con Verify Token y HMAC-SHA256 sobre el cuerpo crudo | `WHATSAPP_WEBHOOK_VERIFY_TOKEN` + `WHATSAPP_APP_SECRET`; publica el evento, pero no hay consumidor activo de mensajes entrantes o estados |
| **Correo Electrónico (`BASE-9` / `EQ-61`)** | `{ enviar({ para, asunto, texto, html }) }` | Servicio simulado | Cliente SMTP TCP nativo seleccionado por `SMTP_HOST` para notificaciones de registro/baja | `SMTP_HOST` y `SMTP_PORT`; no implementa TLS/AUTH. El correo de los lotes HU1 se crea con el servicio simulado en `crearServidor()` |
| **Persistencia SQL (`BASE-5`)** | Puertos de repositorio de Monitoreo, Colaboradores, Mensajes, Lotes y Conocimiento | Adaptadores en memoria | Adaptadores `Repositorio*Postgres` disponibles para inyección; no se conectan automáticamente desde `src/index.js` | Requiere inyectar explícitamente un pool `db`; el arranque predeterminado no lo hace |
| **Bus de Eventos (`BASE-3`)** | `{ publicar(routingKey, evento), suscribir(patron, fn) }` | `bus-en-memoria.js` (enrutamiento `topic` con `*` y `#`) | No se encontró adaptador RabbitMQ/AMQP en `src` | `crearServidor()` usa bus en memoria por defecto; `RABBITMQ_HOST` y `RABBITMQ_EXCHANGE` no activan un transporte RabbitMQ |

---

## 4. Alternativas Consideradas

### Alternativa A: Interceptar llamadas `fetch` o sockets globales solo dentro de los archivos de prueba
- **Motivo de descarte:** Obliga a que el servidor en desarrollo local (`npm start`) tenga que conectarse siempre a servicios reales o falle al levantar la interfaz web cuando un desarrollador o el Product Owner quiere probar la UI en su equipo.

### Alternativa B: Codificar condicionales `if (process.env.MOCK)` dentro de los casos de uso
- **Motivo de descarte:** Contamina la capa de aplicación con detalles de infraestructura y hace que el código ejecutado en pruebas difiera del código ejecutado en producción.

---

## 5. Consecuencias y Plan de Transición a Producción

### Positivas
- **Demostraciones y pruebas autónomas:** El Product Owner y el equipo de QA pueden levantar la aplicación completa (`npm start`) y probar altas, bajas con reasignación, transferencias manuales, configuración de horarios y disparo de lotes sin depender de credenciales externas.
- **Avance gradual hacia integraciones reales:** En el repositorio revisado existen el adaptador de **WhatsApp Cloud API**, el **Webhook HMAC de Meta**, el **cliente SMTP** y adaptadores de repositorio PostgreSQL. Su disponibilidad no equivale a una integración productiva completa: la persistencia PostgreSQL no está inyectada por el punto de entrada, el bus RabbitMQ no tiene adaptador y el webhook no tiene consumidor activo.

### Pasos para Conmutar a Producción
1. **WhatsApp Cloud API:** Definir `WHATSAPP_MOCK_ENABLED=false`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` y `WHATSAPP_APP_SECRET` (ver [whatsapp-cloud-api.md](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/docs/infraestructura/whatsapp-cloud-api.md)).
2. **Correo SMTP:** Apuntar `SMTP_HOST`, `SMTP_PORT` y `SMTP_FROM` al relay SMTP institucional (o reemplazar `servicio-correo-smtp.js` por un adaptador con STARTTLS/AUTH si el servidor institucional exige autenticación TLS directa).
3. **Active Directory y Registro Escolar:** Implementar y probar los adaptadores productivos que cumplan `IProveedorAutenticacion` e `IRegistroEscolar`; no basta con establecer `AUTH_MOCK_ENABLED=false` o `REGISTRO_ESCOLAR_MOCK_ENABLED=false`, porque el servidor revisado no dispone de esos adaptadores reales.
4. **PostgreSQL y migraciones:** Inyectar el pool `db` al ensamblar el servidor, ejecutar y verificar todas las migraciones requeridas y validar que cada módulo use el adaptador PostgreSQL correspondiente.
5. **Bus durable:** Implementar y probar el adaptador RabbitMQ/AMQP, las colas durables, confirmaciones, recuperación y dead-letter antes de desplegar múltiples instancias.
6. **Webhook entrante:** Implementar un consumidor idempotente de `whatsapp.webhook.recibido` que persista mensajes entrantes y estados de entrega, con pruebas de duplicados y reintentos.


---

## 6. Estado de implementación auditado para EQ-176

La estrategia de puertos y adaptadores se conserva como decisión arquitectónica. La matriz anterior se debe leer junto con estas precisiones del repositorio revisado:

1. **Autenticación:** existe el puerto y el adaptador simulado; no se encontró cliente LDAP/Active Directory productivo. El servidor principal construye el proveedor simulado.
2. **Registro Escolar:** existe el adaptador simulado; no se encontró un cliente REST productivo ni consumidor AMQP.
3. **WhatsApp saliente:** el adaptador Cloud API sí está implementado. Se selecciona únicamente cuando `WHATSAPP_MOCK_ENABLED=false` y hay token y Phone Number ID; si faltan, la fábrica retorna al simulador. El adaptador envía plantillas aprobadas, no mensajes libres.
4. **Webhook:** verifica el handshake GET y la firma HMAC del POST. Publica `whatsapp.webhook.recibido`; no hay un consumidor activo que persista mensajes entrantes o procese estados de entrega.
5. **SMTP:** el módulo de notificaciones selecciona SMTP cuando existe `SMTP_HOST`. El cliente SMTP incluido no implementa TLS/AUTH; el envío por correo de los lotes HU1 usa un servicio simulado en el servidor actual.
6. **PostgreSQL:** los adaptadores PostgreSQL existen, pero `src/index.js` llama `crearServidor()` sin inyectar un pool. Los módulos usan memoria por defecto. La presencia de PostgreSQL en Docker Compose no significa que el backend ya lo utilice.
7. **RabbitMQ:** el servicio está declarado en Docker Compose, pero no se encontró un adaptador AMQP en `src`. El bus de ejecución es `bus-en-memoria.js`; los eventos y elementos pendientes de las colas en memoria se pierden al reiniciar el proceso.

Por lo anterior, la expresión “adaptador real implementado” no equivale a “integración productiva extremo a extremo habilitada”. La transición a producción requiere completar y probar las conexiones de identidad, Registro Escolar, persistencia, mensajería durable, consumidores del webhook y seguridad del transporte SMTP.
