// Puerta de calidad única: tipos, pruebas, build y verificaciones del paquete final.
// Uso: npm run check   (debe terminar en "CHECK OK" antes de cada commit relevante)
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const run = (cmd) => { console.log(`\n$ ${cmd}`); execSync(cmd, { stdio: 'inherit' }); };
run('npx tsc --noEmit');
run('npx vitest run');
run('npx vite build');

const fail = (m) => { console.error(`\n✗ ${m}`); process.exit(1); };
const dist = 'dist';
for (const f of ['index.html', 'sw.js', 'manifest.webmanifest', 'icons/apple-touch-icon.png']) if (!existsSync(join(dist, f))) fail(`falta ${f} en dist`);
const runtime = Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).dependencies ?? {});
if (runtime.length !== 1 || runtime[0] !== 'preact') fail('revisar dependencias de ejecución');
const worker = readFileSync(join(dist, 'sw.js'), 'utf8');
const cacheList = JSON.parse(worker.match(/const ASSETS = (\[.*?\]);/)?.[1] ?? '[]');
if (!cacheList.includes('./index.html') || !cacheList.includes('./')) fail('precarga incompleta');
for (const path of cacheList) {
  if (!path.startsWith('./') || path.includes('..') || !existsSync(join(dist, path))) fail('recurso sin conexión inválido: ' + path);
}
// Ninguna ruta de instalación puede escapar de la carpeta de GitHub Pages.
const manifest = JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8'));
if (manifest.start_url !== './' || manifest.scope !== './' || manifest.display !== 'standalone') {
  fail('inicio, alcance o modo de apertura de la PWA incorrectos');
}
const checkIcon = (path, size) => {
  if (!cacheList.includes(path)) fail('falta precargar ' + path);
  const bytes = readFileSync(join(dist, path));
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      bytes.readUInt32BE(16) !== size || bytes.readUInt32BE(20) !== size) fail('PNG incorrecto: ' + path);
};
checkIcon('./icons/apple-touch-icon.png', 180);
for (const [size, purpose] of [[192, 'any'], [512, 'any'], [512, 'maskable']]) {
  const icon = manifest.icons.find(i => i.sizes === size + 'x' + size && (i.purpose ?? 'any') === purpose);
  if (!icon || icon.type !== 'image/png') fail('falta ícono ' + size + ' ' + purpose);
  checkIcon('./' + icon.src, size);
}
if (!cacheList.includes('./manifest.webmanifest')) fail('falta precargar el manifiesto');
const files = [];
const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); });
walk(dist);
for (const file of files) {
  const path = '.' + file.slice(dist.length).replaceAll('\\', '/');
  if (path.startsWith('./assets/') && !cacheList.includes(path)) fail('recurso ausente de la caché: ' + path);
}
const jsTotal = files.filter((f) => f.endsWith('.js')).reduce((s, f) => s + statSync(f).size, 0);
if (jsTotal > 400_000) fail(`JS demasiado grande: ${jsTotal} bytes`);
for (const f of files.filter((f) => /\.(js|html|css)$/.test(f))) {
  const src = readFileSync(f, 'utf8');
  // la app no debe hablar con terceros: ninguna URL absoluta salvo espacios de nombres XML/SVG y React/Preact docs
  const urls = [...src.matchAll(/https?:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]).filter((u) => !/w3\.org|preactjs\.com|reactjs\.org|react\.dev/.test(u));
  if (urls.length) fail(`${f} contiene URLs externas: ${[...new Set(urls)].join(', ')}`);
  if (/fetch\(['"`]https?:/.test(src)) fail(`${f} hace fetch a red externa`);
}
const html = readFileSync(join(dist, 'index.html'), 'utf8');
if (!html.includes('Content-Security-Policy')) fail('index.html sin CSP');
for (const path of ['./icons/apple-touch-icon.png', './manifest.webmanifest']) {
  if (!html.includes('href="' + path + '"')) fail('falta enlace relativo ' + path);
}
run('node scripts/build-preview.mjs');
run('node scripts/smoke-preview.mjs dist-preview/caudal-preview.html');
console.log(`\nCHECK OK · ${files.length} archivos · JS ${(jsTotal / 1024).toFixed(0)} KB`);
