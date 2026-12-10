# Dashboard — EliasyMuñoz Abogados

Panel privado para ver leads y conversaciones. Next.js + TypeScript + Tailwind CSS + PostgreSQL.

## Requisitos

- Node.js 18+
- PostgreSQL con las tablas `eliasymunozabogados_leads` y `eliasymunozabogados_chat_histories`

## Instalación local

1. Clonar el repositorio e instalar dependencias:

```bash
npm install
```

2. Copiar variables de entorno:

```bash
cp .env.example .env
```

3. Editar `.env` y rellenar:

- `DATABASE_URL`: URL de conexión a PostgreSQL (ej. `postgresql://user:pass@host:5432/dbname`)
- `DASHBOARD_PASSWORD`: Contraseña única para acceder al dashboard
- `SESSION_SECRET`: Cadena aleatoria larga para firmar la cookie de sesión (ej. `openssl rand -hex 32`)
- `NODE_ENV`: `development` o `production`

4. Arrancar en desarrollo:

```bash
npm run dev
```

5. Abrir [http://localhost:3000](http://localhost:3000). Serás redirigido al login; introduce `DASHBOARD_PASSWORD`.

## Scripts

- `npm run dev` — Desarrollo con hot reload
- `npm run build` — Build de producción
- `npm run start` — Servidor de producción (tras `npm run build`)
- `npm run lint` — Linter
- `npm test` — Pruebas (ver «Pruebas»)

## Despliegue en Easypanel (Dockerfile)

1. Subir el proyecto a GitHub.

2. En Easypanel, crear un nuevo servicio desde GitHub:
   - Método de compilación: **Dockerfile**
   - Repositorio: tu repo (ej. `smiralbell/VICENTE`)
   - Puerto: `3000`

3. **Importante:** Configurar las variables de entorno **del contenedor en ejecución** (no solo “Build args”). En el servicio, en la sección **Variables de entorno** / **Environment**, añadir:
   - `DATABASE_URL` — URL de PostgreSQL
   - `DASHBOARD_PASSWORD` — Contraseña del panel
   - `SESSION_SECRET` — Cadena aleatoria (ej. `openssl rand -hex 32`)
   - `WEBHOOK_OFFWORK_URL` — URL del webhook n8n (opcional)
   - `NODE_ENV=production`

   Si solo se configuran como *build args*, el login fallará porque en runtime no existirán y la cookie de sesión no se creará.

4. Desplegar. La base de datos debe ser accesible desde el servidor donde corre Easypanel.

## Estructura

- `app/(dashboard)/` — Rutas protegidas: inicio, leads, conversaciones
- `app/login/` — Pantalla de login
- `app/api/login` y `app/api/logout` — Autenticación
- `lib/db.ts` — Conexión y consultas a PostgreSQL
- `lib/auth.ts` — Sesión por cookie
- `middleware.ts` — Protección de rutas y redirección al login

## MCP de socios (solo lectura)

`POST /api/mcp` es un servidor MCP (Streamable HTTP, sin estado) para que un socio consulte el sistema desde su Claude:
leads, citas, conversaciones, llamadas, auditorías, prompts y herramientas de la IA, agentes de voz de Retell, base de
conocimiento, estado, errores y costes. No escribe nada. Código en `lib/mcp/` y `app/api/mcp/route.ts`.

1. Crear las tablas una vez: ejecutar `sql/mcp.sql` en la base de datos (tokens y registro de errores).
2. Crear un token por socio (se muestra una sola vez; solo se guarda su hash):
   ```bash
   node scripts/mcp-token.mjs crear "Nombre del socio" 90
   node scripts/mcp-token.mjs listar
   node scripts/mcp-token.mjs revocar <id>
   ```
3. El socio lo conecta:
   - Claude Code: `claude mcp add --transport http elias-munoz https://<dominio>/api/mcp --header "Authorization: Bearer <token>"`
   - Claude (web o escritorio), conector personalizado: `https://<dominio>/api/mcp?token=<token>`

Todas sus consultas SQL van en una transacción de solo lectura (`readOnlyQuery` en `lib/db.ts`): la base de datos
rechaza cualquier escritura. La única escritura es el registro del coste de OpenAI cuando se pregunta al RAG.

Base de conocimiento (RAG): `consultar_rag` hace la misma búsqueda que `sistema_rag` (la IA del chat y de voz) y
devuelve enteros los fragmentos encontrados, con id, categoría y distancia, y la respuesta que recibe la IA.
`ver_documentos_rag` da el recuento y, con `id`, un fragmento entero.

Los errores de producción se guardan en `eliasymunozabogados_logs` desde que existe la tabla (`listar_logs`).

Cada correo que envía el sistema (enviado o fallido) se guarda en `eliasymunozabogados_emails` (`sql/emails.sql`),
con destinatarios, asunto, texto y HTML, y se consulta con `listar_correos` y `ver_correo`.

## Registro de cambios

Cada cambio del sistema se explica en lenguaje sencillo en `cambios/` (un archivo por cambio, con el índice en
`cambios/README.md`), en el mismo commit que el cambio. El MCP lo sirve con `ver_cambios`. Cómo añadir uno: ver
`cambios/README.md`.

## Pruebas

```bash
npm test
```

Ejecuta `scripts/test-*.mjs` con Node 22.18+ o 24, sin base de datos ni claves reales (usan los stubs de
`scripts/test-stubs/`).

## Seguridad

- Credenciales solo en variables de entorno.
- Conexión a la base de datos solo en servidor.
- Consultas parametrizadas con `pg`.
- Login por contraseña única y cookie de sesión segura (httpOnly, sameSite, secure en producción).
- Cabeceras de seguridad básicas (X-Content-Type-Options, X-Frame-Options, etc.).
