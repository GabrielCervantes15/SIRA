import http from "node:http";
import { readFile } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directorio = path.dirname(fileURLToPath(import.meta.url));
const puerto = Number(process.env.PORT || 8002);
const tipos = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const servidor = http.createServer((solicitud, respuesta) => {
  let ruta;
  try {
    ruta = decodeURIComponent(new URL(solicitud.url, "http://localhost").pathname);
  } catch {
    respuesta.writeHead(400);
    respuesta.end("Solicitud no válida");
    return;
  }

  if (ruta === "/") ruta = "/index.html";
  const archivo = path.resolve(directorio, `.${ruta}`);
  if (archivo !== directorio && !archivo.startsWith(`${directorio}${path.sep}`)) {
    respuesta.writeHead(403);
    respuesta.end("Acceso denegado");
    return;
  }

  readFile(archivo, (error, contenido) => {
    if (error) {
      respuesta.writeHead(error.code === "ENOENT" ? 404 : 500, { "Content-Type": "text/plain; charset=utf-8" });
      respuesta.end(error.code === "ENOENT" ? "Archivo no encontrado" : "No se pudo leer el archivo");
      return;
    }
    respuesta.writeHead(200, {
      "Content-Type": tipos[path.extname(archivo).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    respuesta.end(contenido);
  });
});

servidor.listen(puerto, "127.0.0.1", () => {
  console.log(`EQ-162 disponible en http://localhost:${puerto}`);
  console.log("Presiona Ctrl+C para detener el servidor.");
});
