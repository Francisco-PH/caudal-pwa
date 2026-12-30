// Aceptación local sobre dist/. Cada combinación usa un perfil nuevo y la semilla ficticia.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { chromium, webkit } from 'playwright';
import { preview } from 'vite';

const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const pages = process.argv.includes('--pages');
const base = pages ? '/caudal-pwa/' : '/';
const output = pages ? 'artifacts/qa/pages' : 'artifacts/qa';
const problems = new Set();
const routes = ['movimientos', 'cuentas', 'inversiones', 'mas', 'mas/presupuestos', 'mas/metas',
  'mas/analisis', 'mas/planeacion', 'mas/recurrentes', 'mas/categorias', 'mas/ajustes'];
const sizes = [{ width: 375, height: 667 }, { width: 430, height: 932 }];
await mkdir(output, { recursive: true });
const server = await preview({ base, preview: { host: '127.0.0.1', port: 4317, strictPort: true, open: false } });
const appUrl = 'http://127.0.0.1:4317' + base;

async function exercise(browser, engine, viewport, colorScheme) {
  const label = [engine, viewport.width, colorScheme].join('-');
  const context = await browser.newContext({ viewport, colorScheme, reducedMotion: 'reduce', locale: 'es-MX',
    hasTouch: true, isMobile: true, timezoneId: 'America/Mexico_City' });
  try {
    const page = await context.newPage();
    const problem = msg => problems.add(label + ' · ' + msg);
    page.setDefaultTimeout(9000);
    page.on('pageerror', error => problem(error.message));
    page.on('request', req => {
      const url = new URL(req.url());
      if (url.protocol.startsWith('http') && !url.href.startsWith(appUrl)) problem('solicitud fuera de la instalación: ' + url.pathname);
    });
    await page.clock.setFixedTime(new Date('2026-12-29T18:00:00Z'));
    await page.addInitScript({ path: axePath });
    const button = name => page.getByRole('button', { name, exact: true });
    const audit = async (screen, capture = false) => {
      if (capture) await page.screenshot({ path: output + '/' + label + '-' + screen + '.png', animations: 'disabled' });
      const overflow = await page.evaluate(() => {
        const elements = document.querySelectorAll('html, body, .page, .card, .sheet, .sheet .body, .seg, .cat-grid, .stat, .amount, .row');
        return [...elements].filter(el => el.scrollWidth > el.clientWidth + 2)
          .map(el => (el.className || el.tagName) + ' +' + (el.scrollWidth - el.clientWidth));
      });
      if (overflow.length) problem(screen + ' · desborde: ' + [...new Set(overflow)].join(', '));
      if (await page.locator('[role=alert]').count()) problem(screen + ' · alerta inesperada');
      // Ejecutar axe en Chromium en ambos temas. WebKit verifica interacción, persistencia y geometría.
      if (engine !== 'chromium' || viewport.width !== 375) return;
      const issues = await page.evaluate(async () => {
        const results = await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
          resultTypes: ['violations'],
        });
        return results.violations.map(v => [v.id, v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' ' + n.failureSummary).join(' / ')]);
      });
      for (const [id, details] of issues) problem([screen, id, details].join(' · '));
    };

    await page.goto(appUrl);
    await button('Agregar mi primera cuenta').waitFor();
    await audit('bienvenida', true);
    await button('Cómo instalar').click();
    await page.getByRole('dialog', { name: 'Instalar en iPhone' }).getByText('Agregar a Inicio').waitFor();
    await audit('instalacion', true);
    await button('Cerrar').click();
    await page.locator('.sheet').waitFor({ state: 'hidden' });
    const manifestUrl = await page.locator('link[rel="manifest"]').evaluate(el => el.href);
    assert.equal(manifestUrl, appUrl + 'manifest.webmanifest');
    const manifest = await (await context.request.get(manifestUrl)).json();
    assert.equal(new URL(manifest.scope, manifestUrl).href, appUrl);
    const startUrl = new URL(manifest.start_url, manifestUrl).href;
    assert.equal(startUrl, appUrl);
    assert.equal(manifest.display, 'standalone');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const worker = await page.evaluate(async () => ({
      scope: (await navigator.serviceWorker.ready).scope,
      src: navigator.serviceWorker.controller.scriptURL,
    }));
    assert.deepEqual(worker, { scope: appUrl, src: appUrl + 'sw.js' });
    if (pages) await page.evaluate(() => localStorage.setItem('caudal.lastAccount', 'original'));
    await button('Explorar con datos de ejemplo').click();
    await page.locator('.wealth').waitFor();
    await page.locator('.toast').waitFor({ state: 'hidden' });
    await audit('inicio', true);
    await button('Registrar movimiento').click();
    await page.locator('.keypad').waitFor();
    await audit('captura', true);
    const activeVisible = await page.locator('.chips[aria-label="Cuenta"] [aria-pressed=true]').evaluate(el => {
      const r = el.getBoundingClientRect(), wrap = el.parentElement.getBoundingClientRect();
      return r.left >= wrap.left - 1 && r.right <= wrap.right + 1;
    });
    assert.ok(activeVisible, 'La cuenta elegida está fuera de la pantalla');
    for (const key of ['8', '0']) await page.locator('.keypad').getByRole('button', { name: key, exact: true }).click();
    await button('Dividir gasto').click();
    await page.getByLabel('Categoría 1', { exact: true }).selectOption({ label: 'Supermercado' });
    await page.getByLabel('Categoría 2', { exact: true }).selectOption({ label: 'Transporte' });
    await page.getByLabel('Importe 1', { exact: true }).fill('42.55');
    await page.getByRole('button', { name: /Asignar restante/ }).click();
    await button('3 MSI').click();
    await page.locator('.sheet .body').evaluate(el => { el.scrollTop = 0; });
    await audit('reparto', true);
    await page.locator('.sheet header').getByText('Guardar').click();
    await page.locator('.sheet').waitFor({ state: 'hidden' });
    await page.getByRole('navigation').getByText('Movimientos').click();
    await page.locator('.row').filter({ hasText: 'Gasto dividido' }).first().click();
    assert.match(await page.locator('.table').innerText(), /37\.45/);
    await page.keyboard.press('Escape');
    await page.locator('.sheet').waitFor({ state: 'hidden' });
    await page.locator('.toast').waitFor({ state: 'hidden' });
    for (const path of routes) {
      await page.goto(appUrl + '#/' + path);
      await page.waitForFunction(path => {
        const h = document.querySelector('main h1');
        return h && h.textContent.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().startsWith(path.split('/').at(-1));
      }, path);
      if (path === 'mas/ajustes') {
        await page.getByText('Listo', { exact: true }).waitFor();
        await page.getByText('Uso sin conexión').evaluate(el => el.scrollIntoView({ block: 'center' }));
      }
      await audit(path.replace('/', '-'), ['cuentas', 'movimientos', 'mas/presupuestos', 'mas/ajustes'].includes(path));
    }
    if (viewport.width === 375 && colorScheme === 'light') {
      // Una importación sin confirmar no debe cambiar de cuenta al mover el selector.
      await page.getByText('Importar estado de cuenta (CSV)').click();
      const file = page.waitForEvent('filechooser');
      await button('Elegir archivo').click();
      await (await file).setFiles({
        name: 'prueba.csv', mimeType: 'text/csv',
        buffer: Buffer.from('fecha,descripcion,importe\n2026-12-29,Control CSV,-4.25'),
      });
      await page.getByText('Listos para importar').waitFor();
      await page.locator('.sheet select').selectOption({ label: 'Cuenta nómina' });
      await button('Elegir archivo').waitFor();
      assert.equal(await button('Importar').count(), 0);
      await button('Cancelar').click();
      await page.locator('.sheet').waitFor({ state: 'hidden' });
    }
    await page.goto(appUrl + '#/movimientos');
    await page.locator('.row').filter({ hasText: 'Gasto dividido' }).first().waitFor();
    if (pages) {
      const keys = await page.evaluate(() => [localStorage.getItem('caudal.lastAccount'), !!localStorage.getItem('caudal-pwa.lastAccount')]);
      assert.deepEqual(keys, ['original', true]);
    }
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.row').filter({ hasText: 'Gasto dividido' }).first().waitFor();
    // La PWA debe arrancar en frío desde el manifiesto, sin depender de una pestaña abierta.
    await page.close();
    const launch = await context.newPage();
    launch.setDefaultTimeout(9000);
    launch.on('pageerror', error => problem(error.message));
    await launch.goto(startUrl, { waitUntil: 'domcontentloaded' });
    await launch.locator('.wealth').waitFor();
    await launch.getByRole('navigation').getByText('Movimientos').click();
    await launch.locator('.row').filter({ hasText: 'Gasto dividido' }).first().waitFor();
    await launch.getByRole('button', { name: 'Inicio', exact: true }).click();
    await launch.getByRole('button', { name: 'Ocultar importes', exact: true }).click();
    await launch.locator('.wealth .amount .blurred').waitFor();
    assert.equal(await launch.locator('.wealth .delta .blurred').count(), 1);
    assert.doesNotMatch(await launch.locator('main').innerText(), /\$[0-9]/);
    console.log('Recorrido completado · ' + label);
  } finally {
    await context.close();
  }
}

try {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch();
    try {
      for (const color of ['light', 'dark']) {
        await Promise.all(sizes.map(async size => {
          try { await exercise(browser, engine.name(), size, color); }
          catch (e) {
            const failure = [engine.name(), size.width, color, e.stack].join(' · ');
            problems.add(failure);
            console.error(failure.split('\n')[0]);
          }
        }));
      }
    } finally { await browser.close(); }
  }
} finally {
  await server.close();
}
for (const msg of problems) console.error(msg);
if (problems.size) process.exitCode = 1;
else console.log('BROWSER OK · 8 recorridos · capturas en ' + output);
