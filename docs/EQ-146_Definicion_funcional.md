# EQ-146 — Definición funcional de HU10-1
## Centro de Conocimiento: Preparatorias y Preguntas frecuentes

**Proyecto:** SIRA  
**Sprint:** 3  
**Historia padre:** HU10 — Preparatorias y preguntas frecuentes  
**Ticket:** EQ-146 — HU10-1: Definir documentos, CCT, categorías y conversión a llaves de HU8  
**Estimación:** 2 puntos  
**Responsable de la definición:** Nomar Alberto Limón Quintero  
**Estado:** Definición operativa del equipo  
**Validación del PO:** No disponible. Las decisiones aquí descritas no se atribuyen al PO.

> Debido a que el proyecto está en etapa final y no se cuenta con disponibilidad del PO, el equipo establece una línea base operativa para continuar. Se distinguen los recuerdos de la reunión, la evidencia de Figma/Jira y las decisiones técnicas u operativas del equipo. No se afirma que el PO haya aprobado estas últimas.

---

## 1. Objetivo

Definir las reglas funcionales mínimas del Centro de Conocimiento de SIRA, separando correctamente:

1. **Preparatorias:** instituciones de procedencia de los aspirantes y la información que orienta sobre cómo obtener documentos en ellas.
2. **Preguntas frecuentes (FAQ):** conocimiento institucional de la universidad para responder dudas sobre admisión, documentación, pagos, resultados, carreras y procesos.

También se define la relación entre las FAQ y el catálogo de mensajes predefinidos de HU8. Este documento sirve como referencia común para el prototipo, modelo de datos, endpoints, interfaces y pruebas de HU10.

## 2. Fuentes y criterio de interpretación

La definición se construyó a partir de:

- Capturas de Figma del Administrador — Centro de Conocimiento — Preparatorias y FAQ.
- Exportación de Jira del Sprint 3, especialmente HU10-1 a HU10-15.
- `docs/decisiones/EQ-121_BASE-12_refinamiento_sprint3.md`.
- `docs/decisiones/HU8-catalogo-mensajes.md`.
- Recuerdos de la reunión previa con el PO compartidos por el responsable de la definición.

Cuando una regla no aparece completamente definida en esas fuentes, se establece una decisión operativa del equipo para evitar bloquear el desarrollo. No se registra como aprobación del PO.

## 3. Separación funcional de los módulos

### 3.1 Preparatorias

Administra las instituciones educativas de procedencia de los aspirantes. Cada registro representa un plantel y conserva sus datos de identificación, ubicación, logotipo opcional, documentos e instrucciones particulares.

Su propósito es que SIRA identifique la preparatoria del aspirante y consulte cómo puede obtener los documentos que esa institución emite.

### 3.2 Preguntas frecuentes (FAQ)

Administra respuestas institucionales de la universidad a las dudas de los aspirantes. Incluye temas de admisión, entrega de documentos, pagos, resultados, carreras y contacto con responsables de programa.

Las FAQ no son preguntas realizadas por las preparatorias ni sustituyen las instrucciones particulares de cada plantel.

**Regla fundamental:** Preparatorias y FAQ son módulos independientes, con registros y responsabilidades diferentes.

## 4. Preparatorias

### 4.1 Datos de la ficha

De acuerdo con las capturas de Figma:

| Campo | Regla funcional |
|---|---|
| Alias | Nombre corto para identificar el plantel. |
| CCT | Opcional; única cuando se captura. |
| Nombre completo | Denominación del plantel. |
| Dirección | Ubicación del plantel. |
| Logotipo | Imagen identificativa opcional. |
| Documentos | Tipos del catálogo común con instrucciones particulares del plantel. |
| Información adicional | Observaciones propias de la institución. |
| Número de aspirantes | Dato calculado desde los registros de SIRA; no se captura manualmente. |

### 4.2 CCT

**Decisión operativa del equipo:**

- La CCT es opcional.
- Cada plantel puede tener su propia CCT.
- Cuando se captura, no puede estar asignada a otro plantel.
- Un registro sin CCT puede guardarse y administrarse.
- La validación de duplicados debe ejecutarse en servidor y estar respaldada por una restricción de integridad apropiada.

El equipo definirá la normalización técnica para comparar CCT (por ejemplo, espacios y mayúsculas) y documentará el formato admitido. No se presupone una consulta automática a una fuente externa oficial.

### 4.3 Catálogo de tipos de documentos

**Decisión operativa del equipo:**

- Existirá un catálogo inicial común de tipos de documentos.
- El catálogo será fijo desde la interfaz administrativa de preparatorias.
- Cada preparatoria podrá capturar y mantener sus propias instrucciones para obtener cada tipo de documento.
- No se crearán tipos de documentos independientes por plantel.

Figma muestra ejemplos como constancia de calificaciones/Kárdex oficial y certificado. Son ejemplos del diseño, no una lista exhaustiva ni autorización para agregar tipos libremente. La lista definitiva debe corresponder a los datos semilla y al alcance existente en el repositorio; no se inventarán tipos adicionales para completar la pantalla.

### 4.4 Instrucciones para obtener documentos

La relación entre un plantel y un tipo de documento permite registrar instrucciones particulares, por ejemplo: área a la que debe acudir el aspirante, procedimiento para solicitarlo, requisitos, portal o enlace institucional e información adicional.

Un mismo tipo de documento puede tener instrucciones diferentes en distintas preparatorias.

### 4.5 Trámites por preparatoria

Jira contempla una tarea específica para trámites por preparatoria (HU10-6) y otra para el editor de documentos y trámites (HU10-11). Por ello, no se eliminan ni se fusionan automáticamente con el catálogo de documentos.

**Decisión operativa mínima del equipo:**

- Los trámites se administran como una lista hija propia de cada preparatoria.
- Cada trámite tiene, como mínimo, nombre y descripción/instrucciones.
- La lista puede consultarse y editarse desde la administración de la preparatoria.
- No se presupone que todo trámite sea un tipo de documento.
- La asociación de un trámite con uno o varios tipos de documentos solo se implementará si el modelo o los datos existentes lo requieren; no se inventará esa relación para este ticket.

Esta definición mantiene separado el concepto de documento (lo que el aspirante necesita obtener) del concepto de trámite (una gestión o procedimiento que realiza ante el plantel).

## 5. Preguntas frecuentes (FAQ)

### 5.1 Categorías

Figma muestra categorías iniciales como “Sobre los documentos” y “Sobre el proceso”, además de la acción “Agregar categoría”.

**Decisión operativa del equipo:**

- El sistema contará con categorías iniciales.
- El administrador general podrá crear, editar y eliminar categorías.
- No se limitará la administración a las categorías que aparecen en Figma.
- Una categoría no podrá eliminarse si conserva preguntas asociadas. Primero deberán eliminarse o reasignarse esas preguntas.
- Para mantener consistencia con HU10-7 y el escenario HU10-C03 de BASE-12, una categoría persistida deberá contener al menos una pregunta válida. La creación de categoría y su primera pregunta se podrá realizar en el mismo flujo.

### 5.2 Estructura de una FAQ

Cada FAQ contiene:

| Campo | Descripción |
|---|---|
| Categoría | Clasificación de la pregunta. |
| Pregunta | Consulta que puede formular un aspirante. |
| Respuesta | Información institucional que proporciona la universidad. |

La estructura mínima no incorpora campos obligatorios adicionales que no estén respaldados por el diseño o el contrato existente.

### 5.3 Alcance de las FAQ

Se manejarán dos alcances:

- **General:** aplica a cualquier aspirante.
- **Específico:** aplica a un programa, carrera o proceso determinado.

La implementación debe identificar el alcance de cada FAQ y evitar entregar información específica de un programa a un aspirante de otro. La relación técnica con programas/procesos deberá reutilizar identificadores y catálogos existentes, sin duplicarlos.

### 5.4 Administración

El administrador general podrá crear, editar y eliminar preguntas frecuentes y administrar sus categorías. Las operaciones de escritura deben validarse en el servidor.

## 6. Integración con HU8 — Catálogo de mensajes

`docs/decisiones/HU8-catalogo-mensajes.md` define que HU8 separa mensajes de tipo `envio` y `respuesta`, y que Administrador y Colaborador pueden consultar el catálogo en modo de solo lectura. No se agregan operaciones de edición de mensajes dentro de HU8.

### 6.1 Relación de FAQ con HU8

- Cada FAQ tendrá una relación identificable con su mensaje correspondiente en HU8.
- Las respuestas FAQ se integrarán como mensajes de tipo `respuesta`.
- La administración del contenido se realiza en HU10; HU8 permite consultar el catálogo.
- Al modificar una FAQ, deberá actualizarse el mensaje relacionado en lugar de crear un duplicado.

### 6.2 Generación automática de llaves

**Decisión técnica del equipo:** el equipo técnico definirá la generación automática de llaves conforme al contrato existente de HU8. El administrador no capturará manualmente las llaves.

La implementación deberá garantizar:

1. Llave estable para la FAQ y su mensaje relacionado.
2. Relación persistente entre el registro FAQ y el mensaje HU8.
3. Actualización del mensaje cuando cambie la respuesta.
4. Idempotencia: guardar o regenerar el mismo registro no crea duplicados.
5. Manejo explícito de desactivación o eliminación para que el mensaje relacionado no quede disponible indebidamente.
6. Respeto a la clasificación `respuesta` y a los campos requeridos por el contrato HU8.

El formato concreto de la llave, el mecanismo de generación y la persistencia son decisiones técnicas del equipo. No se inventa una nomenclatura en este documento.

## 7. Permisos

**Decisión operativa del equipo:** el administrador general administra el Centro de Conocimiento, tanto Preparatorias como FAQ.

Las operaciones de escritura se protegen en servidor. Los colaboradores no reciben permisos de administración por el hecho de poder consultar mensajes.

En HU8 se conserva la regla existente: Administrador y Colaborador consultan el catálogo en modo de solo lectura.

## 8. Reglas de negocio consolidadas

| ID | Regla |
|---|---|
| RN-146-01 | Preparatorias y FAQ son módulos independientes. |
| RN-146-02 | Cada registro de preparatoria representa un plantel. |
| RN-146-03 | La CCT es opcional y única cuando se captura. |
| RN-146-04 | El número de aspirantes se calcula desde los registros de SIRA. |
| RN-146-05 | Los tipos de documentos pertenecen a un catálogo inicial común y fijo. |
| RN-146-06 | Cada plantel mantiene instrucciones particulares para obtener los tipos de documentos. |
| RN-146-07 | Los trámites se administran como una lista hija independiente por preparatoria. |
| RN-146-08 | Las categorías FAQ iniciales pueden ampliarse y administrarse por el administrador general. |
| RN-146-09 | Una categoría persistida debe tener al menos una pregunta válida. |
| RN-146-10 | Cada FAQ contiene categoría, pregunta y respuesta. |
| RN-146-11 | Las FAQ pueden tener alcance general o específico por programa/proceso. |
| RN-146-12 | Cada FAQ se relaciona con un mensaje de tipo `respuesta` en HU8. |
| RN-146-13 | Las llaves se generan automáticamente mediante el mecanismo técnico compatible con HU8. |
| RN-146-14 | La generación/actualización es idempotente y no produce mensajes duplicados. |
| RN-146-15 | HU8 conserva su consulta de solo lectura para Administrador y Colaborador. |
| RN-146-16 | El administrador general administra el Centro de Conocimiento. |

## 9. Criterios de aceptación

### CA-146-01 — Separación de módulos
**Dado** que el administrador accede al Centro de Conocimiento, **cuando** selecciona Preparatorias o FAQ, **entonces** el sistema muestra módulos independientes y sus respectivos registros.

### CA-146-02 — CCT opcional
**Dado** que el administrador registra un plantel, **cuando** captura los datos generales sin CCT, **entonces** puede guardar el registro si los demás campos obligatorios son válidos.

### CA-146-03 — CCT única
**Dado** que una CCT ya está asociada a un plantel, **cuando** se intenta asignar esa misma CCT a otro plantel, **entonces** el servidor rechaza el duplicado y devuelve una validación comprensible.

### CA-146-04 — Catálogo común de documentos
**Dado** que existe el catálogo inicial de tipos de documentos, **cuando** el administrador edita una preparatoria, **entonces** puede asociar instrucciones a los tipos disponibles sin crear tipos nuevos desde esa pantalla.

### CA-146-05 — Instrucciones particulares
**Dado** que dos preparatorias tienen el mismo tipo de documento, **cuando** se consulta cada plantel, **entonces** se muestran las instrucciones particulares de cada uno.

### CA-146-06 — Número de aspirantes
**Dado** que existen aspirantes asociados a un plantel, **cuando** se consulta su ficha, **entonces** el número se obtiene de los registros de SIRA y no de un campo capturado manualmente.

### CA-146-07 — Trámites
**Dado** que una preparatoria tiene trámites registrados, **cuando** el administrador abre su editor, **entonces** puede consultar y modificar la lista hija de trámites sin confundirla con el catálogo común de tipos de documentos.

### CA-146-08 — Administración de categorías
**Dado** que el administrador crea, edita o elimina una categoría, **cuando** guarda la operación, **entonces** se aplican las reglas de integridad: categoría persistida con al menos una pregunta y sin eliminación mientras tenga preguntas asociadas.

### CA-146-09 — Registro de FAQ
**Dado** que el administrador registra una FAQ, **cuando** proporciona categoría, pregunta y respuesta, **entonces** el sistema conserva la información para consulta posterior.

### CA-146-10 — Alcance de FAQ
**Dado** que existen FAQ generales y específicas, **cuando** el servicio consulta conocimiento para un aspirante, **entonces** puede distinguir el alcance y no devuelve como general una respuesta limitada a otro programa/proceso.

### CA-146-11 — Mensaje HU8
**Dado** que una FAQ debe publicarse en HU8, **cuando** se crea o modifica, **entonces** se genera o actualiza su mensaje de tipo `respuesta` y se conserva una relación estable.

### CA-146-12 — Idempotencia
**Dado** que se procesa más de una vez la generación del mensaje de una misma FAQ, **cuando** se repite la operación, **entonces** no se crean mensajes duplicados.

### CA-146-13 — Permisos
**Dado** que un usuario sin privilegios administrativos intenta modificar el Centro de Conocimiento, **cuando** envía la solicitud, **entonces** el servidor rechaza la operación.

## 10. Distribución y dependencias de HU10

| Tarea HU10 | Alcance | Dependencia funcional |
|---|---|---|
| HU10-2 | Prototipo de pestañas Preparatorias y FAQ | Esta definición y Figma |
| HU10-3 | Modelo de datos y unificación con preparatorias semilla | Preparatorias, documentos, trámites y FAQ |
| HU10-4 | Endpoints de preparatorias | Datos y reglas de CCT |
| HU10-5 | Carga y entrega de logotipos | Campo de logotipo opcional |
| HU10-6 | Trámites por preparatoria | Lista hija independiente por plantel |
| HU10-7 | Endpoints de FAQ | Categorías y estructura de preguntas/respuestas |
| HU10-8 | Generación de mensajes HU8 | Relación FAQ-mensaje y contrato HU8 |
| HU10-9 | API interna de consulta del bot | Alcance y estructura del conocimiento |
| HU10-10 | Pestaña Preparatorias | Prototipo y endpoints |
| HU10-11 | Editor de documentos y trámites | Catálogo común e instrucciones por plantel |
| HU10-12 | Pestaña FAQ | Categorías y FAQ |
| HU10-13 | Aviso de mensajes generados | Integración HU10-8 |
| HU10-14 | Pruebas unitarias e integración | Reglas y contratos implementados |
| HU10-15 | E2E y aceptación HU10 | Integración completa |

## 11. Fuera del alcance de EQ-146

Este ticket es de análisis funcional (2 puntos). No comprende desarrollo de interfaces, endpoints, migraciones, carga efectiva de archivos, generación efectiva de mensajes HU8, algoritmos de IA, búsqueda semántica ni integración con WhatsApp.

## 12. Registro de decisiones y trazabilidad

| Tema | Base | Decisión para continuar |
|---|---|---|
| Separación Preparatorias/FAQ | Figma y aclaración del responsable | Módulos independientes |
| Documentos | Recuerdo de reunión y Figma | Catálogo común fijo; instrucciones por plantel |
| CCT | Recuerdo de reunión y Figma | Opcional y única al capturarse |
| Número de aspirantes | Figma y aclaración del responsable | Cálculo desde registros SIRA |
| Categorías FAQ | Recuerdo de reunión y Figma | Crear, editar y eliminar, respetando integridad |
| Preguntas/respuestas | Figma | Categoría, pregunta y respuesta |
| Alcance FAQ | Respuesta del responsable | General o específico por programa/proceso |
| Llaves HU8 | Contrato HU8 y decisión del responsable | Generación automática definida por equipo técnico |
| Permisos | Recuerdo del responsable y contrato HU8 | Administrador general administra; HU8 sigue en solo lectura |
| Trámites | HU10-6 y HU10-11 de Jira | Lista hija independiente por preparatoria; estructura mínima: nombre y descripción |

**Nota:** estas decisiones constituyen la línea base operativa del equipo para el proyecto final. No se atribuyen al PO ni se presentan como aprobación formal suya.

## 13. Criterio de cierre del ticket

EQ-146 puede considerarse terminado como **definición funcional del equipo para el proyecto final**, siempre que el equipo acepte explícitamente sustituir la validación del PO no disponible por esta línea base documentada.

El cierre no debe describirse como “aprobado por el PO”. El comentario de Jira debe indicar que la definición se completó con base en Figma, Jira, el contrato HU8, BASE-12 y decisiones operativas del equipo ante la indisponibilidad del PO.

El desarrollo de interfaces, modelo de datos, endpoints, integración y pruebas continúa en las tareas correspondientes de HU10.
