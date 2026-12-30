import { groupOf } from '../domain/ledger';
import { type Account, type AccountKind, type DataSet, type Transaction, type TxKind } from '../domain/types';

export const KIND_LABEL: Record<AccountKind, string> = {
  cash: 'Efectivo',
  checking: 'Cuenta bancaria',
  savings: 'Ahorro',
  investment: 'Inversión',
  receivable: 'Por cobrar',
  property: 'Inmueble',
  vehicle: 'Vehículo',
  other_asset: 'Otro activo',
  credit_card: 'Tarjeta de crédito',
  loan: 'Crédito',
  other_liability: 'Otro pasivo',
  income: 'Ingreso',
  expense: 'Gasto',
  equity: 'Capital',
};

export const KIND_GLYPH: Partial<Record<AccountKind, string>> = {
  cash: '¤',
  checking: '▭',
  savings: '◒',
  investment: '◭',
  receivable: '↘',
  property: '⌂',
  vehicle: '◇',
  other_asset: '◆',
  credit_card: '▬',
  loan: '◔',
  other_liability: '◓',
};

export const TX_LABEL: Record<TxKind, string> = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
  card_payment: 'Pago de tarjeta',
  investment_buy: 'Compra',
  investment_sell: 'Venta',
  investment_income: 'Rendimiento',
  loan_payment: 'Pago de crédito',
  opening: 'Saldo inicial',
  adjustment: 'Conciliación',
  fx_transfer: 'Cambio de divisas',
  split: 'Gasto dividido',
};

export function balanceAccounts(ds: DataSet, includeArchived = false): Account[] {
  return ds.accounts
    .filter((a) => !a.system && (groupOf(a) === 'asset' || groupOf(a) === 'liability') && (includeArchived || !a.archived))
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name));
}

/** Cuentas desde las que se puede pagar un gasto cotidiano. */
export function payingAccounts(ds: DataSet): Account[] {
  return balanceAccounts(ds).filter((a) => ['cash', 'checking', 'savings', 'credit_card', 'other_liability'].includes(a.kind));
}

export function categories(ds: DataSet, kind: 'expense' | 'income', includeSystem = true): Account[] {
  return ds.accounts
    .filter((a) => a.kind === kind && !a.archived && (includeSystem || !a.system))
    .sort((a, b) => (a.system ? 1 : 0) - (b.system ? 1 : 0) || (a.sort ?? 0) - (b.sort ?? 0));
}

export function categoryLabel(a: Account, byId: Map<string, Account>): string {
  if (a.parentId) {
    const p = byId.get(a.parentId);
    return p ? `${p.name} · ${a.name}` : a.name;
  }
  return a.name;
}

export function glyphFor(a: Account, byId: Map<string, Account>): string {
  if (a.icon) return a.icon;
  if (a.parentId) return byId.get(a.parentId)?.icon ?? '•';
  return KIND_GLYPH[a.kind] ?? '•';
}

/** Categorías usadas con más frecuencia en los últimos movimientos, para la captura rápida. */
export function frequentCategories(ds: DataSet, kind: 'expense' | 'income', n = 8, currency = 'MXN'): Account[] {
  const counts = new Map<string, number>();
  const recent = [...ds.transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 200);
  const byId = new Map(ds.accounts.map((a) => [a.id, a]));
  for (const t of recent) for (const p of t.postings) if (byId.get(p.accountId)?.kind === kind) counts.set(p.accountId, (counts.get(p.accountId) ?? 0) + 1);
  const all = categories(ds, kind).filter(a => a.currency === currency);
  const ranked = [...all].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
  const top = ranked.filter((a) => (counts.get(a.id) ?? 0) > 0).slice(0, n);
  for (const a of all) if (top.length < n && !top.includes(a) && !a.parentId && !a.system) top.push(a);
  return top;
}

/** Monto principal de un movimiento para listas, desde la perspectiva del usuario. */
export function txSummary(t: Transaction, byId: Map<string, Account>): { amount: number; currency: string; sign: -1 | 0 | 1; counterpart: string } {
  const cats = t.postings.filter((p) => {
    const g = byId.get(p.accountId) && groupOf(byId.get(p.accountId)!);
    return g === 'expense' || g === 'income';
  });
  if (t.kind === 'expense' || t.kind === 'split' || t.kind === 'loan_payment') {
    const exp = t.postings.filter((p) => byId.get(p.accountId)?.kind === 'expense');
    const total = t.kind === 'loan_payment' ? -t.postings.filter((p) => p.amount < 0).reduce((s, p) => s + p.amount, 0) : exp.reduce((s, p) => s + p.amount, 0);
    const name = exp.length === 1 ? categoryLabel(byId.get(exp[0]!.accountId)!, byId) : exp.length > 1 ? `${exp.length} categorías` : '';
    return { amount: total, currency: t.postings[0]!.currency, sign: -1, counterpart: t.kind === 'loan_payment' ? 'Capital e intereses' : name };
  }
  if (t.kind === 'income' || t.kind === 'investment_income') {
    const inc = cats[0];
    return { amount: inc ? -inc.amount : 0, currency: t.postings[0]!.currency, sign: 1, counterpart: inc ? categoryLabel(byId.get(inc.accountId)!, byId) : '' };
  }
  const pos = t.postings.filter((p) => p.amount > 0 && !byId.get(p.accountId)?.system);
  const neg = t.postings.filter((p) => p.amount < 0 && !byId.get(p.accountId)?.system);
  const amt = pos[0]?.amount ?? Math.abs(neg[0]?.amount ?? 0);
  const from = neg[0] ? byId.get(neg[0].accountId)?.name : '';
  const to = pos[0] ? byId.get(pos[0].accountId)?.name : '';
  return { amount: amt, currency: pos[0]?.currency ?? t.postings[0]!.currency, sign: 0, counterpart: [from, to].filter(Boolean).join(' → ') };
}
