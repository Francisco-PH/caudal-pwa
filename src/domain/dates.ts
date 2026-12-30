/** Fechas de calendario como 'YYYY-MM-DD' (sin hora ni zona), aritmética en UTC. */
export type ISODate = string;

const RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isISODate(s: unknown): s is ISODate {
  if (typeof s !== 'string') return false;
  const m = RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!;
}

export function parts(d: ISODate): { y: number; m: number; day: number } {
  const m = RE.exec(d);
  if (!m) throw new RangeError(`fecha inválida: ${d}`);
  return { y: +m[1]!, m: +m[2]!, day: +m[3]! };
}

export function fromParts(y: number, m: number, day: number): ISODate {
  const dt = new Date(Date.UTC(y, m - 1, day));
  return dt.toISOString().slice(0, 10);
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Fecha local del dispositivo (no UTC), para "hoy". */
export function today(now: Date = new Date()): ISODate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(d: ISODate, n: number): ISODate {
  const { y, m, day } = parts(d);
  return fromParts(y, m, day + n);
}

/** Suma meses fijando el día al máximo del mes destino (31 ene + 1 mes = 28/29 feb). */
export function addMonths(d: ISODate, n: number, dayOverride?: number): ISODate {
  const { y, m, day } = parts(d);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const dd = Math.min(dayOverride ?? day, daysInMonth(ny, nm));
  return fromParts(ny, nm, dd);
}

export function monthKey(d: ISODate): string {
  return d.slice(0, 7);
}

export function monthStart(d: ISODate): ISODate {
  return d.slice(0, 7) + '-01';
}

export function monthEnd(d: ISODate): ISODate {
  const { y, m } = parts(d);
  return fromParts(y, m, daysInMonth(y, m));
}

export function diffDays(a: ISODate, b: ISODate): number {
  const pa = parts(a);
  const pb = parts(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.day) - Date.UTC(pa.y, pa.m - 1, pa.day)) / 86400000);
}

/** Meses completos de a a b (b >= a). */
export function diffMonths(a: ISODate, b: ISODate): number {
  const pa = parts(a);
  const pb = parts(b);
  let n = (pb.y - pa.y) * 12 + (pb.m - pa.m);
  if (pb.day < pa.day) n -= 1;
  return n;
}

/** Lista de claves 'YYYY-MM' desde `from` hasta `to`, inclusive. */
export function monthRange(from: ISODate, to: ISODate): string[] {
  const out: string[] = [];
  let cur = monthStart(from);
  const end = monthStart(to);
  while (cur <= end) {
    out.push(monthKey(cur));
    cur = addMonths(cur, 1);
  }
  return out;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function formatDate(d: ISODate, style: 'short' | 'long' = 'short'): string {
  const { y, m, day } = parts(d);
  return style === 'short' ? `${day} ${MONTHS[m - 1]}` : `${day} de ${MONTHS_LONG[m - 1]} de ${y}`;
}

export function formatMonth(key: string, style: 'short' | 'long' = 'long'): string {
  const [y, m] = key.split('-').map(Number) as [number, number];
  return style === 'short' ? `${MONTHS[m - 1]} ${String(y).slice(2)}` : `${MONTHS_LONG[m - 1]} ${y}`;
}
