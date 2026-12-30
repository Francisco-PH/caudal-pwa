import { describe, expect, it } from 'vitest';
import {
  allocate,
  convertMinor,
  divRound,
  formatMoney,
  marketValueMinor,
  minorToInput,
  parseMoney,
  parseScaled,
  PRICE_SCALE,
  QTY_SCALE,
  ratioBp,
  sum,
} from '../src/domain/money';
import { addMonths, diffMonths, isISODate, monthRange } from '../src/domain/dates';

describe('dinero en enteros', () => {
  it('evita el error clásico de punto flotante', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sum([parseMoney('0.10')!, parseMoney('0.20')!])).toBe(parseMoney('0.30'));
  });

  it.each([
    ['1,234.56', 123456],
    ['1234.5', 123450],
    ['$ 1 234', 123400],
    ['-20', -2000],
    ['(15.75)', -1575],
    ['12.345,67', 1234567],
    ['1.234.567', 123456700],
    ['0,5', 50],
    ['.99', 99],
    ['10.005', 1001],
    ['10.004', 1000],
    ['1,000,000.01', 100000001],
  ])('parsea %s', (input, expected) => {
    expect(parseMoney(input)).toBe(expected);
  });

  it.each(['', 'abc', '1.2.3,4.5x', '--3'])('rechaza %s', (input) => {
    expect(parseMoney(input)).toBeNull();
  });

  it('formatea en es-MX', () => {
    expect(formatMoney(123456)).toBe('$1,234.56');
    expect(formatMoney(-500)).toBe('−$5.00');
    expect(formatMoney(500, 'MXN', { signed: true })).toBe('+$5.00');
    expect(minorToInput(-5)).toBe('-0.05');
    expect(minorToInput(123456)).toBe('1234.56');
  });

  it('reparte sin perder centavos', () => {
    expect(allocate(100_00, 3)).toEqual([3334, 3333, 3333]);
    expect(sum(allocate(32_400_01, 12))).toBe(32_400_01);
    expect(sum(allocate(-1001, 4))).toBe(-1001);
  });

  it('redondea half away from zero', () => {
    expect(divRound(5n, 2n)).toBe(3n);
    expect(divRound(-5n, 2n)).toBe(-3n);
    expect(divRound(4n, 3n)).toBe(1n);
    expect(ratioBp(1, 3)).toBe(3333);
    expect(ratioBp(1, 0)).toBeNull();
  });

  it('valor de mercado con cantidades y precios fraccionarios', () => {
    const qty = Number(parseScaled('12.5', QTY_SCALE)); // 12.5 títulos
    const price = parseScaled('68.4237', PRICE_SCALE)!;
    expect(marketValueMinor(qty, price, 'MXN')).toBe(85530); // 855.29625 -> 855.30
    expect(marketValueMinor(5_049_000_000, parseScaled('9.98', PRICE_SCALE)!, 'MXN')).toBe(5_038_902);
  });

  it('convierte divisas con tipo de cambio escalado', () => {
    const rate = parseScaled('17.2345', PRICE_SCALE)!;
    expect(convertMinor(100_00, 'USD', 'MXN', rate)).toBe(1723_45);
    expect(convertMinor(1, 'USD', 'MXN', rate)).toBe(17);
  });

  it('se niega a importes fuera de rango seguro', () => {
    expect(() => sum([Number.MAX_SAFE_INTEGER, 1])).toThrow();
  });
});

describe('fechas', () => {
  it('valida fechas reales', () => {
    expect(isISODate('2024-02-29')).toBe(true);
    expect(isISODate('2025-02-29')).toBe(false);
    expect(isISODate('2025-13-01')).toBe(false);
  });
  it('suma meses ajustando fin de mes', () => {
    expect(addMonths('2025-01-31', 1)).toBe('2025-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2025-12-15', 1)).toBe('2026-01-15');
    expect(addMonths('2025-03-31', -1)).toBe('2025-02-28');
    expect(addMonths('2025-02-28', 1, 31)).toBe('2025-03-31');
  });
  it('cuenta meses y rangos', () => {
    expect(diffMonths('2025-01-15', '2025-03-14')).toBe(1);
    expect(diffMonths('2025-01-15', '2025-03-15')).toBe(2);
    expect(monthRange('2025-11-20', '2026-02-01')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });
});
