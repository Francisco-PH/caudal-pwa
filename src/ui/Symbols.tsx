import type { Account, AccountKind } from '../domain/types';

// Trazos propios en una retícula de 24 unidades. El nombre accesible lo aporta el control.
const paths = {
  bell: 'M5 10a7 7 0 0 1 14 0v3l2 4H3l2-4z M10 20q2 3 4 0',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  incoming: 'M19 5 5 19M5 8v11h11',
  outgoing: 'M5 19 19 5M8 5h11v11',
  transfer: 'M3 7h18l-4-4M21 17H3l4 4',
  bank: 'M2 9h20L12 3zM5 12v6m5-6v6m4-6v6m5-6v6M3 21h18',
  cash: 'M3 5h18v13H3zM6 9h.1m11.9 5h.1M15 11.5a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  card: 'M5 5h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M6 15h4',
  wallet: 'M4 8V6q0-2 2-2h10l1 4M4 7h14q2 0 2 2v9q0 2-2 2H6q-2 0-2-2zM20 12h-5v4h5',
  chart: 'M3 3v17h18M7 14l4-5 4 3 6-8M16 4h5v5',
  budget: 'M10 3A9 9 0 1 0 21 14H10zM14 2v8h8a9 9 0 0 0-8-8Z',
  goals: 'M20.8 10a9 9 0 1 1-7-7M16.8 11a5 5 0 1 1-4-4M12 12l6-6m-1 1V4l3-2v3h3l-3 3h-3Z',
  analysis: 'M4 19v-6h3v6zm6 0V5h4v14zm7 0V9h3v10z',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm3-3v6m8-6v6M3 11h18M7 15h3m4 0h3',
  repeat: 'M3 11V9a4 4 0 0 1 4-4h13l-3-3m3 3-3 3m4 5v2a4 4 0 0 1-4 4H4l3 3m-3-3 3-3',
  tag: 'M3 4v8l9 9 9-9-9-9H4Zm7 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  settings: 'M3 6h4m4 0h10M3 12h11m4 0h3M3 18h3m4 0h11M7 6a2 2 0 1 1 4 0 2 2 0 1 1-4 0M14 12a2 2 0 1 1 4 0 2 2 0 1 1-4 0M6 18a2 2 0 1 1 4 0 2 2 0 1 1-4 0',
  home: 'M3 10l9-7 9 7v10H3zM10 20v-7h4v7',
  cart: 'M2 4h3l3 12h10l3-9H6M10 20a.8.8 0 1 1-1.6 0 .8.8 0 0 1 1.6 0m8 0a.8.8 0 1 1-1.6 0 .8.8 0 0 1 1.6 0',
  car: 'M4 10l2-5h12l2 5M3 11h18v7H3zM5 18v2m14-2v2M6 14h1m10 0h1M2 9h2m16 0h2',
  fuel: 'M3 21h12M5 21V4h9v17M5 10h9m0 3h2q1 0 1 2v2a2 2 0 0 0 4 0V8l-4-4M19 6v4h2',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  cafe: 'M3 9h14v4a7 7 0 0 1-7 7 7 7 0 0 1-7-7zM17 10h2a3 3 0 0 1-3 6M6 3v2m4-3v3m4-2v2',
  food: 'M4 3v6q0 3 3 3t3-3V3M7 3v18m12 0V3q-5 1-5 11h5',
  wifi: 'M2 8q10-9 20 0M5 12q7-7 14 0M8 16q4-4 8 0m-4 3h.1',
  health: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  bag: 'M5 8h14l2 13H3zM9 10V6a3 3 0 0 1 6 0v4',
  shield: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8 12l3 3 5-6',
  share: 'M12 15V2m-4 4 4-4 4 4M7 10H4v11h16V10h-3',
  split: 'M12 21v-5q0-6-7-6V4m-3 3 3-3 3 3m4 9q0-6 7-6V4m-3 3 3-3 3 3',
  check: 'M4 12l5 5 11-11',
  down: 'm6 9 6 6 6-6',
  close: 'M6 6l12 12M6 18 18 6',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 6v6l4 2',
  restore: 'M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v5l4 2',
  book: 'M3 4h6q3 0 3 3 0-3 3-3h6v15h-6q-3 0-3 2 0-2-3-2H3zM12 7v14',
};
export type SymbolName = keyof typeof paths;

export function Glyph({ name, size = 21 }: { name: SymbolName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

const accounts: Partial<Record<AccountKind, SymbolName>> = {
  cash: 'cash', checking: 'bank', savings: 'wallet', investment: 'chart', property: 'home',
  credit_card: 'card', vehicle: 'car', loan: 'bank', receivable: 'incoming', income: 'incoming',
};
const categories: Record<string, SymbolName> = {
  '⌂': 'home', '◧': 'cart', '◎': 'bolt', '◐': 'food', '◇': 'car', '✚': 'health',
  '↻': 'repeat', '◫': 'bag', '◈': 'shield', '▤': 'book', '§': 'bank',
};
const details: Record<string, SymbolName> = {
  'Café': 'cafe', 'Gasolina': 'fuel', 'Internet y telefonía': 'wifi', 'Entrega a domicilio': 'bag',
};

export function accountSymbol(a: Account, byId?: Map<string, Account>): SymbolName {
  if (a.kind !== 'expense') return accounts[a.kind] ?? 'wallet';
  const root = a.parentId ? byId?.get(a.parentId) : a;
  if (Object.prototype.hasOwnProperty.call(details, a.name)) return details[a.name]!;
  const token = root?.icon ?? '';
  return Object.prototype.hasOwnProperty.call(categories, token) ? categories[token]! : 'tag';
}

export function Badge(p: { name: SymbolName }) {
  return <span aria-hidden="true" class={`badge symbol-${p.name}`}><Glyph name={p.name} /></span>;
}

export function Brand() {
  return (
    <span class="brand">
      <svg width="34" height="34" viewBox="0 0 34 34" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" aria-hidden="true">
        {[10, 17, 24].map(y => <path d={`M3 ${y}c9-8 19 8 28 0`} />)}
      </svg>
      Caudal
    </span>
  );
}

export const destinations = [
  { path: 'inversiones', name: 'Inversiones', icon: 'chart', hint: 'Instrumentos y rendimientos' },
  { path: 'mas/presupuestos', name: 'Presupuestos', icon: 'budget', hint: 'Límites, consumo y proyección' },
  { path: 'mas/metas', name: 'Metas y ahorro', icon: 'goals', hint: 'Objetivos y fondo de emergencia' },
  { path: 'mas/analisis', name: 'Análisis', icon: 'analysis', hint: 'Tendencias de gasto' },
  { path: 'mas/planeacion', name: 'Planeación', icon: 'calendar', hint: 'Simuladores de ahorro y crédito' },
  { path: 'mas/recurrentes', name: 'Recurrentes', icon: 'repeat', hint: 'Ingresos y pagos programados' },
  { path: 'mas/categorias', name: 'Categorías', icon: 'tag', hint: 'Organiza tus ingresos y gastos' },
  { path: 'mas/ajustes', name: 'Ajustes y respaldo', icon: 'settings', hint: 'Privacidad, apariencia y datos' },
] as const;
