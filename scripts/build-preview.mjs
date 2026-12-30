// Construye una vista previa en un solo HTML (JS y CSS en línea) para verla como artefacto
// privado de Claude. Usa memoria (no guarda nada) y arranca con datos ficticios.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

execSync('npx vite build --outDir dist-preview --emptyOutDir', { stdio: 'inherit', env: { ...process.env, VITE_PREVIEW: '1', VITE_NO_SW: '1' } });
const dir = 'dist-preview';
let html = readFileSync(join(dir, 'index.html'), 'utf8');
const assets = readdirSync(join(dir, 'assets'));
const js = assets.find((f) => f.endsWith('.js'));
const css = assets.find((f) => f.endsWith('.css'));
const jsSrc = readFileSync(join(dir, 'assets', js), 'utf8').replace(/<\/script/gi, '<\\/script');
const cssSrc = readFileSync(join(dir, 'assets', css), 'utf8');
html = html
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\s*/, '')
  .replace(/<link rel="manifest"[^>]*>\s*/, '')
  .replace(/<link rel="icon"[^>]*>\s*/, '')
  .replace(/<link rel="apple-touch-icon"[^>]*>\s*/, '')
  .replace(/<script type="module" crossorigin src="[^"]+"><\/script>\s*/, '')
  .replace(/<link rel="stylesheet" crossorigin href="[^"]+">\s*/, '')
  .replace('<title>Caudal</title>', '<title>Caudal — vista previa</title>\n    <meta name="claude:search" content="Vista previa de Caudal, una app de finanzas personales para iPhone con datos ficticios. Muestra patrimonio neto, movimientos, cuentas, tarjetas con meses sin intereses, inversiones, presupuestos, metas y calculadoras de planeación. Es un tablero financiero personal de estilo banca privada." />')
  .replace('</head>', `<style>${cssSrc}</style>\n  </head>`)
  .replace('</body>', `<script type="module">${jsSrc}</script>\n  </body>`);
if (!html.startsWith('<!doctype html>') && !html.startsWith('<!DOCTYPE html>')) throw new Error('html inesperado');
writeFileSync(join(dir, 'caudal-preview.html'), html.replace(/^<!doctype html>/, '<!DOCTYPE html>'));
console.log(`vista previa: ${dir}/caudal-preview.html (${(html.length / 1024).toFixed(0)} KB)`);
