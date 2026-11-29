# Ghetto

Ghetto es una app web instalable para un grupo privado. Al conectar Supabase y las funciones de Netlify, las cuentas se crean con invitaciones de un solo uso y los mensajes se guardan y sincronizan en tiempo real. Si falta la conexión, la app muestra una pantalla de configuración y no guarda mensajes en local.

## Funciones

- Interfaz adaptable a móvil, instalable como PWA y preparada para evitar el zoom accidental al tocar dos veces.
- Inicio de sesión con correo y contraseña.
- Recuperación de contraseña por correo con enlace de vuelta a la app.
- Registro por enlace de invitación creado por un perfil administrador y fácil de compartir por WhatsApp. Al abrirlo, el formulario de registro carga el código automáticamente.
- Códigos de un solo uso, con caducidad de siete días. En la base de datos solo se guarda el hash del código.
- Mensajes de texto en un grupo privado, con autorización por fila (RLS) y actualizaciones en tiempo real.
- Edición del nombre y estado del perfil, guardados en Supabase con permisos limitados al propio usuario.

## Preparar Supabase

1. Crea un proyecto de Supabase y ejecuta `supabase/schema.sql` en el SQL Editor. El esquema puede volver a ejecutarse para añadir cambios de columnas y políticas.
2. En Authentication, desactiva el registro público de usuarios. El alta normal pasa por la función protegida de Netlify, que comprueba la invitación antes de crear cada usuario.
3. Crea la cuenta inicial del administrador desde Authentication → Users → Add user y confirma su correo.
4. En el SQL Editor, asígnale el rol de administrador sustituyendo el correo:

   ```sql
   update public.profiles
   set role = 'admin', is_active = true
   where id = (select id from auth.users where email = lower('tu-correo@ejemplo.com'));
   ```

5. Activa Realtime para `public.messages` si todavía no aparece habilitado en el proyecto. El esquema también la añade a `supabase_realtime`.

## Variables de entorno en Netlify

Configura estas variables en el sitio de Netlify, para los contextos de producción y deploy preview:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (solo la usan las Netlify Functions; nunca la pongas en el navegador ni en GitHub)

Comando de build: `npm run build`. Netlify instala las dependencias desde `package.json`; el build genera `dist/`. Directorio de publicación: `dist`. Directorio de funciones: `netlify/functions`.

Cuando haya un dominio de Netlify, añádelo a Authentication → URL Configuration → Redirect URLs. La app usa correo y contraseña y no requiere OAuth.

## Ejecutar en local

Usa `npm install` y Netlify CLI para servir funciones y estáticos (`netlify dev`) con las variables de entorno definidas localmente. No subas un archivo `.env` con claves al repositorio.

## Privacidad y límites

Los códigos de invitación duran siete días y se pueden canjear una sola vez. Los miembros pueden leer perfiles y mensajes del grupo; las invitaciones solo son accesibles mediante funciones del servidor. Esta primera versión sincroniza un único chat grupal y solo admite texto; no incluye llamadas, adjuntos ni cifrado de extremo a extremo.
