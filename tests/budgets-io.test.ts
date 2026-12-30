import { describe, expect, it } from 'vitest';
import { budgetReport, effectiveBudgets, emergencyCoverage, goalProgress } from '../src/domain/budgets';
import { advance, dueOccurrences, materialize, skip, upcoming } from '../src/domain/recurring';
import { decryptBackup, encryptBackup, importStatementCsv, isEncryptedBackup, parseCsv, toBackup, transactionsToCsv } from '../src/domain/io';
import { checkIntegrity, parseBackup } from '../src/domain/integrity';
import { demoDataSet } from '../src/domain/seed';
import { netWorthAt, netWorthChange, monthlySeries, flows, assetAllocation, spendingPatterns } from '../src/domain/reports';
import { trialBalance, balancesAt, displayBalance } from '../src/domain/ledger';
import { cardStatus } from '../src/domain/credit';
import type { Recurring } from '../src/domain/types';

const AS_OF = '2026-12-29';

describe('datos de ejemplo', () => {
  const ds = demoDataSet(AS_OF);
  it('son íntegros y cuadran', () => {
    expect(checkIntegrity(ds).filter((i) => i.level === 'error')).toEqual([]);
    for (const [, v] of trialBalance(ds)) expect(v).toBe(0);
  });
  it('patrimonio = activos − pasivos y la variación se explica sin residuo', () => {
    const s = netWorthAt(ds, AS_OF);
    expect(s.netWorth).toBe(s.assets - s.liabilities);
    expect(s.assets).toBe(s.liquid + s.investments + s.nonFinancial + s.receivables);
    const ch = netWorthChange(ds, '2026-08-01', AS_OF);
    expect(ch.other).toBe(0);
    expect(ch.change).toBe(ch.netIncome + ch.unrealizedChange + ch.equityFlows);
  });
  it('la serie mensual termina en el patrimonio actual', () => {
    const series = monthlySeries(ds, AS_OF, 6);
    expect(series).toHaveLength(6);
    expect(series.at(-1)!.netWorth).toBe(netWorthAt(ds, AS_OF).netWorth);
  });
  it('la distribución de activos suma los activos', () => {
    const s = netWorthAt(ds, AS_OF);
    const total = assetAllocation(s, ds).reduce((a, x) => a + x.amount, 0);
    expect(total).toBe(s.assets);
  });
  it('la tarjeta de ejemplo tiene MSI activos', () => {
    const card = ds.accounts.find((a) => a.kind === 'credit_card')!;
    const st = cardStatus(card, ds.transactions, ds.installmentPlans, AS_OF)!;
    expect(st.activePlans.length).toBe(1);
    expect(st.noInterestAtCut).toBeLessThanOrEqual(st.statementBalance);
    expect(displayBalance(card, balancesAt(ds.transactions, AS_OF))).toBe(st.balance);
  });
  it('patrones de consumo', () => {
    const p = spendingPatterns(ds, AS_OF);
    expect(p.byWeekday.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(p.topPayees[0]!.total).toBeGreaterThan(0);
  });
});

describe('presupuestos y metas', () => {
  it('proyecta y clasifica el estado', () => {
    const ds = demoDataSet(AS_OF);
    const lines = budgetReport(ds, '2026-12', '2026-12-15');
    expect(lines.length).toBe(4);
    const super_ = lines.find((l) => l.category.name === 'Supermercado')!;
    // al día 15 se gastaron dos semanas de súper; proyección lineal a 31 días
    expect(super_.spent).toBe(2_180_45 + 1_960_30);
    expect(super_.projected).toBe(Math.round((super_.spent * 31) / 15));
    const subs = lines.find((l) => l.category.name === 'Suscripciones')!;
    expect(subs.projected).toBe(Math.max(subs.spent, 400_00)); // fijo
    expect(lines.every((l) => ['ok', 'watch', 'risk', 'over'].includes(l.state))).toBe(true);
  });
  it('el presupuesto del mes reemplaza al base', () => {
    const b = effectiveBudgets(
      [
        { id: '1', categoryId: 'c', amount: 100, createdAt: '' },
        { id: '2', categoryId: 'c', amount: 300, month: '2026-12', createdAt: '' },
      ],
      '2026-12',
    );
    expect(b).toHaveLength(1);
    expect(b[0]!.amount).toBe(300);
  });
  it('fondo de emergencia usa gasto esencial promedio', () => {
    const ds = demoDataSet(AS_OF);
    const g = goalProgress(ds, ds.goals[0]!, AS_OF);
    expect(g.target).toBeGreaterThan(0);
    expect(g.current).toBeGreaterThan(0);
    const cov = emergencyCoverage(ds, AS_OF);
    expect(cov.months).toBeGreaterThan(0);
  });
});

describe('recurrentes', () => {
  const r: Recurring = {
    id: 'r',
    name: 'Renta',
    frequency: 'monthly',
    nextDate: '2026-01-31',
    anchorDay: 31,
    active: true,
    template: { description: 'Renta', kind: 'expense', postings: [] },
    createdAt: '',
  };
  it('mensual conserva el día ancla', () => {
    expect(dueOccurrences(r, '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    const { next } = materialize(r, '2026-01-31');
    expect(next.nextDate).toBe('2026-02-28');
    expect(skip(next).nextDate).toBe('2026-03-31');
  });
  it('quincenal: 15 y último día', () => {
    expect(advance('2026-02-01', 'semimonthly')).toBe('2026-02-15');
    expect(advance('2026-02-15', 'semimonthly')).toBe('2026-02-28');
    expect(advance('2026-02-28', 'semimonthly')).toBe('2026-03-15');
    expect(upcoming({ ...r, frequency: 'weekly', nextDate: '2026-01-01' }, '2026-01-05', 14)).toEqual(['2026-01-08', '2026-01-15']);
  });
});

describe('respaldo e importación', () => {
  it('ida y vuelta JSON sin pérdida', () => {
    const ds = demoDataSet(AS_OF);
    const json = JSON.parse(JSON.stringify(toBackup(ds)));
    const back = parseBackup(json);
    expect(back.transactions).toEqual(ds.transactions);
    expect(back.accounts).toEqual(ds.accounts);
    expect(netWorthAt(back, AS_OF).netWorth).toBe(netWorthAt(ds, AS_OF).netWorth);
  });
  it('rechaza respaldos ajenos o inconsistentes', () => {
    expect(() => parseBackup({ app: 'otra' })).toThrow();
    const ds = demoDataSet(AS_OF);
    const json = JSON.parse(JSON.stringify(toBackup(ds)));
    json.data.transactions[0].postings[0].amount += 1;
    expect(() => parseBackup(json)).toThrow(/error/);
  });
  it('no exporta el hash del PIN', () => {
    const ds = demoDataSet(AS_OF);
    ds.settings.lockHash = 'secreto';
    expect(JSON.stringify(toBackup(ds))).not.toContain('secreto');
  });
  it('cifra y descifra con AES-GCM', async () => {
    const plain = { app: 'caudal', hello: 'mundo' };
    const enc = await encryptBackup(plain, 'frase-larga-123', 1000);
    expect(isEncryptedBackup(enc)).toBe(true);
    expect(JSON.stringify(enc)).not.toContain('mundo');
    expect(await decryptBackup(enc as Record<string, unknown>, 'frase-larga-123')).toEqual(plain);
    await expect(decryptBackup(enc as Record<string, unknown>, 'otra-frase-xx')).rejects.toThrow(/incorrecta/);
  });
  it('CSV: exporta con BOM y parsea comillas', () => {
    const ds = demoDataSet(AS_OF);
    const csv = transactionsToCsv(ds);
    expect(csv.startsWith('\ufeff')).toBe(true);
    const rows = parseCsv(csv);
    expect(rows[0]![0]).toBe('fecha');
    expect(rows.length - 1).toBe(ds.transactions.reduce((n, t) => n + t.postings.length, 0));
    expect(parseCsv('a,b\n"x, y","di ""hola"""\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'di "hola"'],
    ]);
  });
  it('importa estado de cuenta y omite duplicados', () => {
    const ds = demoDataSet(AS_OF);
    const bank = ds.accounts.find((a) => a.kind === 'checking')!;
    const csv = 'Fecha;Descripción;Importe;Categoría\n03/12/2026;Farmacia;-245.50;Farmacia\n04/12/2026;Reembolso;1,200.00;\n04/12/2026;Reembolso;1,200.00;\nmala;x;1\n';
    const res = importStatementCsv(csv, bank, ds);
    // dos abonos idénticos en el mismo archivo son legítimos
    expect(res.transactions).toHaveLength(3);
    expect(res.skipped.map((s) => s.reason)).toEqual(['fecha inválida']);
    ds.transactions.push(...res.transactions);
    // importar de nuevo el mismo archivo no duplica nada
    const again = importStatementCsv(csv, bank, ds);
    expect(again.transactions).toHaveLength(0);
    expect(again.skipped.filter((s) => s.reason === 'posible duplicado')).toHaveLength(3);
    expect(checkIntegrity(ds).filter((i) => i.level === 'error')).toEqual([]);
    expect(flows(ds, '2026-12-03', '2026-12-04').expense).toBeGreaterThanOrEqual(245_50);
  });
});
