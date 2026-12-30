import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { budgetConflict } from '../src/domain/budgets';
import { cardStatus, lastCutDate } from '../src/domain/credit';
import { addDays } from '../src/domain/dates';
import { parseBackup } from '../src/domain/integrity';
import { parseCsv, toBackup, transactionsToCsv } from '../src/domain/io';
import {
  balancesAt,
  buildAdjustment,
  buildExpense,
  buildInvestmentBuy,
  buildInvestmentSell,
  buildOpening,
  buildTransfer,
  ensureSystemAccounts,
  makeAccount,
  positionOf,
} from '../src/domain/ledger';
import { PRICE_SCALE } from '../src/domain/money';
import { amortizationSchedule } from '../src/domain/planning';
import { averageMonthlyExpense, flows, netWorthAt } from '../src/domain/reports';
import { demoDataSet } from '../src/domain/seed';
import { defaultSettings, type DataSet, type Holding } from '../src/domain/types';
import { idbStorage, openIdb } from '../src/storage/db';

/** Pruebas que fijan los hallazgos de la auditoría independiente (ciclo 2). */

function base(): DataSet {
  return { accounts: [], transactions: [], holdings: [], prices: [], fxRates: [], installmentPlans: [], budgets: [], goals: [], recurring: [], settings: defaultSettings() };
}

describe('auditoría · inversiones', () => {
  it('#1 conciliar el efectivo de una cuenta de inversión no toca la valuación de instrumentos', () => {
    const broker = makeAccount({ name: 'Broker', kind: 'investment' });
    const ds = base();
    ds.accounts = ensureSystemAccounts([broker]);
    const h: Holding = { id: 'h', accountId: broker.id, symbol: 'X', name: 'X', assetClass: 'etf', currency: 'MXN', createdAt: '' };
    ds.holdings = [h];
    ds.transactions.push(
      buildOpening({ date: '2026-01-01', account: broker, amount: 6_000_00 }),
      buildInvestmentBuy({ date: '2026-01-02', description: 'C', account: broker, holding: h, quantity: 50_000_000, cost: 5_000_00 }),
    );
    ds.prices.push({ id: 'q', holdingId: 'h', date: '2026-01-03', priceE8: (20n * PRICE_SCALE).toString(), source: 'manual' }); // mercado 1,000
    const cash = balancesAt(ds.transactions).get(broker.id)!.cashSigned; // 1,000 de efectivo
    expect(cash).toBe(1_000_00);
    const adj = buildAdjustment({ date: '2026-01-04', account: broker, currentDisplay: cash, actual: 900_00 })!;
    ds.transactions.push(adj);
    const v = netWorthAt(ds, '2026-01-04').accounts.find((x) => x.account.id === broker.id)!;
    expect(v.value).toBe(900_00 + 1_000_00); // efectivo conciliado + instrumentos a mercado
  });

  it('#7 la aportación neta descuenta las ventas que regresan al banco', () => {
    const bank = makeAccount({ name: 'Banco', kind: 'checking' });
    const broker = makeAccount({ name: 'Broker', kind: 'investment' });
    const ds = base();
    ds.accounts = ensureSystemAccounts([bank, broker]);
    const h: Holding = { id: 'h', accountId: broker.id, symbol: 'X', name: 'X', assetClass: 'etf', currency: 'MXN', createdAt: '' };
    ds.holdings = [h];
    ds.transactions.push(
      buildOpening({ date: '2025-12-01', account: bank, amount: 20_000_00 }),
      buildInvestmentBuy({ date: '2026-01-02', description: 'C', account: broker, holding: h, quantity: 10_000_000, cost: 10_000_00, funding: bank }),
    );
    const pos = positionOf(ds.transactions, 'h');
    ds.transactions.push(buildInvestmentSell({ date: '2026-01-10', description: 'V', account: broker, holding: h, quantity: 10_000_000, proceeds: 6_000_00, to: bank, position: pos }));
    ds.transactions.push(buildTransfer({ date: '2026-01-12', description: 'Aport', amount: 1_000_00, from: bank, to: broker }));
    expect(flows(ds, '2026-01-01', '2026-01-31').netInvested).toBe(10_000_00 - 6_000_00 + 1_000_00);
  });
});

describe('auditoría · tarjetas', () => {
  it('#2 alta de tarjeta con saldo al corte y MSI en curso da el PNGI correcto desde el primer día', () => {
    const card = makeAccount({ name: 'T', kind: 'credit_card', creditCard: { cutDay: 20, dueDay: 9 } });
    const ds = base();
    ds.accounts = ensureSystemAccounts([card]);
    const asOf = '2026-12-29';
    const cut = lastCutDate(asOf, 20);
    expect(cut).toBe('2026-12-20');
    const st = buildOpening({ date: cut, account: card, amount: 10_000_00 });
    const since = buildOpening({ date: asOf, account: card, amount: 500_00 });
    ds.transactions.push(st, since);
    ds.installmentPlans.push({ id: 'p', cardAccountId: card.id, txId: st.id, description: 'MSI', total: 4_000_00, months: 8, purchaseDate: addDays(cut, 1), createdAt: '' });
    const s = cardStatus(card, ds.transactions, ds.installmentPlans, asOf)!;
    expect(s.dueDate).toBe('2027-01-09');
    expect(s.statementBalance).toBe(10_000_00);
    expect(s.noInterestRemaining).toBe(6_000_00);
    expect(s.nextMsiCharges).toBe(500_00);
    expect(s.balance).toBe(10_500_00);
  });
});

describe('auditoría · reportes y planeación', () => {
  it('#9 el gasto promedio solo divide entre meses con historia', () => {
    const bank = makeAccount({ name: 'B', kind: 'checking' });
    const food = makeAccount({ name: 'F', kind: 'expense', essential: true });
    const ds = base();
    ds.accounts = ensureSystemAccounts([bank, food]);
    ds.transactions.push(buildExpense({ date: '2026-11-10', description: 'x', amount: 30_000_00, category: food, from: bank }));
    expect(averageMonthlyExpense(ds, '2026-12-15', 3)).toEqual({ total: 30_000_00, essential: 30_000_00 });
    expect(averageMonthlyExpense(base(), '2026-12-15', 3)).toEqual({ total: 0, essential: 0 });
  });

  it('#10 con IVA el pago es nivelado (capital + interés + IVA constante)', () => {
    const rows = amortizationSchedule(180_000_00, 13.5, 48, { ivaOnInterest: true });
    expect(rows).toHaveLength(48);
    const pays = new Set(rows.slice(0, -1).map((r) => r.payment));
    expect(pays.size).toBe(1);
    expect(Math.abs(rows.at(-1)!.payment - rows[0]!.payment)).toBeLessThan(100);
    expect(rows.at(-1)!.balance).toBe(0);
    for (const r of rows) expect(r.iva).toBe(Math.round(r.interest * 0.16));
  });

  it('#8 un movimiento en USD anterior al primer tipo de cambio usa el siguiente disponible', () => {
    const usd = makeAccount({ name: 'USD', kind: 'checking', currency: 'USD' });
    const food = makeAccount({ name: 'F', kind: 'expense', currency: 'USD' });
    const ds = base();
    ds.accounts = ensureSystemAccounts([usd, food], 'USD');
    ds.transactions.push(buildExpense({ date: '2026-01-05', description: 'x', amount: 10_00, category: food, from: usd }));
    ds.fxRates.push({ id: 'f', currency: 'USD', date: '2026-01-20', rateE8: (18n * PRICE_SCALE).toString(), source: 'manual' });
    const f = flows(ds, '2026-01-01', '2026-01-31');
    expect(f.expense).toBe(180_00);
    expect(f.missingFx).toBe(0);
  });

  it('#12 no se permiten presupuestos anidados (padre e hija)', () => {
    const ds = demoDataSet('2026-12-29');
    const rest = ds.accounts.find((a) => a.name === 'Restaurantes')!;
    const cafe = ds.accounts.find((a) => a.name === 'Café')!;
    expect(budgetConflict(ds, cafe.id)?.id).toBe(rest.id); // ya hay presupuesto en Restaurantes
    const super_ = ds.accounts.find((a) => a.name === 'Supermercado')!;
    expect(budgetConflict(ds, super_.id)).toBeNull();
  });
});

describe('auditoría · datos', () => {
  it('#11 un respaldo con MSI de 0 meses o tipo de cambio corrupto se rechaza', () => {
    const ds = demoDataSet('2026-12-29');
    const j = JSON.parse(JSON.stringify(toBackup(ds)));
    j.data.installmentPlans[0].months = 0;
    expect(() => parseBackup(j)).toThrow(/MSI/);
    const k = JSON.parse(JSON.stringify(toBackup(ds)));
    k.data.fxRates = [{ id: 'x', currency: 'USD', date: '2026-01-01', rateE8: 'abc', source: 'manual' }];
    expect(() => parseBackup(k)).toThrow(/cambio/);
    const r = JSON.parse(JSON.stringify(toBackup(ds)));
    r.data.recurring[0].template.postings[0].amount += 5;
    expect(() => parseBackup(r)).toThrow(/Recurrente/);
  });

  it('#16 el CSV neutraliza fórmulas en descripciones', () => {
    const ds = demoDataSet('2026-12-29');
    ds.transactions[0]!.description = '=HYPERLINK("x")';
    const rows = parseCsv(transactionsToCsv(ds));
    expect(rows.some((r) => r[2] === `'=HYPERLINK("x")`)).toBe(true);
    expect(rows.some((r) => r[6] === '-245.50' || /^-?\d/.test(r[6] ?? ''))).toBe(true);
  });

  it('#4 las instantáneas diarias no expulsan las protectoras', async () => {
    const db = await openIdb(new IDBFactory(), 'snap');
    const st = idbStorage(db);
    const ds = demoDataSet('2026-12-29');
    await st.saveSnapshot(ds, 'Antes de: borrar todo', 3);
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 2));
      await st.saveSnapshot(ds, 'Automático diario', 3);
    }
    const list = await st.listSnapshots();
    expect(list.filter((s) => s.reason === 'Automático diario')).toHaveLength(3);
    expect(list.some((s) => s.reason === 'Antes de: borrar todo')).toBe(true);
  });
});
