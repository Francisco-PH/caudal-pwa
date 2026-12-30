import { allocate, type Minor } from './money';
import { addDays, addMonths, daysInMonth, fromParts, parts, type ISODate } from './dates';
import type { Account, InstallmentPlan, Transaction } from './types';

/** Fecha de corte del mes de `d` (ajustada al último día si el mes es corto). */
function cutInMonth(y: number, m: number, cutDay: number): ISODate {
  return fromParts(y, m, Math.min(cutDay, daysInMonth(y, m)));
}

/** Último corte en o antes de `asOf`. */
export function lastCutDate(asOf: ISODate, cutDay: number): ISODate {
  const { y, m } = parts(asOf);
  const thisMonth = cutInMonth(y, m, cutDay);
  if (thisMonth <= asOf) return thisMonth;
  const prev = addMonths(fromParts(y, m, 1), -1);
  const pp = parts(prev);
  return cutInMonth(pp.y, pp.m, cutDay);
}

/** Primer corte en o después de `date` (las compras del día de corte entran en ese corte). */
export function nextCutOnOrAfter(date: ISODate, cutDay: number): ISODate {
  const { y, m } = parts(date);
  const thisMonth = cutInMonth(y, m, cutDay);
  if (thisMonth >= date) return thisMonth;
  const nx = parts(addMonths(fromParts(y, m, 1), 1));
  return cutInMonth(nx.y, nx.m, cutDay);
}

/** Fecha límite de pago del corte dado: primer `dueDay` posterior al corte. */
export function dueDateForCut(cut: ISODate, dueDay: number): ISODate {
  const { y, m } = parts(cut);
  const same = fromParts(y, m, Math.min(dueDay, daysInMonth(y, m)));
  if (same > cut) return same;
  const nx = parts(addMonths(fromParts(y, m, 1), 1));
  return fromParts(nx.y, nx.m, Math.min(dueDay, daysInMonth(nx.y, nx.m)));
}

/** Corte anterior a un corte dado. */
export function previousCut(cut: ISODate, cutDay: number): ISODate {
  return lastCutDate(addDays(cut, -1), cutDay);
}

export function installmentAmounts(plan: Pick<InstallmentPlan, 'total' | 'months'>): Minor[] {
  return allocate(plan.total, plan.months);
}

/** Número de mensualidades MSI facturadas en o antes de un corte. */
export function billedInstallments(plan: InstallmentPlan, cut: ISODate, cutDay: number): number {
  const first = nextCutOnOrAfter(plan.purchaseDate, cutDay);
  if (cut < first) return 0;
  const { y: fy, m: fm } = parts(first);
  const { y, m } = parts(cut);
  const n = (y - fy) * 12 + (m - fm) + 1;
  return Math.min(Math.max(n, 0), plan.months);
}

/** Saldo MSI aún no facturado en un corte (no se exige en ese pago). */
export function deferredAt(plan: InstallmentPlan, cut: ISODate, cutDay: number): Minor {
  const n = billedInstallments(plan, cut, cutDay);
  const amounts = installmentAmounts(plan);
  let billed = 0;
  for (let i = 0; i < n; i++) billed += amounts[i]!;
  return plan.total - billed;
}

/** Saldo adeudado (natural, positivo = deuda) en la tarjeta al cierre de `date`. */
export function owedAt(transactions: Transaction[], cardId: string, date: ISODate): Minor {
  let s = 0;
  for (const t of transactions) {
    if (t.date > date) continue;
    for (const p of t.postings) if (p.accountId === cardId) s += p.amount;
  }
  return -s || 0;
}

/** Abonos a la tarjeta (pagos, devoluciones) en el intervalo (from, to]. */
export function creditsBetween(transactions: Transaction[], cardId: string, fromExcl: ISODate, toIncl: ISODate): Minor {
  let s = 0;
  for (const t of transactions) {
    if (t.date <= fromExcl || t.date > toIncl) continue;
    for (const p of t.postings) if (p.accountId === cardId && p.amount > 0) s += p.amount;
  }
  return s;
}

export interface CardStatus {
  /** Saldo total actual (incluye MSI pendientes de facturar). */
  balance: Minor;
  lastCut: ISODate;
  dueDate: ISODate;
  nextCut: ISODate;
  /** Saldo al corte. */
  statementBalance: Minor;
  /** MSI pendientes de facturar al corte. */
  deferredMsi: Minor;
  /** Pago para no generar intereses del último corte, antes de abonos. */
  noInterestAtCut: Minor;
  /** Abonos realizados desde el corte. */
  paidSinceCut: Minor;
  /** Lo que falta pagar antes de la fecha límite para no generar intereses. */
  noInterestRemaining: Minor;
  daysToDue: number;
  available: Minor | null;
  utilizationBp: number | null;
  /** Mensualidades MSI que se facturarán en el próximo corte. */
  nextMsiCharges: Minor;
  activePlans: { plan: InstallmentPlan; billed: number; remaining: Minor; monthly: Minor }[];
}

export function cardStatus(
  card: Account,
  transactions: Transaction[],
  plans: InstallmentPlan[],
  asOf: ISODate,
): CardStatus | null {
  const meta = card.creditCard;
  if (card.kind !== 'credit_card' || !meta) return null;
  const lastCut = lastCutDate(asOf, meta.cutDay);
  const dueDate = dueDateForCut(lastCut, meta.dueDay);
  const nextCut = nextCutOnOrAfter(addDays(asOf, 1), meta.cutDay);
  const balance = owedAt(transactions, card.id, asOf);
  const statementBalance = owedAt(transactions, card.id, lastCut);
  const cardPlans = plans.filter((p) => p.cardAccountId === card.id && (transactions.find((t) => t.id === p.txId)?.date ?? p.purchaseDate) <= asOf);
  // Un plan cuenta en el saldo al corte si su cargo (la compra o el saldo de alta) es anterior al
  // corte; su calendario de facturación lo da purchaseDate (MSI en curso al dar de alta la tarjeta
  // empiezan a facturarse en el corte siguiente).
  const chargeDate = (p: InstallmentPlan) => transactions.find((t) => t.id === p.txId)?.date ?? p.purchaseDate;
  const deferredMsi = cardPlans.reduce((s, p) => s + (chargeDate(p) <= lastCut ? deferredAt(p, lastCut, meta.cutDay) : 0), 0);
  const noInterestAtCut = Math.max(0, statementBalance - deferredMsi);
  const paidSinceCut = creditsBetween(transactions, card.id, lastCut, asOf);
  const noInterestRemaining = Math.max(0, noInterestAtCut - paidSinceCut);
  const daysToDue = Math.round(
    (Date.UTC(parts(dueDate).y, parts(dueDate).m - 1, parts(dueDate).day) - Date.UTC(parts(asOf).y, parts(asOf).m - 1, parts(asOf).day)) /
      86400000,
  );
  const available = meta.creditLimit !== undefined ? meta.creditLimit - balance : null;
  const utilizationBp = meta.creditLimit ? Math.round((balance * 10000) / meta.creditLimit) : null;
  let nextMsiCharges = 0;
  const activePlans: CardStatus['activePlans'] = [];
  for (const p of cardPlans) {
    const billedNow = billedInstallments(p, lastCut, meta.cutDay);
    const billedNext = billedInstallments(p, nextCut, meta.cutDay);
    const amounts = installmentAmounts(p);
    for (let i = billedNow; i < billedNext; i++) nextMsiCharges += amounts[i]!;
    const remaining = deferredAt(p, lastCut, meta.cutDay);
    if (billedNow < p.months) activePlans.push({ plan: p, billed: billedNow, remaining, monthly: amounts[billedNow]! });
  }
  return {
    balance,
    lastCut,
    dueDate,
    nextCut,
    statementBalance,
    deferredMsi,
    noInterestAtCut,
    paidSinceCut,
    noInterestRemaining,
    daysToDue,
    available,
    utilizationBp,
    nextMsiCharges,
    activePlans,
  };
}
