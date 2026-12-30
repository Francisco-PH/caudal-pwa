import { describe, expect, it } from 'vitest';
import {
  billedInstallments,
  cardStatus,
  deferredAt,
  dueDateForCut,
  lastCutDate,
  nextCutOnOrAfter,
} from '../src/domain/credit';
import { buildExpense, buildTransfer, ensureSystemAccounts, makeAccount } from '../src/domain/ledger';
import {
  amortizationSchedule,
  borrowingCapacity,
  cetesEffectiveAnnual,
  compoundProjection,
  monthlyPayment,
  monthsToTarget,
  principalForPayment,
  requiredMonthly,
  scheduleTotals,
} from '../src/domain/planning';
import type { InstallmentPlan, Transaction } from '../src/domain/types';

describe('fechas de tarjeta', () => {
  it('corte y fecha límite, incluidos meses cortos', () => {
    expect(lastCutDate('2025-03-10', 5)).toBe('2025-03-05');
    expect(lastCutDate('2025-03-04', 5)).toBe('2025-02-05');
    expect(lastCutDate('2025-03-05', 5)).toBe('2025-03-05');
    expect(lastCutDate('2025-03-01', 31)).toBe('2025-02-28');
    expect(nextCutOnOrAfter('2025-02-06', 5)).toBe('2025-03-05');
    expect(dueDateForCut('2025-03-05', 25)).toBe('2025-03-25');
    expect(dueDateForCut('2025-03-20', 10)).toBe('2025-04-10');
    expect(dueDateForCut('2025-01-31', 30)).toBe('2025-02-28');
  });
});

describe('meses sin intereses', () => {
  const plan: InstallmentPlan = {
    id: 'p',
    cardAccountId: 'c',
    txId: 't',
    description: 'Laptop',
    total: 12_000_00,
    months: 6,
    purchaseDate: '2025-01-10',
    createdAt: '',
  };
  it('factura una mensualidad por corte a partir del primer corte posterior a la compra', () => {
    expect(billedInstallments(plan, '2025-01-05', 5)).toBe(0);
    expect(billedInstallments(plan, '2025-02-05', 5)).toBe(1);
    expect(billedInstallments(plan, '2025-04-05', 5)).toBe(3);
    expect(billedInstallments(plan, '2026-01-05', 5)).toBe(6);
    expect(deferredAt(plan, '2025-02-05', 5)).toBe(10_000_00);
    expect(deferredAt(plan, '2025-07-05', 5)).toBe(0);
  });

  it('pago para no generar intereses excluye MSI no facturados y descuenta abonos', () => {
    const card = makeAccount({ name: 'Tarjeta', kind: 'credit_card', creditCard: { cutDay: 5, dueDay: 25, creditLimit: 50_000_00 } });
    const bank = makeAccount({ name: 'Banco', kind: 'checking' });
    const food = makeAccount({ name: 'Comida', kind: 'expense' });
    const tech = makeAccount({ name: 'Tecnología', kind: 'expense' });
    ensureSystemAccounts([card, bank, food, tech]);
    const laptop = buildExpense({ date: '2025-01-10', description: 'Laptop', amount: 12_000_00, category: tech, from: card });
    const txs: Transaction[] = [
      laptop,
      buildExpense({ date: '2025-01-20', description: 'Súper', amount: 3_000_00, category: food, from: card }),
      buildExpense({ date: '2025-02-07', description: 'Cena', amount: 800_00, category: food, from: card }),
      buildTransfer({ date: '2025-02-10', description: 'Pago', amount: 1_000_00, from: bank, to: card }),
    ];
    const plans = [{ ...plan, cardAccountId: card.id, txId: laptop.id }];
    const st = cardStatus(card, txs, plans, '2025-02-12')!;
    expect(st.lastCut).toBe('2025-02-05');
    expect(st.dueDate).toBe('2025-02-25');
    expect(st.statementBalance).toBe(15_000_00);
    expect(st.deferredMsi).toBe(10_000_00);
    expect(st.noInterestAtCut).toBe(5_000_00); // 3,000 súper + 2,000 primera mensualidad
    expect(st.paidSinceCut).toBe(1_000_00);
    expect(st.noInterestRemaining).toBe(4_000_00);
    expect(st.balance).toBe(14_800_00);
    expect(st.available).toBe(35_200_00);
    expect(st.daysToDue).toBe(13);
    expect(st.nextMsiCharges).toBe(2_000_00);
    expect(st.activePlans[0]!.billed).toBe(1);
  });
});

describe('créditos', () => {
  it('pago fijo y tabla que liquida al centavo', () => {
    expect(monthlyPayment(100_000_00, 12, 12)).toBe(8_884_88);
    const rows = amortizationSchedule(100_000_00, 12, 12);
    expect(rows).toHaveLength(12);
    expect(rows.at(-1)!.balance).toBe(0);
    const t = scheduleTotals(rows);
    expect(t.paid - t.interest).toBe(100_000_00);
    expect(Math.abs(t.interest - 6_618_55)).toBeLessThanOrEqual(2);
    expect(rows[0]!.interest).toBe(1_000_00);
  });

  it('IVA sobre intereses y abonos a capital acortan el plazo', () => {
    const base = amortizationSchedule(180_000_00, 13.5, 36, { ivaOnInterest: true });
    expect(base[0]!.iva).toBe(Math.round(base[0]!.interest * 0.16));
    const extra = amortizationSchedule(180_000_00, 13.5, 36, { extraMonthly: 2_000_00 });
    expect(extra.length).toBeLessThan(36);
    expect(extra.at(-1)!.balance).toBe(0);
    expect(scheduleTotals(extra).interest).toBeLessThan(scheduleTotals(amortizationSchedule(180_000_00, 13.5, 36)).interest);
  });

  it('tasa cero y capacidad de endeudamiento', () => {
    expect(monthlyPayment(1_200_00, 0, 12)).toBe(100_00);
    const zero = amortizationSchedule(1_000_00, 0, 3);
    expect(zero.map((r) => r.principal)).toEqual([333_34, 333_34, 333_32]);
    expect(zero.at(-1)!.balance).toBe(0);
    const cap = borrowingCapacity({ monthlyIncome: 50_000_00, currentDebtPayments: 5_000_00, maxDebtServicePct: 30, annualRatePct: 12, months: 48 });
    expect(cap.maxPayment).toBe(10_000_00);
    expect(cap.maxPrincipal).toBe(principalForPayment(10_000_00, 12, 48));
    expect(monthlyPayment(cap.maxPrincipal, 12, 48)).toBeLessThanOrEqual(10_000_00);
  });
});

describe('planeación', () => {
  it('interés compuesto', () => {
    const p = compoundProjection({ initial: 10_000_00, monthly: 0, annualRatePct: 10, months: 12 });
    expect(Math.abs(p.at(-1)!.value - 11_000_00)).toBeLessThanOrEqual(12);
    const q = compoundProjection({ initial: 0, monthly: 1_000_00, annualRatePct: 0, months: 24 });
    expect(q.at(-1)!.value).toBe(24_000_00);
  });
  it('metas: meses y aportación requerida son coherentes', () => {
    const need = requiredMonthly(10_000_00, 100_000_00, 24, 8);
    const months = monthsToTarget(10_000_00, 100_000_00, need, 8);
    expect(months).toBe(24);
    expect(monthsToTarget(5, 4, 0, 0)).toBe(0);
    expect(monthsToTarget(0, 100, 0, 0)).toBeNull();
  });
  it('CETES: tasa efectiva anual mayor a la simple', () => {
    const eff = cetesEffectiveAnnual(10, 28);
    expect(eff).toBeGreaterThan(10);
    expect(eff).toBeLessThan(10.8);
  });
});
