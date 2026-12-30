import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * Genera sw.js al final del build con la lista exacta de archivos a precachear.
 * Sin Workbox: el service worker es pequeño, auditable y no hace peticiones a terceros.
 */
function serviceWorker(): Plugin {
  return {
    name: 'caudal-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const publicFiles = ['manifest.webmanifest', 'icons/icon.svg', 'icons/apple-touch-icon.png',
        'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
      const assets = ['./', './index.html', ...[...files, ...publicFiles].map(path => './' + path)];
      // También renovar la caché si solo cambia el HTML, el manifiesto o un ícono.
      const hash = createHash('sha256');
      for (const path of files.sort()) {
        const item = bundle[path]!;
        hash.update(path).update(item.type === 'chunk' ? item.code : item.source);
      }
      for (const path of publicFiles) hash.update(path).update(readFileSync('public/' + path));
      const version = hash.digest('hex').slice(0, 12);
      const source = `/* Caudal service worker — generado en el build. */
const PREFIX = 'caudal-' + self.registration.scope + '-';
const CACHE = PREFIX + '${version}';
const ASSETS = ${JSON.stringify([...new Set(assets)])};
const STATIC = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map(path => new Request(path, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // Solo los archivos estáticos de esta versión, sin depender de Vary: Origin del hosting.
  const cached = async (key) => (await caches.open(CACHE)).match(key, { ignoreVary: true });
  if (req.mode === 'navigate') {
    url.hash = '';
    url.search = '';
    if (!STATIC.has(url.href)) return;
    // No sustituir el HTML de esta versión con el de un despliegue aún sin precachear.
    e.respondWith(fetch(req).then(async r => r.ok ? r : (await cached('./index.html')) || r)
      .catch(() => cached('./index.html')));
    return;
  }
  if (STATIC.has(url.href)) e.respondWith(cached(url.href).then(hit => hit || fetch(req)));
});
`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: { target: 'es2020', sourcemap: false, assetsInlineLimit: 0 },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
} as never);
