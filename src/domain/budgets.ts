import { type Minor, ratioBp } from './money';
import { daysInMonth, diffMonths, monthEnd, parts, type ISODate } from './dates';
import { indexById, rootCategoryId } from './ledger';
import { averageMonthlyExpense, byRoot, flows } from './reports';
import { requiredMonthly, monthsToTarget, parseRatePct } from './planning';
import { netWorthAt } from './reports';
import type { Account, Budget, DataSet, Goal } from './types';

export type BudgetState = 'ok' | 'watch' | 'risk' | 'over';

export interface BudgetLine {
  budget: Budget;
  category: Account;
  spent: Minor;
  projected: Minor;
  remaining: Minor;
  usedBp: number | null;
  state: BudgetState;
}

/** Monto vigente para un mes: el específico del mes o el base. */
export function effectiveBudgets(budgets: Budget[], month: string): Budget[] {
  const byCat = new Map<string, Budget>();
  for (const b of budgets) if (!b.month) byCat.set(b.categoryId, b);
  for (const b of budgets) if (b.month === month) byCat.set(b.categoryId, b);
  return [...byCat.values()].filter((b) => b.amount > 0);
}

/**
 * Seguimiento de presupuesto. La proyección de cierre es lineal por días transcurridos para
 * gastos variables; para gastos fijos se asume que el gasto del mes es el mayor entre lo
 * gastado y lo presupuestado.
 */
export function budgetReport(ds: DataSet, month: string, asOf: ISODate): BudgetLine[] {
  const acc = indexById(ds.accounts);
  const start = `${month}-01`;
  const end = monthEnd(start);
  // gasto a la fecha (los movimientos con fecha futura no cuentan aún)
  const f = flows(ds, start, asOf < end ? asOf : end);
  const { y, m } = parts(start);
  const dim = daysInMonth(y, m);
  const elapsed = asOf < start ? 0 : asOf >= end ? dim : parts(asOf).day;
  const lines: BudgetLine[] = [];
  for (const b of effectiveBudgets(ds.budgets, month)) {
    const category = acc.get(b.categoryId);
    if (!category) continue;
    const spent = f.expenseByCategory
      .filter((c) => c.accountId === b.categoryId || rootCategoryId(acc, c.accountId) === b.categoryId)
      .reduce((s, c) => s + c.amount, 0);
    let projected = spent;
    if (elapsed > 0 && elapsed < dim) {
      projected = category.nature === 'fixed' ? Math.max(spent, b.amount) : Math.round((spent * dim) / elapsed);
    }
    const usedBp = ratioBp(spent, b.amount);
    let state: BudgetState = 'ok';
    if (spent > b.amount) state = 'over';
    else if (projected > b.amount) state = 'risk';
    else if ((usedBp ?? 0) >= 8000) state = 'watch';
    lines.push({ budget: b, category, spent, projected, remaining: b.amount - spent, usedBp, state });
  }
  const order: Record<BudgetState, number> = { over: 0, risk: 1, watch: 2, ok: 3 };
  return lines.sort((a, b) => order[a.state] - order[b.state] || b.spent - a.spent);
}

/** Primero se excluyen las partidas cubiertas. Después se agrupan las demás por categoría. */
export function unbudgetedExpenses(ds: DataSet, month: string, asOf: ISODate) {
  const start = month + '-01';
  const end = monthEnd(start);
  const covered = new Set(effectiveBudgets(ds.budgets, month).map(b => b.categoryId));
  const expenses = flows(ds, start, asOf < end ? asOf : end).expenseByCategory;
  return byRoot(expenses.filter(c => !covered.has(c.accountId) && !covered.has(c.rootId)));
}

/**
 * Un presupuesto no puede coexistir con otro en su categoría padre o en sus subcategorías:
 * el gasto de la subcategoría se contaría dos veces en el total.
 */
export function budgetConflict(ds: DataSet, categoryId: string, ignoreId?: string): Account | null {
  const acc = indexById(ds.accounts);
  const ancestors = new Set<string>();
  let cur = acc.get(categoryId);
  while (cur?.parentId && !ancestors.has(cur.parentId)) {
    ancestors.add(cur.parentId);
    cur = acc.get(cur.parentId);
  }
  for (const b of ds.budgets) {
    if (b.id === ignoreId || b.categoryId === categoryId) continue;
    const other = acc.get(b.categoryId);
    if (!other) continue;
    if (ancestors.has(b.categoryId) || rootCategoryId(acc, b.categoryId) === categoryId || other.parentId === categoryId) return other;
  }
  return null;
}

export function budgetTotals(lines: BudgetLine[]): { budget: Minor; spent: Minor; projected: Minor } {
  return lines.reduce(
    (s, l) => ({ budget: s.budget + l.budget.amount, spent: s.spent + l.spent, projected: s.projected + l.projected }),
    { budget: 0, spent: 0, projected: 0 },
  );
}

// ---------- Metas ----------

export interface GoalProgress {
  goal: Goal;
  current: Minor;
  target: Minor;
  progressBp: number | null;
  monthsLeft: number | null;
  requiredMonthly: Minor | null;
  projectedMonths: number | null;
  onTrack: boolean | null;
  /** Cuentas vinculadas también a otra meta (riesgo de contar dos veces). */
  sharedAccounts: string[];
}

export function goalProgress(ds: DataSet, goal: Goal, asOf: ISODate): GoalProgress {
  const snap = netWorthAt(ds, asOf);
  const byId = new Map(snap.accounts.map((v) => [v.account.id, v.valueBase ?? 0]));
  const current = goal.accountIds.reduce((s, id) => s + (byId.get(id) ?? 0), 0);
  let target = goal.target;
  if (goal.kind === 'emergency' && goal.months) {
    const avg = averageMonthlyExpense(ds, asOf, 3);
    const base = avg.essential > 0 ? avg.essential : avg.total;
    if (base > 0) target = base * goal.months;
  }
  const rate = parseRatePct(goal.expectedAnnualReturnPct);
  const monthsLeft = goal.targetDate ? Math.max(0, diffMonths(asOf, goal.targetDate)) : null;
  const req = monthsLeft !== null ? requiredMonthly(current, target, monthsLeft, rate) : null;
  const projectedMonths = goal.monthlyContribution ? monthsToTarget(current, target, goal.monthlyContribution, rate) : current >= target ? 0 : null;
  const onTrack =
    current >= target ? true : monthsLeft !== null && projectedMonths !== null ? projectedMonths <= monthsLeft : monthsLeft !== null && goal.monthlyContribution ? false : null;
  const sharedAccounts = goal.accountIds.filter((id) => ds.goals.some((g) => g.id !== goal.id && !g.archived && g.accountIds.includes(id)));
  return { goal, current, target, progressBp: ratioBp(current, target), monthsLeft, requiredMonthly: req, projectedMonths, onTrack, sharedAccounts };
}

/** Meses de gasto que cubre la liquidez actual. */
export function emergencyCoverage(ds: DataSet, asOf: ISODate): { months: number | null; liquid: Minor; monthlyExpense: Minor } {
  const snap = netWorthAt(ds, asOf);
  const avg = averageMonthlyExpense(ds, asOf, 3);
  const base = avg.essential > 0 ? avg.essential : avg.total;
  return { months: base > 0 ? Math.floor((snap.liquid * 10) / base) / 10 : null, liquid: snap.liquid, monthlyExpense: base };
}
