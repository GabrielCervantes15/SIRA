import test from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";
import { crearProveedorAutenticacionSimulado } from "../src/modulos/autenticacion/index.js";
import { crearModuloMonitoreo } from "../src/modulos/monitoreo/index.js";

const ADMIN = "00000100001";
const ANA = "00000252115";
const BETO = "00000233231";
const PASSWORD = "PruebaSIRA-2026!";

const USUARIOS = [
  {
    idInstitucional: ADMIN,
    password: PASSWORD,
    nombreCompleto: "Administradora de prueba",
    correoInstitucional: "admin.qa@itson.edu.mx",
    telefono: "6440000001",
    activo: true,
  },
  {
    idInstitucional: ANA,
    password: PASSWORD,
    nombreCompleto: "Ana Colaboradora",
    correoInstitucional: "ana.qa@itson.edu.mx",
    telefono: "6440000002",
    activo: true,
  },
  {
    idInstitucional: BETO,
    password: PASSWORD,
    nombreCompleto: "Beto Colaborador",
    correoInstitucional: "beto.qa@itson.edu.mx",
    telefono: "6440000003",
    activo: true,
  },
];

const USUARIOS_CRM = [
  { idInstitucional: ADMIN, rol: "administrador", activo: true },
  { idInstitucional: ANA, rol: "colaborador", activo: true },
  { idInstitucional: BETO, rol: "colaborador", activo: true },
];

const ASPIRANTES = [
  {
    id: "asp-qa-001",
    folioSolicitud: "FOL-QA-001",
    nombreCompleto: "Aspirante de Ana",
    correo: "aspirante.ana@example.test",
    telefono: "6440000101",
    carreraSolicitada: "Ingeniería en Software",
    preparatoriaProcedencia: "CBTIS 37",
    periodo: "2027-1",
    fechaSolicitud: "2026-11-01T10:00:00.000Z",
    fechaUltimaActividad: "2026-11-02T10:00:00.000Z",
    estadoSolicitud: "EN_REVISION",
    semaforo: "ROJO",
    colaboradorId: "colab-001",
  },
  {
    id: "asp-qa-002",
    folioSolicitud: "FOL-QA-002",
    nombreCompleto: "Aspirante de Beto",
    correo: "aspirante.beto@example.test",
    telefono: "6440000102",
    carreraSolicitada: "Ingeniería Industrial",
    preparatoriaProcedencia: "COBACH 1",
    periodo: "2027-1",
    fechaSolicitud: "2026-11-03T10:00:00.000Z",
    fechaUltimaActividad: "2026-11-04T10:00:00.000Z",
    estadoSolicitud: "RECIBIDA",
    semaforo: "NARANJA",
    colaboradorId: "colab-002",
  },
];

const DATOS_SEMILLA_MONITOREO = {
  aspirantes: ASPIRANTES,
  conversaciones: [
    {
      id: "msg-qa-001",
      aspiranteId: "asp-qa-002",
      direccion: "ENTRANTE",
      remitenteTipo: "ASPIRANTE",
      contenido: "Mensaje privado de prueba",
      fechaEnvio: "2026-11-04T11:00:00.000Z",
    },
  ],
  historial: [
    {
      id: "hist-qa-001",
      aspiranteId: "asp-qa-002",
      tipoEvento: "MENSAJE_RECIBIDO",
      titulo: "Mensaje recibido",
      detalle: "Actividad privada de prueba",
      fechaEvento: "2026-11-04T11:00:00.000Z",
    },
  ],
};

async function conServidor(callback) {
  const proveedor = crearProveedorAutenticacionSimulado({ usuarios: USUARIOS });
  const moduloMonitoreo = crearModuloMonitoreo({ datosSemilla: DATOS_SEMILLA_MONITOREO });
  const servidor = crearServidor({
    usuarios: USUARIOS,
    usuariosCrm: USUARIOS_CRM,
    proveedor,
    moduloMonitoreo,
  });

  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    await callback({ base, servidor });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

async function iniciarSesion(base, idInstitucional) {
  const respuesta = await fetch(`${base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identificador: idInstitucional, password: PASSWORD }),
  });
  assert.equal(respuesta.status, 200, `login esperado para ${idInstitucional}`);
  return respuesta.headers.get("set-cookie").split(";")[0];
}

test("[EQ-175 S1] las APIs protegidas rechazan solicitudes sin sesión", async () => {
  await conServidor(async ({ base }) => {
    const rutas = [
      "/api/v1/conocimiento/tipos-documento",
      "/api/v1/mensajes",
      "/api/v1/colaboradores/registro/catalogo",
      "/api/v1/configuracion/envio",
      "/api/monitoreo/aspirantes",
    ];

    for (const ruta of rutas) {
      const respuesta = await fetch(`${base}${ruta}`);
      assert.equal(respuesta.status, 401, `${ruta} debe exigir sesión`);
    }
  });
});

test("[EQ-175 S2] un colaborador autenticado no puede usar APIs administrativas", async () => {
  await conServidor(async ({ base }) => {
    const cookie = await iniciarSesion(base, ANA);
    const rutas = [
      "/api/v1/conocimiento/tipos-documento",
      "/api/v1/mensajes",
      "/api/v1/colaboradores/registro/catalogo",
      "/api/v1/configuracion/envio",
    ];

    for (const ruta of rutas) {
      const respuesta = await fetch(`${base}${ruta}`, { headers: { Cookie: cookie } });
      assert.equal(respuesta.status, 403, `${ruta} debe rechazar rol colaborador`);
    }
  });
});

test("[EQ-175 S3] la sesión usa cookie HttpOnly, SameSite=Lax y respuestas sin caché", async () => {
  await conServidor(async ({ base }) => {
    const login = await fetch(`${base}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identificador: ANA, password: PASSWORD }),
    });

    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie");
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\//i);
    assert.match(cookie, /Max-Age=/i);
    assert.equal(login.headers.get("cache-control"), "no-store");
    assert.equal(login.headers.get("x-content-type-options"), "nosniff");

    const cuerpo = await login.json();
    assert.equal(cuerpo.usuario.idInstitucional, ANA);
    assert.equal(JSON.stringify(cuerpo).includes(PASSWORD), false);

    const pagina = await fetch(base);
    assert.equal(pagina.status, 200);
    assert.equal(pagina.headers.get("x-frame-options"), "DENY");
    assert.equal(pagina.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.equal(
      pagina.headers.get("permissions-policy"),
      "camera=(), microphone=(), geolocation=()",
    );
  });
});

test("[EQ-175 S4] una cookie malformada se trata como sesión inválida y no provoca HTTP 500", async () => {
  await conServidor(async ({ base }) => {
    const invalida = await fetch(`${base}/api/v1/auth/session`, {
      headers: { Cookie: "sira_session=%E0%A4%A" },
    });
    assert.equal(invalida.status, 401);
    assert.equal((await invalida.json()).codigo, "SESION_NO_VALIDA");

    const cookieValida = await iniciarSesion(base, ANA);
    const mixta = await fetch(`${base}/api/v1/auth/session`, {
      headers: { Cookie: `otra=%E0%A4%A; ${cookieValida}` },
    });
    assert.equal(mixta.status, 200);
  });
});

test("[EQ-175 S5] el expediente, historial y conversación respetan la cartera del colaborador", async () => {
  await conServidor(async ({ base }) => {
    const cookieAna = await iniciarSesion(base, ANA);
    const propia = await fetch(`${base}/api/monitoreo/aspirantes/asp-qa-001`, {
      headers: { Cookie: cookieAna },
    });
    assert.equal(propia.status, 200);

    const rutasAjena = [
      "/api/monitoreo/aspirantes/asp-qa-002",
      "/api/monitoreo/aspirantes/asp-qa-002/actividades",
      "/api/monitoreo/aspirantes/asp-qa-002/conversacion",
    ];

    for (const ruta of rutasAjena) {
      const respuesta = await fetch(`${base}${ruta}`, { headers: { Cookie: cookieAna } });
      assert.equal(respuesta.status, 403, `${ruta} no debe filtrar datos de otra cartera`);
    }
  });
});

test("[EQ-175 S6] los caracteres de una cadena tipo SQL se tratan como texto y no amplían la cartera", async () => {
  await conServidor(async ({ base }) => {
    const cookieAna = await iniciarSesion(base, ANA);
    const termino = encodeURIComponent("' OR 1=1 --");
    const respuesta = await fetch(
      `${base}/api/monitoreo/aspirantes?nombre=${termino}&limit=50`,
      { headers: { Cookie: cookieAna } },
    );

    assert.equal(respuesta.status, 200);
    const resultado = await respuesta.json();
    assert.equal(resultado.total, 0);
    assert.ok(resultado.aspirantes.every((aspirante) => aspirante.colaboradorId === "colab-001"));
  });
});
