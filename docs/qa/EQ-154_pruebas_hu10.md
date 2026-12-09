# EQ-154 · Matriz de pruebas de consulta FAQ para el bot

**Historia:** HU10-9 · API interna de consulta para el bot con puntuación y umbral.
**Archivo automatizado:** `test/eq154-consulta-faq.test.js`
**Umbral usado por defecto:** `0.70` (provisional del equipo, pendiente de validación del PO).

| ID | Escenario | Resultado esperado |
|---|---|---|
| EQ154-01 | API interna disponible desde el módulo Conocimiento | Expone `consultaBot.consultar` y umbral `0.70`. |
| EQ154-02 | Normalización de acentos, mayúsculas, puntuación y variaciones comunes | Produce tokens estables y puntuación reproducible. |
| EQ154-03 | Repetir la misma consulta | Produce la misma puntuación dentro de `0.00–1.00`. |
| EQ154-04 | Consulta FAQ GENERAL sin contexto de programa | Puede devolver respuesta si supera el umbral. |
| EQ154-05 | Consulta FAQ ESPECIFICO con el programa correcto | Puede devolver la respuesta específica. |
| EQ154-06 | Consulta con programa distinto o sin contexto | No devuelve una FAQ específica de otro programa. |
| EQ154-07 | Mejor puntuación inferior al umbral | No entrega respuesta; motivo `UMBRAL_NO_ALCANZADO`. |
| EQ154-08 | No existen coincidencias aplicables | No entrega respuesta; motivo `SIN_COINCIDENCIA_APLICABLE`. |
| EQ154-09 | Consulta sin dos términos útiles | No entrega respuesta; motivo `CONSULTA_INSUFICIENTE`. |
| EQ154-10 | Dos FAQ del mismo alcance empatan con respuestas distintas | No elige arbitrariamente; motivo `COINCIDENCIA_AMBIGUA`. |
| EQ154-11 | Empate entre FAQ GENERAL y ESPECIFICO aplicable | Prioriza la específica. |
| EQ154-12 | Pregunta vacía, excesiva o contexto inválido | Rechaza con error `400` y código estable. |
| EQ154-13 | Umbral menor que 0, mayor que 1 o no numérico | Rechaza la configuración. |
| EQ154-14 | Acceso a la interfaz desde el servidor ensamblado | `servidor.modulos.conocimiento.consultaBot` está disponible para consumo interno. |

## Ejecución

```powershell
node --test test/eq154-consulta-faq.test.js
npm test
npm run lint
```

La matriz verifica el servicio interno y sus reglas. No sustituye la prueba E2E del bot ni la validación del PO; estas dependen de EQ-137 y de la aceptación funcional correspondiente.
