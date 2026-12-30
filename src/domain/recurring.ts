import { addDays, addMonths, daysInMonth, fromParts, parts, type ISODate } from './dates';
import { nowIso, uid } from './ledger';
import type { Frequency, Recurring, Transaction } from './types';

export const FREQ_LABEL: Record<Frequency, string> = {
  weekly: 'Semanal',
  biweekly: 'Cada 14 días',
  semimonthly: 'Quincenal (15 y fin de mes)',
  monthly: 'Mensual',
  yearly: 'Anual',
};

/** Siguiente fecha después de `d` según la frecuencia. Mensual conserva el día (ajustado). */
export function advance(d: ISODate, f: Frequency, anchorDay?: number): ISODate {
  switch (f) {
    case 'weekly':
      return addDays(d, 7);
    case 'biweekly':
      return addDays(d, 14);
    case 'semimonthly': {
      const { y, m, day } = parts(d);
      const last = daysInMonth(y, m);
      if (day < 15) return fromParts(y, m, 15);
      if (day < last) return fromParts(y, m, last);
      const nx = parts(addMonths(fromParts(y, m, 1), 1));
      return fromParts(nx.y, nx.m, 15);
    }
    case 'monthly':
      return addMonths(d, 1, anchorDay);
    case 'yearly':
      return addMonths(d, 12, anchorDay);
  }
}

/** Ocurrencias pendientes (fecha <= asOf), con tope para no inundar la lista. */
export function dueOccurrences(r: Recurring, asOf: ISODate, max = 12): ISODate[] {
  if (!r.active) return [];
  const out: ISODate[] = [];
  let d = r.nextDate;
  const anchor = r.anchorDay ?? parts(r.nextDate).day;
  while (d <= asOf && out.length < max) {
    out.push(d);
    d = advance(d, r.frequency, anchor);
  }
  return out;
}

export function upcoming(r: Recurring, from: ISODate, days: number): ISODate[] {
  if (!r.active) return [];
  const until = addDays(from, days);
  const out: ISODate[] = [];
  let d = r.nextDate;
  const anchor = r.anchorDay ?? parts(r.nextDate).day;
  while (d <= until && out.length < 20) {
    if (d >= from) out.push(d);
    d = advance(d, r.frequency, anchor);
  }
  return out;
}

/** Materializa una ocurrencia en movimiento y devuelve la plantilla avanzada. */
export function materialize(r: Recurring, date: ISODate): { tx: Transaction; next: Recurring } {
  const t = nowIso();
  const tx: Transaction = {
    id: uid('t_'),
    date,
    description: r.template.description,
    kind: r.template.kind,
    postings: r.template.postings.map((p) => ({ ...p })),
    recurringId: r.id,
    createdAt: t,
    updatedAt: t,
  };
  if (r.template.paymentMethod) tx.paymentMethod = r.template.paymentMethod;
  if (r.template.tags) tx.tags = [...r.template.tags];
  const anchor = r.anchorDay ?? parts(r.nextDate).day;
  const next = { ...r, nextDate: date >= r.nextDate ? advance(date, r.frequency, anchor) : r.nextDate };
  return { tx, next };
}

/** Omite una ocurrencia sin registrarla. */
export function skip(r: Recurring): Recurring {
  return { ...r, nextDate: advance(r.nextDate, r.frequency, r.anchorDay ?? parts(r.nextDate).day) };
}
