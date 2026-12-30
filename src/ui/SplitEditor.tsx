import { formatMoney, minorToInput, parseMoney, splitRemainder } from '../domain/money';
import type { Account } from '../domain/types';
import { categoryLabel } from './helpers';
import { Field, Text } from './kit';

export interface SplitLine {
  categoryId: string;
  amount: string;
}

export function reviewSplit(total: number, lines: SplitLine[], currency: string, accounts: Map<string, Account>) {
  const amounts = lines.map(line => line.amount.trim() ? parseMoney(line.amount, currency) : 0);
  const remaining = splitRemainder(total, amounts);
  const entries = lines.flatMap((line, i) => {
    const category = accounts.get(line.categoryId);
    const amount = amounts[i];
    return category?.kind === 'expense' && category.currency === currency && amount && amount > 0 ? [{ category, amount }] : [];
  });
  const duplicate = new Set(entries.map(x => x.category.id)).size !== entries.length;
  const complete = remaining === 0 && entries.length >= 2 && entries.length === lines.length && !duplicate;
  return { remaining, entries, duplicate, complete };
}

export function SplitEditor(p: {
  lines: SplitLine[];
  setLines: (lines: SplitLine[]) => void;
  total: string;
  setTotal: (total: string) => void;
  currency: string;
  categories: Account[];
  byId: Map<string, Account>;
  review: ReturnType<typeof reviewSplit>;
  onCancel: () => void;
}) {
  const { lines, currency, review: { remaining, complete, duplicate } } = p;
  const change = (i: number, patch: Partial<SplitLine>) =>
    p.setLines(lines.map((line, j) => i === j ? { ...line, ...patch } : line));
  const empty = lines.findIndex(line => !line.amount.trim());
  const message = remaining === null ? 'Revisa los importes de las partidas'
    : duplicate ? 'Elige categorías distintas'
    : remaining < 0 ? 'Exceso de ' + formatMoney(-remaining, currency)
    : remaining > 0 ? 'Por asignar ' + formatMoney(remaining, currency)
    : complete ? 'Total distribuido' : 'Completa cada categoría e importe';
  return (
    <div class="split-editor">
      <Field label={'Total del gasto · ' + currency}>
        <Text inputMode="decimal" class="input num" value={p.total} onValue={p.setTotal} placeholder="0.00" />
      </Field>
      <div class="split-head">
        <strong>Distribución</strong>
        <span role="status" class={complete ? 'pos' : remaining === null || remaining < 0 || duplicate ? 'neg' : 'soft'}>{message}</span>
      </div>
      {lines.map((line, i) => (
        <div class="split-line">
          <select class="input" aria-label={'Categoría ' + (i + 1)} value={line.categoryId}
            onChange={e => change(i, { categoryId: e.currentTarget.value })}>
            <option value="">Categoría {i + 1}</option>
            {p.categories.map(a => <option value={a.id}>{categoryLabel(a, p.byId)}</option>)}
          </select>
          <Text inputMode="decimal" aria-label={'Importe ' + (i + 1)} class="input num" value={line.amount}
            onValue={amount => change(i, { amount })} placeholder="0.00" />
          {lines.length > 2 && (
            <button class="icon-btn neg" aria-label={'Quitar partida ' + (i + 1)}
              onClick={() => p.setLines(lines.filter((_, j) => j !== i))}>×</button>
          )}
        </div>
      ))}
      {remaining !== null && remaining > 0 && empty >= 0 && (
        <button class="btn small block" onClick={() => change(empty, { amount: minorToInput(remaining, currency) })}>
          Asignar restante a la partida {empty + 1}
        </button>
      )}
      <div class="split-actions">
        <button class="btn small" onClick={() => p.setLines([...lines, { categoryId: '', amount: '' }])}>+ Partida</button>
        <button class="btn small" onClick={p.onCancel}>Una categoría</button>
      </div>
    </div>
  );
}
