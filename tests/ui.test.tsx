// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppStore, store } from '../src/state/store';
import { idbStorage, openIdb } from '../src/storage/db';
import { App } from '../src/ui/App';
import { netWorthAt, flows } from '../src/domain/reports';
import { today, monthStart } from '../src/domain/dates';

/** Pruebas de extremo a extremo de los flujos principales sobre un DOM real (happy-dom) + IndexedDB. */

let root: HTMLElement;
let factory: IDBFactory;
let dbName: string;

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function flush(n = 6) { for (let i = 0; i < n; i++) await tick(); }

function byText(text: string | RegExp, selector = 'button'): HTMLElement {
  const els = [...root.querySelectorAll<HTMLElement>(selector)].filter((e) => (typeof text === 'string' ? e.textContent?.trim() === text : text.test(e.textContent ?? '')));
  if (!els.length) throw new Error(`No encontré ${selector} con texto ${text}`);
  return els[els.length - 1]!;
}
async function click(el: HTMLElement) { await act(async () => { el.click(); await store.whenIdle(); }); await tick(); }
async function loadDemo() {
  await click(byText('Explorar con datos de ejemplo'));
  // La latencia de IndexedDB depende del equipo. Esperar el resultado evita contaminar el siguiente caso.
  await act(async () => { await store.whenIdle(); });
  expect(root.querySelector('.hero .amount')).toBeTruthy();
}
async function type(el: HTMLInputElement, value: string) {
  await act(async () => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function select(el: HTMLSelectElement, value: string) {
  await act(async () => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); });
}
function fieldInput(label: string): HTMLInputElement {
  const l = [...root.querySelectorAll('label.field')].find((x) => x.querySelector('span')?.textContent?.startsWith(label));
  if (!l) throw new Error(`Campo ${label} no encontrado`);
  return l.querySelector('input, select') as HTMLInputElement;
}
async function keypad(digits: string) { for (const d of digits) await click(root.querySelector<HTMLElement>(`.keypad button[aria-label="${d === '.' ? 'Punto decimal' : d}"]`)!); }

beforeEach(async () => {
  factory = new IDBFactory();
  dbName = 'ui' + Math.random();
  (globalThis as unknown as { confirm: () => boolean }).confirm = () => true;
  localStorage.clear();
  location.hash = '#/inicio';
  root = document.createElement('div');
  document.body.appendChild(root);
  const db = await openIdb(factory, dbName);
  // reinicia el store compartido con una base nueva
  Object.assign(store, new AppStore());
  await store.init(idbStorage(db));
  await act(async () => render(<App />, root));
  await flush();
});
afterEach(async () => { await store.whenIdle(); render(null, root); root.remove(); });

describe('flujo completo en la interfaz', () => {
  it('bienvenida → crear cuenta con saldo → registrar gasto rápido → persiste tras reabrir', async () => {
    expect(root.textContent).toContain('Tu dinero, en perspectiva.');
    await click(byText('Agregar mi primera cuenta'));
    await type(fieldInput('Nombre'), 'Banco Ficticio');
    await type(fieldInput('Saldo actual'), '10,000');
    await click(byText('Guardar', '.sheet header button'));
    expect(location.hash).toMatch(/#\/cuentas\/a_/);
    await act(async () => { location.hash = '#/inicio'; window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await flush();
    expect(root.textContent).toContain('Patrimonio neto');
    expect(root.textContent).toContain('$10,000.00');

    // captura rápida: + → monto → categoría → guardar
    await click(root.querySelector<HTMLElement>('.fab')!);
    await keypad('245.5');
    await click(byText(/Supermercado/, '.cat'));
    await click(byText('Guardar', '.sheet header button'));
    expect(root.querySelector('.toast')?.textContent).toContain('Gasto de $245.50 guardado');
    expect(netWorthAt(store.ds, today()).netWorth).toBe(10_000_00 - 245_50);
    expect(flows(store.ds, monthStart(today()), today()).expense).toBe(245_50);

    // reabrir la base: equivale a cerrar y abrir la app
    const db2 = await openIdb(factory, dbName);
    const loaded = await idbStorage(db2).loadAll();
    expect(netWorthAt(loaded, today()).netWorth).toBe(9_754_50);
    expect(loaded.transactions.filter((t) => t.kind === 'expense')).toHaveLength(1);
  });

  it('Inicio permite inspeccionar el patrimonio y regresar al valor de hoy sin editar el libro', async () => {
    await loadDemo();
    const summary = () => root.querySelector('.wealth .amount')?.textContent;
    const original = summary();
    const count = store.ds.transactions.length;
    await click(byText('3M'));
    const slider = root.querySelector<HTMLInputElement>('.graph input')!;
    expect(slider.max).toBe('2');
    await type(slider, '0');
    expect(root.querySelector('.return-today')).toBeTruthy();
    await click(byText(/Volver a hoy/));
    expect(summary()).toBe(original);
    expect(store.ds.transactions).toHaveLength(count);
  });

  it('el acceso de gastos abre el mes correcto y se pueden limpiar filtros y buscar sin acentos', async () => {
    await loadDemo();
    await click(byText(/Gastos/, 'button.flow-tile'));
    await flush();
    expect(root.querySelector('.filters [aria-pressed=true]')?.textContent).toContain('Gastos');
    expect(root.querySelector<HTMLSelectElement>('.month-picker select')?.value).toBe(today().slice(0, 7));
    await click(byText('Limpiar'));
    expect(root.querySelector<HTMLSelectElement>('.month-picker select')?.value).toBe('all');
    await type(root.querySelector<HTMLInputElement>('.search input')!, 'nomina');
    expect(root.querySelectorAll('.movement').length).toBeGreaterThan(0);
  });

  it('pendientes y últimos movimientos abren sus hojas desde Inicio', async () => {
    await loadDemo();
    await click(root.querySelector<HTMLElement>('.bell')!);
    expect(root.querySelector('.sheet h3')?.textContent).toBe('Pendientes');
    await click(byText('Cerrar'));
    await click(root.querySelector<HTMLElement>('.recent .movement')!);
    expect(root.querySelector('.sheet .table')).toBeTruthy();
  });

  it('deshacer un gasto recién registrado', async () => {
    await loadDemo();
    const before = store.ds.transactions.length;
    await click(root.querySelector<HTMLElement>('.fab')!);
    await keypad('99');
    await click(root.querySelector<HTMLElement>('.cat')!);
    await click(byText('Guardar', '.sheet header button'));
    expect(store.ds.transactions.length).toBe(before + 1);
    await click(byText('Deshacer'));
    expect(store.ds.transactions.length).toBe(before);
  });

  it('transferencia a tarjeta se registra como pago y no como gasto', async () => {
    await loadDemo();
    const expenseBefore = flows(store.ds, monthStart(today()), today()).expense;
    await click(root.querySelector<HTMLElement>('.fab')!);
    await click(byText('Transferencia', '.seg button'));
    await click(byText('Cuenta nómina', '.chips[aria-label="Cuenta"] .chip'));
    await click(byText('Tarjeta Oro', '.chips[aria-label="Cuenta destino"] .chip'));
    expect(root.textContent).toContain('Pago de pasivo');
    await keypad('1000');
    await click(byText('Guardar', '.sheet header button'));
    const last = store.ds.transactions.at(-1)!;
    expect(last.kind).toBe('card_payment');
    expect(flows(store.ds, monthStart(today()), today()).expense).toBe(expenseBefore);
  });

  it('compra a meses sin intereses crea su plan', async () => {
    await loadDemo();
    await click(root.querySelector<HTMLElement>('.fab')!);
    await click(byText('Tarjeta Oro', '.chips[aria-label="Cuenta"] .chip'));
    await keypad('6000');
    await click(root.querySelector<HTMLElement>('.cat')!);
    await click(byText('6 MSI'));
    expect(root.textContent).toContain('$1,000.00 por corte');
    const plansBefore = store.ds.installmentPlans.length;
    await click(byText('Guardar', '.sheet header button'));
    expect(store.ds.installmentPlans.length).toBe(plansBefore + 1);
    expect(store.ds.installmentPlans.at(-1)!.months).toBe(6);
  });

  it('navega por todas las pantallas sin errores', async () => {
    await loadDemo();
    const routes = ['inicio', 'movimientos', 'cuentas', 'inversiones', 'mas', 'mas/presupuestos', 'mas/metas', 'mas/analisis', 'mas/planeacion', 'mas/recurrentes', 'mas/categorias', 'mas/ajustes'];
    const card = store.ds.accounts.find((a) => a.kind === 'credit_card')!;
    const loan = store.ds.accounts.find((a) => a.kind === 'loan')!;
    routes.push(`cuentas/${card.id}`, `cuentas/${loan.id}`);
    for (const r of routes) {
      await act(async () => { location.hash = `#/${r}`; window.dispatchEvent(new HashChangeEvent('hashchange')); });
      await flush();
      expect(root.querySelector('h1')?.textContent, r).toBeTruthy();
    }
    await act(async () => { location.hash = `#/cuentas/${card.id}`; window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await flush();
    expect(root.textContent).toContain('Pago para no generar intereses');
    expect(root.textContent).toContain('Meses sin intereses');
  });

  it('ocultar importes enmascara cifras', async () => {
    await loadDemo();
    await click(root.querySelector<HTMLElement>('button[aria-label="Ocultar importes"]')!);
    expect(root.querySelector('.hero .amount')?.textContent).toContain('•••');
    expect(store.ds.settings.hideAmounts).toBe(true);
  });

  it('un gasto dividido a MSI se edita y persiste con un único cargo', async () => {
    await loadDemo();
    const before = flows(store.ds, monthStart(today()), today()).expense;
    const food = store.ds.accounts.find(a => a.name === 'Supermercado')!;
    const gas = store.ds.accounts.find(a => a.name === 'Gasolina')!;
    await click(root.querySelector<HTMLElement>('.fab')!);
    await click(byText('Tarjeta Oro', '.chip'));
    await keypad('100.01');
    await click(byText('Dividir gasto'));
    const pick = (i: number, id: string) => select(root.querySelector<HTMLSelectElement>(`select[aria-label="Categoría ${i}"]`)!, id);
    const amount = (i: number) => root.querySelector<HTMLInputElement>(`input[aria-label="Importe ${i}"]`)!;
    const save = () => byText('Guardar', '.sheet header button') as HTMLButtonElement;
    await pick(1, food.id);
    await pick(2, gas.id);
    await type(amount(1), '60');
    await type(amount(2), '40.02');
    expect(save().disabled).toBe(true);
    expect(root.textContent).toContain('Exceso de $0.01');
    await type(amount(2), '');
    await click(byText(/Asignar restante/));
    await click(byText('3 MSI'));
    await click(byText('Detalles'));
    await select(fieldInput('Método de pago') as unknown as HTMLSelectElement, 'Tarjeta de crédito');
    await type(fieldInput('Descripción'), 'Gasto de prueba');
    await click(save());
    const tx = store.ds.transactions.at(-1)!;
    expect(tx.kind).toBe('split');
    expect(tx.postings.map(p => p.amount)).toEqual([6000, 4001, -10001]);
    expect(flows(store.ds, monthStart(today()), today()).expense).toBe(before + 10001);
    await act(async () => { location.hash = '#/movimientos'; window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await click(byText(/Gasto de prueba/, 'button.row'));
    await click(byText('Editar'));
    await type(amount(1), '61');
    expect(save().disabled).toBe(true);
    await type(amount(2), '39.01');
    await click(save());
    const loaded = await idbStorage(await openIdb(factory, dbName)).loadAll();
    const updated = loaded.transactions.filter(t => t.id === tx.id);
    expect(updated).toHaveLength(1);
    expect(updated[0]!.postings.map(p => p.amount)).toEqual([6100, 3901, -10001]);
    expect(updated[0]!.paymentMethod).toBe('Tarjeta de crédito');
    expect(loaded.installmentPlans.filter(p => p.txId === tx.id)).toMatchObject([{ months: 3, total: 10001 }]);
  });

  it('el modo privado cubre asientos, presupuestos, análisis, metas y recurrentes', async () => {
    await loadDemo();
    await click(root.querySelector<HTMLElement>('button[aria-label="Ocultar importes"]')!);
    for (const path of ['mas/presupuestos', 'mas/analisis', 'mas/metas', 'mas/recurrentes', 'movimientos']) {
      await act(async () => { location.hash = '#/' + path; window.dispatchEvent(new HashChangeEvent('hashchange')); });
      expect(root.querySelector('h1')?.textContent).toBeTruthy();
      expect(root.textContent, path).not.toMatch(/\$[0-9]/);
    }
    await click(root.querySelector<HTMLElement>('button.row')!);
    expect(root.querySelector('table')?.textContent).toContain('•••');
    expect(root.querySelector('table')?.textContent).not.toMatch(/\$[0-9]/);
  });

  it('el importe inicial mal escrito no crea una cuenta con saldo cero', async () => {
    await click(byText('Agregar mi primera cuenta'));
    await type(fieldInput('Nombre'), 'Ficticia');
    await type(fieldInput('Saldo actual'), '1,2,3');
    await click(byText('Guardar', '.sheet header button'));
    expect(root.querySelector('[role="alert"]')).toBeTruthy();
    expect(store.ds.accounts.some(a => a.name === 'Ficticia')).toBe(false);
  });

  it('un doble toque en Guardar produce un único gasto sin exponer su monto en el aviso', async () => {
    await loadDemo();
    await click(root.querySelector<HTMLElement>('button[aria-label="Ocultar importes"]')!);
    const count = store.ds.transactions.length;
    await click(root.querySelector<HTMLElement>('.fab')!);
    await keypad('19');
    await click(root.querySelector<HTMLElement>('.cat')!);
    const button = byText('Guardar', '.sheet header button');
    await act(async () => { button.click(); button.click(); await store.whenIdle(); });
    expect(store.ds.transactions).toHaveLength(count + 1);
    expect(root.querySelector('.toast')?.textContent).toContain('Movimiento guardado');
    expect(root.querySelector('.toast')?.textContent).not.toContain('$19');
  });

  it('presupuesto: crear desde la pantalla', async () => {
    await loadDemo();
    await act(async () => { location.hash = '#/mas/presupuestos'; window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await flush();
    const before = store.ds.budgets.length;
    await click(byText('Agregar'));
    await type(fieldInput('Monto mensual'), '1500');
    await click(byText('Guardar', '.sheet header button'));
    expect(store.ds.budgets.length).toBe(before + 1);
  });

  it('bloqueo con código', async () => {
    await loadDemo();
    await act(async () => { location.hash = '#/mas/ajustes'; window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await flush();
    const sw = root.querySelector<HTMLInputElement>('input[aria-label="Bloqueo con código"]')!;
    await act(async () => { sw.checked = true; sw.dispatchEvent(new Event('change', { bubbles: true })); });
    await flush();
    await type(fieldInput('Nuevo código'), '135790');
    await type(fieldInput('Confirma'), '135790');
    await click(byText('Guardar', '.sheet header button'));
    // PBKDF2 tarda; espera hasta 5 s sin depender del tiempo exacto
    for (let i = 0; i < 100 && !store.ds.settings.lockEnabled; i++) await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(store.ds.settings.lockEnabled).toBe(true);
    expect(store.ds.settings.lockHash).toBeTruthy();
    expect(JSON.stringify(store.ds.settings)).not.toContain('135790');
  });

  it('alta de tarjeta con saldo al corte y MSI en curso desde la interfaz', async () => {
    await click(byText('Agregar mi primera cuenta'));
    await select(fieldInput('Tipo') as unknown as HTMLSelectElement, 'credit_card');
    await type(fieldInput('Nombre'), 'Tarjeta Prueba');
    // El escenario exige un corte ya pasado, incluso si la prueba corre el día 1.
    const cutDay = today().endsWith('-01') ? 15 : 1;
    await type(fieldInput('Día de corte'), String(cutDay));
    await type(fieldInput('Día límite'), '21');
    await type(fieldInput('Límite de crédito'), '50000');
    await type(fieldInput('Saldo al último corte'), '12,000');
    await type(fieldInput('Cargos desde el corte'), '800');
    await type(fieldInput('MSI por facturar'), '6000');
    await type(fieldInput('Meses restantes'), '6');
    await click(byText('Guardar', '.sheet header button'));
    const card = store.ds.accounts.find((a) => a.name === 'Tarjeta Prueba')!;
    expect(card.creditCard).toMatchObject({ cutDay, dueDay: 21, creditLimit: 50_000_00 });
    expect(store.ds.installmentPlans).toHaveLength(1);
    expect(root.textContent).toContain('Pago para no generar intereses');
    const { cardStatus } = await import('../src/domain/credit');
    const st = cardStatus(card, store.ds.transactions, store.ds.installmentPlans, today())!;
    expect(st.balance).toBe(12_800_00);
    expect(st.noInterestRemaining).toBe(6_000_00);
  });
});
