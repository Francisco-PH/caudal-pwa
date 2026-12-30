import { add, assertMinor, type Minor } from './money';
import { addMonths, parts, type ISODate } from './dates';

/**
 * Las fórmulas de tasas usan aritmética real (las tasas son números reales por naturaleza),
 * pero cada importe resultante se redondea a centavos y los saldos se arrastran en enteros,
 * de modo que las tablas cuadran al centavo.
 */

export function parseRatePct(s: string | undefined): number {
  if (!s) return 0;
  const n = Number(String(s).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 1000) throw new RangeError('Tasa inválida');
  return n;
}

/** Plazo estimado con el saldo actual. Cuenta solo pagos de meses previos o el ya registrado este mes. */
export function remainingPayments(loan: { startDate: ISODate; termMonths: number }, asOf: ISODate, paidThisMonth: boolean) {
  if (asOf < loan.startDate) return loan.termMonths;
  const start = parts(loan.startDate);
  const now = parts(asOf);
  const elapsed = (now.y - start.y) * 12 + now.m - start.m;
  return Math.max(1, loan.termMonths - elapsed - (paidThisMonth ? 1 : 0));
}

/** Pago fijo mensual (sistema francés). */
export function monthlyPayment(principal: Minor, annualRatePct: number, months: number): Minor {
  if (months <= 0) throw new RangeError('Plazo inválido');
  const r = annualRatePct / 100 / 12;
  if (r === 0) return Math.ceil(principal / months);
  return Math.round((principal * r) / (1 - Math.pow(1 + r, -months)));
}

export interface AmortRow {
  n: number;
  date: ISODate | null;
  payment: Minor; // capital + interés (+ IVA)
  interest: Minor;
  iva: Minor;
  principal: Minor;
  balance: Minor; // saldo insoluto después del pago
}

export interface AmortOptions {
  ivaOnInterest?: boolean; // IVA 16 % sobre intereses
  extraMonthly?: Minor; // abono adicional a capital cada mes
  startDate?: ISODate;
  payment?: Minor; // pago fijo (si se conoce); si no, se calcula
}

export const IVA_RATE = 0.16;

/** Tabla de amortización. El último pago ajusta el residuo para dejar saldo exactamente en cero. */
export function amortizationSchedule(principal: Minor, annualRatePct: number, months: number, o: AmortOptions = {}): AmortRow[] {
  if (!Number.isSafeInteger(months) || months < 1 || months > 1200) throw new RangeError('El plazo debe estar entre 1 y 1200 meses');
  if (assertMinor(principal) < 0 || (o.extraMonthly !== undefined && assertMinor(o.extraMonthly) < 0) ||
      !Number.isFinite(annualRatePct) || annualRatePct < 0) throw new RangeError('Revisa los importes y la tasa');
  const r = annualRatePct / 100 / 12;
  // Con IVA, la práctica en México es un pago nivelado calculado a la tasa × 1.16, de modo que
  // capital + interés + IVA es constante (salvo el ajuste del último pago).
  const basePay = o.payment ?? monthlyPayment(principal, annualRatePct * (o.ivaOnInterest ? 1 + IVA_RATE : 1), months);
  const rows: AmortRow[] = [];
  let bal = principal;
  for (let n = 1; bal > 0 && n <= months * 3; n++) {
    const interest = Math.round(bal * r);
    const iva = o.ivaOnInterest ? Math.round(interest * IVA_RATE) : 0;
    let principalPart = basePay - interest - iva + (o.extraMonthly ?? 0);
    if (principalPart <= 0 && r > 0) throw new RangeError('El pago no cubre los intereses');
    // El último pago (o uno que ya cubre el saldo) liquida exactamente el residuo.
    if (principalPart >= bal || (n === months && !o.extraMonthly && o.payment === undefined)) principalPart = bal;
    bal -= principalPart;
    rows.push({
      n,
      date: o.startDate ? addMonths(o.startDate, n - 1) : null,
      payment: principalPart + interest + iva,
      interest,
      iva,
      principal: principalPart,
      balance: bal,
    });
  }
  return rows;
}

export function scheduleTotals(rows: AmortRow[]): { paid: Minor; interest: Minor; iva: Minor; months: number } {
  let paid = 0;
  let interest = 0;
  let iva = 0;
  for (const r of rows) {
    paid += r.payment;
    interest += r.interest;
    iva += r.iva;
  }
  return { paid, interest, iva, months: rows.length };
}

/** Principal máximo que se puede pagar con un pago mensual dado. */
export function principalForPayment(payment: Minor, annualRatePct: number, months: number): Minor {
  const r = annualRatePct / 100 / 12;
  if (r === 0) return payment * months;
  return Math.floor((payment * (1 - Math.pow(1 + r, -months))) / r);
}

/** Capacidad de endeudamiento: pago máximo = ingreso × tope − pagos de deuda actuales. */
export function borrowingCapacity(p: {
  monthlyIncome: Minor;
  currentDebtPayments: Minor;
  maxDebtServicePct: number; // p. ej. 30
  annualRatePct: number;
  months: number;
}): { maxPayment: Minor; maxPrincipal: Minor } {
  const maxPayment = Math.max(0, Math.floor((p.monthlyIncome * p.maxDebtServicePct) / 100) - p.currentDebtPayments);
  return { maxPayment, maxPrincipal: principalForPayment(maxPayment, p.annualRatePct, p.months) };
}

export interface ProjectionPoint {
  month: number;
  contributed: Minor;
  value: Minor;
  growth: Minor;
}

/** Interés compuesto mensual con aportaciones al final de cada mes. */
export function compoundProjection(p: {
  initial: Minor;
  monthly: Minor;
  annualRatePct: number;
  months: number;
  annualContributionGrowthPct?: number;
}): ProjectionPoint[] {
  if (!Number.isSafeInteger(p.months) || p.months < 0 || p.months > 1200) throw new RangeError('Plazo fuera de rango');
  assertMinor(p.initial);
  assertMinor(p.monthly);
  const r = Math.pow(1 + p.annualRatePct / 100, 1 / 12) - 1; // tasa efectiva mensual equivalente
  let value = p.initial;
  let contributed = p.initial;
  let monthly = p.monthly;
  const out: ProjectionPoint[] = [{ month: 0, contributed, value, growth: 0 }];
  for (let m = 1; m <= p.months; m++) {
    value = add(Math.round(value * (1 + r)), monthly);
    contributed = add(contributed, monthly);
    out.push({ month: m, contributed, value, growth: value - contributed });
    if (m % 12 === 0 && p.annualContributionGrowthPct) monthly = Math.round(monthly * (1 + p.annualContributionGrowthPct / 100));
  }
  return out;
}

/** Meses para alcanzar `target` desde `current`, o null si no se alcanza en 100 años. */
export function monthsToTarget(current: Minor, target: Minor, monthly: Minor, annualRatePct: number): number | null {
  if (current >= target) return 0;
  const r = Math.pow(1 + annualRatePct / 100, 1 / 12) - 1;
  let v = current;
  for (let m = 1; m <= 1200; m++) {
    v = Math.round(v * (1 + r)) + monthly;
    if (v >= target) return m;
  }
  return null;
}

/** Aportación mensual necesaria para llegar a `target` en `months`. */
export function requiredMonthly(current: Minor, target: Minor, months: number, annualRatePct: number): Minor {
  if (months <= 0) return Math.max(0, target - current);
  const r = Math.pow(1 + annualRatePct / 100, 1 / 12) - 1;
  const fvCurrent = current * Math.pow(1 + r, months);
  const gap = target - fvCurrent;
  if (gap <= 0) return 0;
  if (r === 0) return Math.ceil(gap / months);
  return Math.ceil((gap * r) / (Math.pow(1 + r, months) - 1));
}

export interface Scenario {
  key: 'conservative' | 'base' | 'optimistic';
  label: string;
  annualRatePct: number;
}

export function defaultScenarios(baseRatePct: number): Scenario[] {
  return [
    { key: 'conservative', label: 'Conservador', annualRatePct: Math.max(0, baseRatePct - 3) },
    { key: 'base', label: 'Base', annualRatePct: baseRatePct },
    { key: 'optimistic', label: 'Optimista', annualRatePct: baseRatePct + 3 },
  ];
}

/** Valor real (descontando inflación) de un monto futuro. */
export function realValue(nominal: Minor, inflationPct: number, months: number): Minor {
  return Math.round(nominal / Math.pow(1 + inflationPct / 100, months / 12));
}

/** Tasa anual equivalente de un rendimiento simple de CETES a plazo `days` (base 360). */
export function cetesEffectiveAnnual(simpleRatePct: number, days: number): number {
  const periodRate = (simpleRatePct / 100) * (days / 360);
  return (Math.pow(1 + periodRate, 365 / days) - 1) * 100;
}
