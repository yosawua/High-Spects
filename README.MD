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
recordatorios; los eventos con horario ocupan su duración real y los eventos de todo el día o de
varios días aparecen como franjas en cada fecha correspondiente. Los eventos con horario
encimados se muestran lado a lado. Cada evento puede tener sus propias tareas e hitos (partes),
además de las tareas normales del día. Tareas, eventos y recordatorios se pueden editar y borrar,
y las tareas y recordatorios se pueden completar.

Antes de usar recordatorios, aplica la migración `20261230224500_day_view_reminders.sql` en
Supabase. Para habilitar eventos de todo el día, aplica también
`supabase/migrations/20261231223700_event_schedule_and_tasks.sql`, después de las migraciones
anteriores. Es aditiva: agrega `events.is_all_day` con valor predeterminado `false`, sin actualizar
ni eliminar eventos existentes. Puedes ejecutar el archivo completo desde el SQL Editor o, con
Supabase CLI vinculado al proyecto correcto, ejecutar `supabase db push`.

## Fase 4: Estudios, proyectos y archivos

En **Estudios** se agrupan las tareas por materia o en **General**. Cada materia
tiene secciones de Tareas, Proyectos y Archivos; los proyectos requieren nombre
y materia, y permiten descripción, fecha objetivo y estado. Los archivos se
guardan en el bucket privado `study-files`, dentro de una carpeta con el ID del
usuario. Se aceptan PDF, JPEG, PNG, WebP y GIF de hasta 10 MiB. Abrir crea un
enlace firmado temporal; compartir primero descarga el archivo y usa el diálogo
nativo cuando el navegador lo admite, o un enlace firmado de 24 horas para
WhatsApp.

Para habilitar esta fase sin borrar ni modificar los datos existentes:

1. Aplica **una sola vez** `supabase/migrations/20261230230000_studies_projects_files.sql`
   después de las migraciones de las fases anteriores. En el SQL Editor de
   Supabase, abre el archivo local, copia todo su contenido, pégalo en una nueva
   consulta y ejecútala en el proyecto correcto. Alternativamente, con Supabase
   CLI vinculado al proyecto correcto, ejecuta `supabase db push`.
2. La migración crea las tablas `projects` y `study_files`, habilita RLS y crea
   las políticas de propietario. También crea o configura el bucket privado
   `study-files`, con límite y tipos MIME permitidos, y sus políticas de acceso
   por carpeta de usuario. No hace falta crear el bucket ni políticas a mano en
   Storage.
3. En Supabase **Storage → Buckets**, confirma que `study-files` aparece como
   privado y que su límite es 10 MiB. No hagas público el bucket ni agregues
   políticas abiertas.
4. Recarga la aplicación. Si la migración todavía no está aplicada, las tareas
   y funciones existentes siguen disponibles, y Proyectos/Archivos muestran que
   falta aplicarla.

### Fases opcionales de proyecto

Cada proyecto puede tener cero o más fases con nombre, fecha límite opcional y
estado pendiente, en progreso o completado. El porcentaje de avance se calcula
con las fases completadas. Esta ampliación no cambia la migración anterior ni
los datos existentes: aplica después
`supabase/migrations/20261230233700_project_phases.sql` desde el SQL Editor
(contenido completo del archivo) o con `supabase db push` desde el proyecto
correctamente vinculado. La tabla nueva tiene RLS por usuario y se elimina en
cascada solo cuando se elimina su proyecto.

## Fase 5: perfil y ajustes

Al pulsar el avatar se abren los ajustes para el nombre, la foto, el tema, las
animaciones y el cierre de sesión. La foto se puede reubicar y ampliar en un
recorte cuadrado; se exporta a JPEG de 512 × 512 antes de subirla. La imagen
original debe ser JPG, PNG o WebP y no superar 10 MiB.

Aplica después `supabase/migrations/20261230234200_profile_settings.sql` desde
el SQL Editor (copia el contenido completo) o con `supabase db push` en el
proyecto correctamente vinculado. La migración agrega columnas a `profiles`
sin borrar datos y crea el bucket privado `profile-avatars`, limitado a 2 MiB
y JPEG, con políticas RLS restringidas a la carpeta del usuario. En Storage,
confirma que el bucket permanezca privado; no requiere configuración manual
adicional.

## Fase 6: economía personal

Economía incluye categorías editables de ingreso y gasto, movimientos en MXN
(monto `numeric(12,2)`, fecha y nota), resumen mensual, gastos por categoría y
presupuestos por categoría de gasto. La barra de presupuesto indica el consumo,
lo disponible o el excedente. Las categorías usadas por movimientos o
presupuestos no se pueden borrar para proteger el historial.

Aplica una sola vez `supabase/migrations/20261231000025_personal_finance.sql`:
en el proyecto correcto de Supabase, abre **SQL Editor → New query**, copia el
contenido completo del archivo local y ejecútalo. La migración crea las tablas
`money_categories`, `money_transactions` y `monthly_budgets` con RLS; no modifica
ni elimina tablas o datos anteriores. Después recarga la aplicación, crea tus
categorías y registra movimientos. No había tablas ni flujos preexistentes de
gastos, productos, códigos de barras, sucursales o precios que reutilizar.
