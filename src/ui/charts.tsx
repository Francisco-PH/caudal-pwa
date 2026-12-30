import { formatMoney, type Minor } from '../domain/money';
import { formatMonth } from '../domain/dates';
import { store } from '../state/store';

/** Gráficas SVG propias: sin dependencias, nítidas y con colores del sistema de diseño. */

export function AreaChart(p: { points: { key: string; value: Minor }[]; height?: number; label: string; selected?: string; onSelect: (key: string) => void }) {
  const W = 340;
  const H = p.height ?? 106;
  const pad = { t: 11, b: 25, l: 10, r: 10 };
  const vals = p.points.map((x) => x.value);
  if (vals.length < 2) return <div class="muted" style={{ padding: 16, fontSize: 13 }}>Aún no hay historia suficiente para graficar.</div>;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || Math.abs(max) || 1;
  const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / (vals.length - 1);
  const y = (v: number) => pad.t + (1 - (v - min) / span) * (H - pad.t - pad.b);
  const selected = p.points.findIndex(pt => pt.key === p.selected);
  const index = selected < 0 ? vals.length - 1 : selected;
  const point = p.points[index]!;
  const line = vals.map((v, i) => {
    if (!i) return `M${x(0)},${y(v)}`;
    const mid = (x(i-1) + x(i)) / 2;
    return `C${mid},${y(vals[i-1]!)} ${mid},${y(v)} ${x(i)},${y(v)}`;
  }).join('');
  const area = `${line}L${x(vals.length - 1)},${H - pad.b}L${x(0)},${H - pad.b}Z`;
  const hidden = store.ds.settings.hideAmounts;
  const summary = `${p.label}: de ${formatMoney(vals[0]!)} a ${formatMoney(vals.at(-1)!)}`;
  return (
    <div class="graph">
    <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={hidden ? p.label : summary}>
      <defs>
        <linearGradient id="ag" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--accent)" stop-opacity="0.35" />
          <stop offset="1" stop-color="var(--accent)" stop-opacity="0" />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map(f => <line x1={pad.l} x2={W - pad.r} y1={pad.t + f * (H - pad.t - pad.b)}
        y2={pad.t + f * (H - pad.t - pad.b)} stroke="currentColor" opacity="0.16" stroke-dasharray="3 4" />)}
      <path d={area} fill="url(#ag)" />
      <path d={line} fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />
      <circle cx={x(index)} cy={y(point.value)} r="10" fill="var(--accent)" opacity=".22" />
      <circle cx={x(index)} cy={y(point.value)} r="4" fill="var(--accent)" stroke="#153e3e" stroke-width="1.5" />
      {p.points.map((pt, i) =>
        i === 0 || i === vals.length - 1 || (vals.length > 2 && i === Math.floor(vals.length / 2)) ? (
          <text x={x(i)} y={H - 4} text-anchor={i === 0 ? 'start' : i === vals.length - 1 ? 'end' : 'middle'}>
            {formatMonth(pt.key, 'short')}
          </text>
        ) : null,
      )}
    </svg>
    <input type="range" min={0} max={vals.length - 1} value={index} aria-label="Explorar patrimonio por mes"
      aria-valuetext={hidden ? formatMonth(point.key) : `${formatMonth(point.key)}, ${formatMoney(point.value)}`}
      onInput={e => p.onSelect(p.points[Number(e.currentTarget.value)]!.key)} />
    </div>
  );
}

export function IncomeExpenseBars(p: { points: { key: string; income: Minor; expense: Minor }[] }) {
  const W = 340;
  const H = 130;
  const pad = { t: 8, b: 20 };
  const max = Math.max(1, ...p.points.flatMap((x) => [x.income, x.expense]));
  const slot = W / p.points.length;
  const bw = Math.min(14, slot / 3);
  const h = (v: number) => ((H - pad.t - pad.b) * Math.max(0, v)) / max;
  return (
    <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ingresos y gastos por mes">
      <line x1="0" x2={W} y1={H - pad.b} y2={H - pad.b} stroke="var(--line-strong)" />
      {p.points.map((pt, i) => {
        const cx = slot * i + slot / 2;
        return (
          <g>
            <rect x={cx - bw - 1.5} y={H - pad.b - h(pt.income)} width={bw} height={h(pt.income)} rx="3" fill="var(--chart-1)" />
            <rect x={cx + 1.5} y={H - pad.b - h(pt.expense)} width={bw} height={h(pt.expense)} rx="3" fill="var(--chart-2)" />
            <text x={cx} y={H - 5} text-anchor="middle">
              {formatMonth(pt.key, 'short').split(' ')[0]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

const PALETTE = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
export function sliceColor(i: number): string {
  return PALETTE[Math.min(i, PALETTE.length - 1)]!;
}

export function Donut(p: { slices: { label: string; amount: Minor }[]; size?: number; center?: string }) {
  const size = p.size ?? 132;
  const r = size / 2 - 10;
  const c = 2 * Math.PI * r;
  const total = p.slices.reduce((s, x) => s + Math.max(0, x.amount), 0);
  let acc = 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Distribución: ${p.slices.map((s) => s.label).join(', ')}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" stroke-width="14" />
      {total > 0 &&
        p.slices.map((s, i) => {
          const frac = Math.max(0, s.amount) / total;
          const dash = `${Math.max(0, frac * c - 2)} ${c}`;
          const el = (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={sliceColor(i)}
              stroke-width="14"
              stroke-dasharray={dash}
              stroke-dashoffset={-acc * c}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
          acc += frac;
          return el;
        })}
      {p.center && (
        <text x="50%" y="52%" text-anchor="middle" dominant-baseline="middle" style={{ fontSize: 13, fill: 'var(--ink-2)', fontWeight: 600 }}>
          {p.center}
        </text>
      )}
    </svg>
  );
}
