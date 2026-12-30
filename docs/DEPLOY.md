# Despliegue manual en GitHub Pages

El proyecto de destino es [Francisco-PH/caudal-pwa](https://github.com/Francisco-PH/caudal-pwa). La aplicación original sigue en su propia ruta. El flujo [pages.yml](../.github/workflows/pages.yml) solo responde a una ejecución manual sobre `main`. Subir un commit a esa rama solo ejecuta [Verificar PWA](../.github/workflows/verificar.yml), que prueba el código sin permisos de despliegue. El flujo manual reutiliza esas pruebas antes de publicar.

## Antes de publicar

- Revisa la visibilidad de **todo el repositorio**, incluido el historial. GitHub Free permite Pages en repositorios públicos. Con un plan compatible se puede mantener privado el código. El sitio de una cuenta personal es público aunque el repositorio sea privado. [Disponibilidad y visibilidad según GitHub](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).
- Conserva fuera del repositorio cualquier respaldo, estado de cuenta o exportación. La publicación entrega los archivos estáticos de `dist/`, con la semilla ficticia para la demo. Caudal guarda las cuentas y los movimientos en el dispositivo.
- Para trasladar datos existentes, exporta primero un respaldo cifrado en la instalación original. Guarda la frase de recuperación por separado. Comprueba que tienes el archivo antes de cambiar de instalación.

## Publicar cuando se autorice

1. En [Settings → Pages](https://github.com/Francisco-PH/caudal-pwa/settings/pages), comprueba que **Build and deployment → Source** indique **GitHub Actions**. Elegir **Deploy from a branch** expondría archivos del repositorio sin compilar la aplicación.
2. Abre [Actions → Publicar en GitHub Pages](https://github.com/Francisco-PH/caudal-pwa/actions/workflows/pages.yml). En **Run workflow**, selecciona `main` y confirma **Run workflow**.
3. La tarea de compilación instala las versiones fijadas con `npm ci` y ejecuta `npm run check`. A continuación instala los navegadores y prueba el mismo paquete bajo `/caudal-pwa/`. Si falla una verificación, el despliegue queda bloqueado. Solo el trabajo de despliegue recibe permisos para publicar.
4. Cuando finalice **deploy**, abre la URL HTTPS que informe GitHub. Sin dominio personalizado, la dirección prevista es `https://francisco-ph.github.io/caudal-pwa/`. La última barra conserva las rutas relativas de los recursos.
5. Sigue la [guía de instalación](USER_GUIDE.md#instalar-en-el-iphone). Prueba con datos ficticios antes de registrar movimientos reales.

Para actualizar, sube los cambios revisados y vuelve a ejecutar el flujo manual. Para deshacer una actualización de código, revierte el cambio en Git, comprueba la compatibilidad del esquema y ejecuta el flujo sobre la revisión corregida. Conserva los datos locales y los respaldos. Borrar el almacenamiento del sitio puede eliminar el libro.

## Verificar sin publicar

```sh
npm ci
npm run check
npx playwright install webkit chromium --only-shell
npm run test:pages
npx vite preview --host 127.0.0.1 --port 4173 --strictPort --base /caudal-pwa/
```

Abre [la PWA local](http://127.0.0.1:4173/caudal-pwa/). El recorrido automatizado utiliza su propio servidor temporal en el puerto 4317. Desde el iPhone, una dirección HTTP de red local no equivale a HTTPS. El archivo de vista previa usa memoria temporal y carece de instalación y persistencia.

## Datos entre instalaciones

La ruta `/caudal-pwa/` usa la base y las preferencias `caudal-pwa`. La original `/caudal/` conserva `caudal`. Son nombres distintos dentro del mismo origen web, sin aislamiento de seguridad entre scripts de ese origen. Para una separación de seguridad completa se requiere otro origen. Evita alojar código de terceros en el mismo dominio. Si cambia la ruta o el dominio, revisa [namespace.ts](../src/storage/namespace.ts), haz un respaldo y repite las pruebas con la ruta definitiva.

## Otros alojamientos

También puedes servir el contenido de `dist/` en un alojamiento estático HTTPS. Para los que admiten el archivo `_headers`, se incluyen directivas de caché en [public/_headers](../public/_headers). El flujo de GitHub Pages no depende de esas cabeceras.

[Documentación de GitHub sobre flujos de Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
