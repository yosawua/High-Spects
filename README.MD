# High Spects

PWA de organización personal para materias, tareas, eventos e hitos. La interfaz está en español y presenta las fechas en la zona horaria `America/Monterrey`. Vite genera el manifiesto y el service worker para instalación y actualización automática.

## Requisitos

- Node.js 20.19+ o 22.12+
- Proyecto de Supabase

## Desarrollo local

1. Instala las dependencias con `npm install`.
2. Copia `.env.example` como `.env.local` y completa `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con la URL y la clave pública anon/publishable de tu proyecto. La URL debe ser la URL raíz del proyecto (por ejemplo, `https://<project-ref>.supabase.co`), sin `/rest/v1`, espacios ni rutas adicionales.
3. Aplica en orden las migraciones de `supabase/migrations/` (SQL Editor o Supabase CLI).
4. En Supabase Auth, crea el único usuario de la aplicación. El registro público no está habilitado desde el cliente.
5. Ejecuta `npm run dev`.

La clave service role y cualquier secreto deben permanecer en el servidor; no los pongas en variables `VITE_*`.

En Vercel configura las mismas dos variables públicas para los entornos que uses (Preview y Production). Si falla una petición de red, la app muestra el método, la URL y el error del navegador, conserva los campos y permite reintentar. Comprueba que el host de Supabase resuelva y que las claves correspondan al proyecto; el service worker solo precachea recursos estáticos propios.

## Fase 1

Incluye inicio de sesión, gestión de materias, tareas, eventos e hitos, vista Hoy y calendario mensual. El tema Neón pixel es el predeterminado; se puede cambiar entre Neón pixel y Gris aqua desde el selector de tema. La preferencia se guarda en `localStorage` para aplicarse antes de pintar la interfaz y en `public.profiles` con RLS. Los temas viven en `src/themes/`: cada archivo de tema redefine tokens y el registro está en `src/themes/index.ts`.

Las políticas RLS limitan cada fila al usuario propietario. Para compilar y validar TypeScript:

```sh
npm run build
```

## Fase 3

El calendario abre una vista de día al seleccionar una fecha. Incluye tareas, eventos, hitos y
recordatorios en una línea horaria; tareas, eventos y recordatorios se pueden editar y borrar, y
las tareas y recordatorios se pueden completar. Antes de usar recordatorios, aplica la migración
`20261230224500_day_view_reminders.sql` en Supabase.
