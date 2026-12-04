# EQ-115 / EQ-85 · Guía operativa de WhatsApp Cloud API real y webhook

**Proyecto:** SIRA
**Tickets relacionados:** BASE-10 / EQ-114 (puerto y adaptadores), EQ-85 (envío por Cloud API), BASE-11 / EQ-115 (webhook HMAC), HU1 (lotes de reactivación).
**Endpoint de webhook:** `GET/POST /api/v1/webhooks/whatsapp`
**Código:** `src/modulos/whatsapp/adaptador-cloud-api.js`, `src/modulos/whatsapp/webhook.js`.

> Esta guía describe cómo configurar el adaptador real disponible en el repositorio y sus límites actuales. No afirma que el sistema esté listo para producción extremo a extremo: la cola de envíos y el bus son en memoria, y el webhook todavía no tiene un consumidor activo para mensajes entrantes o estados de entrega.

---

## 1. Qué está implementado

### Envío saliente

- El puerto `IProveedorWhatsApp` tiene un adaptador simulado y un adaptador real `crearProveedorWhatsAppCloudApi`.
- El adaptador real usa `fetch` nativo hacia Meta Graph API, por omisión `https://graph.facebook.com/v26.0`.
- El flujo HU1 envía **plantillas aprobadas**, no texto libre. La plantilla predeterminada es `reactivacion_hu1` en idioma `es_MX`.
- El adaptador real solo se selecciona si `WHATSAPP_MOCK_ENABLED=false` y existen tanto `WHATSAPP_ACCESS_TOKEN` como `WHATSAPP_PHONE_NUMBER_ID`.
- Si la bandera no es `false` o falta cualquiera de las dos credenciales, `leerConfiguracionCloudApi()` devuelve `null` y el servidor utiliza el simulador. No se debe asumir que hay envío real únicamente por cambiar la bandera.

### Webhook entrante

- `GET` valida el Verify Token y devuelve `hub.challenge`.
- `POST` valida `X-Hub-Signature-256` con HMAC-SHA256 sobre el cuerpo HTTP original antes de parsear el JSON.
- Las notificaciones válidas se publican como `whatsapp.webhook.recibido` en el bus interno.
- En el snapshot revisado no existe un consumidor activo que convierta los mensajes entrantes en conversaciones ni que actualice estados `sent`, `delivered`, `read` o `failed` en SIRA.

---

## 2. Preparar el archivo de entorno

1. Copiar `.env.example` a `.env`.
2. Mantener `.env` fuera de Git; el archivo está ignorado por el repositorio.
3. Sustituir los valores de ejemplo por los datos entregados desde Meta.
4. No pegar secretos reales en el código, el ZIP, Jira, capturas ni mensajes del equipo.

Variables relevantes:

| Variable | Propósito | Valor predeterminado / regla |
|---|---|---|
| `WHATSAPP_MOCK_ENABLED` | Selecciona simulador o adaptador real | `true`; para intentar Cloud API debe ser `false` |
| `WHATSAPP_ACCESS_TOKEN` | Token Bearer para Graph API | Obligatorio para envío real |
| `WHATSAPP_PHONE_NUMBER_ID` | ID del número de Cloud API; no es el número visible | Obligatorio para envío real |
| `WHATSAPP_API_URL` | URL base de Graph API | `https://graph.facebook.com/v26.0` |
| `WHATSAPP_PLANTILLA_REACTIVACION` | Nombre de la plantilla que usa HU1 | `reactivacion_hu1` |
| `WHATSAPP_IDIOMA_PLANTILLA` | Código de idioma de la plantilla | `es_MX` |
| `WHATSAPP_MENSAJES_POR_SEGUNDO` | Ritmo máximo de la cola local | `20` |
| `WHATSAPP_LIMITE_CONTACTOS_24H` | Máximo de contactos nuevos contabilizados por la cola local en 24 h | `250` |
| `WHATSAPP_MAX_INTENTOS` | Intentos máximos de la cola ante errores reintentables | `5` |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Secreto compartido para el handshake GET | Elegido por el equipo y configurado también en Meta |
| `WHATSAPP_APP_SECRET` | App Secret de Meta para validar la firma HMAC de POST | Obligatorio para procesar POST |
| `WHATSAPP_WEBHOOK_MAX_BODY_BYTES` | Tamaño máximo del cuerpo del webhook | `1048576` (1 MiB); el código limita el máximo a 5 MiB |

`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN` y `WHATSAPP_APP_SECRET` son tres valores distintos y no se sustituyen entre sí.

El archivo `.env.example` incluye placeholders para estas variables. No deben reemplazarse allí por credenciales reales.

---

## 3. Selección del adaptador real

Para enviar una plantilla real de prueba, se requieren las tres condiciones siguientes:

```dotenv
WHATSAPP_MOCK_ENABLED=false
WHATSAPP_ACCESS_TOKEN=VALOR_REAL_ENTREGADO_POR_META
WHATSAPP_PHONE_NUMBER_ID=ID_REAL_DEL_NUMERO
```

`WHATSAPP_API_URL` puede conservar el valor predeterminado si el proyecto usa Graph API v26.0.

**Verificación previa obligatoria:**

- Confirmar que el token corresponde a la aplicación y al negocio/número configurado.
- Confirmar que `WHATSAPP_PHONE_NUMBER_ID` es el identificador de Meta y no el número telefónico.
- Confirmar que la plantilla `reactivacion_hu1` está creada, aprobada y en el idioma `es_MX`, o configurar los valores que correspondan a la plantilla aprobada.
- Confirmar que el destinatario está habilitado para la cuenta de pruebas de Meta, si se utiliza un número de prueba.
- Ejecutar una prueba controlada con un destinatario autorizado antes de habilitar lotes.

Si faltan token o Phone Number ID, el backend vuelve al simulador. La bandera por sí sola no confirma que se haya usado Cloud API.

---

## 4. Comportamiento de la cola HU1

La cola `src/modulos/disparo-automatico/aplicacion/cola-envio-whatsapp.js` aplica estos valores por omisión:

| Regla | Valor |
|---|---:|
| Ritmo de envío | 20 mensajes/segundo |
| Intentos máximos | 5 |
| Espera inicial de reintento | 2 segundos, exponencial |
| Espera máxima | 60 segundos |
| Contactos nuevos por ventana móvil local de 24 h | 250 |
| Caducidad de un envío pendiente | 72 horas |
| Revisión posterior por horario no permitido | 15 minutos |

- Solo se reintentan errores clasificados como temporales por el adaptador.
- Los envíos fuera del horario permitido se difieren hasta la siguiente apertura según HU9.
- Los envíos que rebasan el límite local de contactos nuevos se difieren; no se descartan inmediatamente.
- Los resultados se publican como `disparo.envio.enviado.whatsapp`, `disparo.envio.fallido.whatsapp` o `disparo.envio.diferido.whatsapp`.

**Límite operativo importante:** la cola, el conjunto de envíos vistos y el contador de contactos viven en memoria del proceso. Un reinicio puede perder pendientes y reiniciar el contador local. El contador no conoce contactos enviados desde otros sistemas o desde otra instancia de SIRA; no equivale al límite global aplicado por Meta a la cuenta/portafolio.

---

## 5. Configurar el webhook en Meta

1. Abrir la aplicación correspondiente en Meta for Developers.
2. Entrar al producto WhatsApp y a la sección de configuración del webhook.
3. Registrar como Callback URL la ruta pública HTTPS:

   `https://TU-DOMINIO-PUBLICO/api/v1/webhooks/whatsapp`

4. Introducir exactamente el valor de `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.
5. Guardar y verificar la suscripción. Meta ejecuta un GET con `hub.mode`, `hub.verify_token` y `hub.challenge`.
6. Suscribirse al campo `messages`.
7. Copiar el App Secret de la aplicación a `WHATSAPP_APP_SECRET`.
8. Reiniciar el backend después de modificar variables de entorno.

El callback debe ser accesible públicamente por HTTPS con certificado TLS válido. Para pruebas locales se requiere un túnel HTTPS temporal hacia el puerto 3000; `localhost` no es un callback público válido.

### Contenedores

El archivo `docker-compose.whatsapp.yml` es un override aditivo. Para iniciar el backend con esas variables:

```powershell
docker compose -f docker-compose.yml -f docker-compose.whatsapp.yml up -d --build backend
```

### Node directamente

Con Node 20.6 o posterior, cargar el archivo `.env` explícitamente:

```powershell
node --env-file=.env src/index.js
```

`node src/index.js` por sí solo no carga automáticamente el archivo `.env`.

---

## 6. Respuestas HTTP del webhook

| Solicitud | Respuesta esperada |
|---|---|
| GET `mode=subscribe`, Verify Token correcto y challenge presente | `200 text/plain` con el mismo `hub.challenge` |
| GET con token o modo incorrecto | `403` |
| GET sin Verify Token configurado | `503` |
| POST con firma HMAC válida y objeto `whatsapp_business_account` | `200 {"recibido":true}` y publicación del evento |
| POST sin firma o con firma inválida | `401`, no se publica el evento |
| POST con JSON inválido o estructura no reconocida | `400` |
| POST superior al tamaño máximo | `413` |
| POST sin App Secret configurado | `503` |
| Método distinto de GET/POST | `405`, con `Allow: GET, POST` |

La firma se valida sobre los bytes crudos del cuerpo antes de interpretar el JSON. El código usa comparación en tiempo constante y no registra tokens, App Secret, firmas ni contenido del mensaje.

---

## 7. Pruebas locales y alcance de la evidencia

No se requieren credenciales de Meta para ejecutar las pruebas automatizadas:

```powershell
node --test test/eq114-whatsapp.test.js
node --test test/eq115-webhook-whatsapp.test.js
node --test test/eq85-envio-whatsapp.test.js
npm test
npm run lint
```

Estas pruebas verifican el contrato del adaptador, la cola, la selección del proveedor, la firma del webhook y los errores simulados. **No demuestran por sí solas que la cuenta de Meta, la plantilla o el número real estén habilitados.** Para eso se requiere una prueba controlada contra la cuenta configurada.

---

## 8. Limitaciones y pendientes antes de producción

1. **Consumidor del webhook:** implementar y probar un consumidor idempotente para mensajes entrantes y estados de entrega antes de considerar completa la conversación bidireccional.
2. **Persistencia durable:** la cola de WhatsApp y el bus de eventos son en memoria; se requiere un transporte/cola durable y recuperación de pendientes para operar con reinicios o múltiples instancias.
3. **Límite de 24 h:** el contador es local al proceso y no refleja el uso del número fuera de esta instancia.
4. **Plantillas:** confirmar con Meta el estado y el idioma de cada plantilla usada en el entorno real.
5. **Seguridad de secretos:** utilizar un gestor de secretos del entorno de despliegue; no versionar `.env`.
6. **Correo de lotes:** el correo de los lotes HU1 usa un servicio simulado en el servidor revisado; no debe tratarse como canal productivo.
7. **Persistencia PostgreSQL y RabbitMQ:** aunque hay servicios y adaptadores definidos en el repositorio, el arranque predeterminado no inyecta un pool PostgreSQL ni un bus RabbitMQ.

---

## 9. Referencias del repositorio

- Adaptador Cloud API: `src/modulos/whatsapp/adaptador-cloud-api.js`.
- Webhook HMAC: `src/modulos/whatsapp/webhook.js`.
- Cola de envíos: `src/modulos/disparo-automatico/aplicacion/cola-envio-whatsapp.js`.
- Contrato de integración: `docs/contratos/whatsapp.md`.
- Reglas de la cola HU1: `docs/decisiones/HU1-envio-whatsapp.md`.
- Catálogo de eventos: `docs/eventos/catalogo-eventos-bus.md`.
- Variables de ejemplo: `.env.example`.
