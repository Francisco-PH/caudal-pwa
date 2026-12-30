import { useState } from 'preact/hooks';
import { diffDays, formatDate, today } from '../domain/dates';
import { buildInvestmentBuy, buildInvestmentIncome, buildInvestmentSell, nowIso, positionOf, uid } from '../domain/ledger';
import { formatBp, formatScaled, impliedPrice, parseMoney, parseScaled, PRICE_SCALE, QTY_SCALE, ratioBp } from '../domain/money';
import { assetClassLabel, flows, netWorthAt, toBase } from '../domain/reports';
import type { AssetClass, Holding, PriceSource } from '../domain/types';
import { store } from '../state/store';
import { Donut, sliceColor } from './charts';
import { balanceAccounts } from './helpers';
import { attempt, Empty, Field, Money, Section, Seg, Sheet, Text, toast, TopBar } from './kit';
import type { HoldingValuation } from '../domain/valuation';

const SOURCE_LABEL: Record<PriceSource | 'cost', string> = { manual: 'Precio manual', estimate: 'Estimado', market: 'Mercado', cost: 'A costo (sin precio)' };

export function Investments() {
  const ds = store.ds;
  const t = today();
  const snap = netWorthAt(ds, t);
  const invAccounts = snap.accounts.filter((v) => v.account.kind === 'investment' && !v.account.archived);
  const holdings = invAccounts.flatMap((v) => v.holdings);
  const [sheet, setSheet] = useState<{ type: 'new' } | { type: 'trade'; h: HoldingValuation } | null>(null);
  // totales en MXN: cada instrumento se convierte con el tipo de cambio de su moneda
  const base = (x: number, cur: string) => toBase(ds, x, cur, t) ?? 0;
  const cost = holdings.reduce((s, h) => s + base(h.cost, h.holding.currency), 0);
  const value = holdings.reduce((s, h) => s + base(h.value, h.holding.currency), 0);
  const cash = invAccounts.reduce((s, v) => s + (v.valueBase ?? 0), 0) - value;
  const byClass = new Map<AssetClass, number>();
  for (const h of holdings) byClass.set(h.holding.assetClass, (byClass.get(h.holding.assetClass) ?? 0) + base(h.value, h.holding.currency));
  const slices = [...byClass.entries()].map(([k, v]) => ({ label: assetClassLabel(k), amount: v })).sort((a, b) => b.amount - a.amount);
  if (cash > 0) slices.push({ label: 'Efectivo en cuentas', amount: cash });
  const ytd = flows(ds, `${t.slice(0, 4)}-01-01`, t);
  if (!invAccounts.length)
    return (
      <div class="page">
        <TopBar title="Inversiones" />
        <Empty title="Sin cuentas de inversión" text="Crea una cuenta de tipo Inversión (casa de bolsa, Cetes, fondo) en Cuentas para registrar tus instrumentos." />
      </div>
    );
  return (
    <div class="page">
      <TopBar title="Inversiones" right={<button class="btn small accent" onClick={() => setSheet({ type: 'new' })}>Instrumento</button>} />
      <div class="card hero">
        <div class="eyebrow">Valor del portafolio</div>
        <div class="amount display"><Money v={value + cash} /></div>
        <div class="delta">
          <span class={`pill ${value - cost >= 0 ? 'pos' : 'neg'}`}><Money v={value - cost} signed /> · {formatBp(ratioBp(value - cost, cost))}</span>
          <span class="muted">no realizado</span>
        </div>
        <div class="grid2" style={{ margin: '14px -16px 0', gap: 0 }}>
          <div class="stat"><div class="label">Capital invertido (costo)</div><div class="value"><Money v={cost} /></div></div>
          <div class="stat"><div class="label">Rendimientos cobrados {t.slice(0, 4)}</div><div class="value"><Money v={ytd.investmentIncome} /></div><div class="sub">Dividendos, intereses y ganancias realizadas</div></div>
        </div>
      </div>
      {slices.length > 0 && (
        <Section title="Exposición por clase de activo">
          <div class="card pad" style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            <Donut slices={slices} size={120} />
            <div style={{ flex: 1 }}>
              {slices.map((s, i) => (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, padding: '3px 0' }}>
                  <span class="soft"><i style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 3, background: sliceColor(i), marginRight: 8 }} />{s.label}</span>
                  <span class="num">{formatBp(ratioBp(s.amount, value + cash), 0)}</span>
                </div>
              ))}
            </div>
          </div>
        </Section>
      )}
      {invAccounts.map((v) => (
        <Section title={v.account.name} action={<Money v={v.value} cur={v.account.currency} class="soft" />}>
          <div class="card">
            {!v.holdings.length && <div class="row"><div class="main"><div class="subtitle">Sin instrumentos. Agrega uno con el botón Instrumento.</div></div></div>}
            {v.holdings.map((h) => (
              <button class="row" onClick={() => setSheet({ type: 'trade', h })}>
                <div class="ico" style={{ fontSize: 11, fontWeight: 700 }}>{h.holding.symbol.slice(0, 4)}</div>
                <div class="main">
                  <div class="title">{h.holding.name}</div>
                  <div class="subtitle">
                    {ds.settings.hideAmounts ? '•••' : formatScaled(BigInt(h.qty), QTY_SCALE)} u · {h.quote ? `${formatScaled(h.quote.priceE8, PRICE_SCALE, 4)} · ${SOURCE_LABEL[h.basis]} ${formatDate(h.quote.date)}` : SOURCE_LABEL.cost}
                    {h.stale && <span class="warn"> · desactualizado</span>}
                  </div>
                </div>
                <div class="end">
                  <div class="a"><Money v={h.value} cur={h.holding.currency} /></div>
                  <div class="b"><Money v={h.unrealized} cur={h.holding.currency} signed tone /></div>
                </div>
              </button>
            ))}
            {v.value - v.holdings.reduce((s, h) => s + h.value, 0) !== 0 && (
              <div class="kv"><span class="k">Efectivo sin invertir</span><Money cur={v.account.currency} v={v.value - v.holdings.reduce((s, h) => s + h.value, 0)} /></div>
            )}
          </div>
        </Section>
      ))}
      <p class="hint">
        Los precios se capturan a mano y se muestran con su fecha y origen. Valuación con costo promedio ponderado; las comisiones de compra se suman al costo. Caudal no se conecta a fuentes de precios para no enviar tu portafolio a terceros (ver hoja de ruta).
      </p>
      {sheet?.type === 'new' && <HoldingForm onClose={() => setSheet(null)} />}
      {sheet?.type === 'trade' && <TradeSheet h={sheet.h} onClose={() => setSheet(null)} />}
    </div>
  );
}

const CLASSES: AssetClass[] = ['etf', 'equity', 'fund', 'cetes', 'fixed_income', 'reit', 'crypto', 'other'];

function HoldingForm(p: { onClose: () => void }) {
  const accounts = balanceAccounts(store.ds).filter((a) => a.kind === 'investment');
  const [accountId, setAccountId] = useState(accounts[0]?.id);
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [cls, setCls] = useState<AssetClass>('etf');
  const save = async () => {
    const acc = accounts.find((a) => a.id === accountId);
    if (!acc || !symbol.trim()) return toast('Indica cuenta y clave del instrumento');
    const h: Holding = { id: uid('h_'), accountId: acc.id, symbol: symbol.trim().toUpperCase(), name: name.trim() || symbol.trim().toUpperCase(), assetClass: cls, currency: acc.currency, createdAt: nowIso() };
    if (await attempt(() => store.saveHolding(h), 'Instrumento agregado')) p.onClose();
  };
  return (
    <Sheet title="Nuevo instrumento" onClose={p.onClose} action={{ label: 'Guardar', onClick: save }}>
      <Field label="Cuenta"><select class="input" value={accountId} onChange={(e) => setAccountId((e.target as HTMLSelectElement).value)}>{accounts.map((a) => <option value={a.id}>{a.name}</option>)}</select></Field>
      <Field label="Clave (emisora o ticker)"><Text value={symbol} onValue={setSymbol} placeholder="Ej. VOO, NAFTRAC, CETES28" autoCapitalize="characters" /></Field>
      <Field label="Nombre"><Text value={name} onValue={setName} placeholder="Opcional" /></Field>
      <Field label="Clase de activo"><select class="input" value={cls} onChange={(e) => setCls((e.target as HTMLSelectElement).value as AssetClass)}>{CLASSES.map((c) => <option value={c}>{assetClassLabel(c)}</option>)}</select></Field>
      <p class="hint">Después registra la compra desde el instrumento.</p>
    </Sheet>
  );
}

type Op = 'buy' | 'sell' | 'income' | 'price';

function TradeSheet(p: { h: HoldingValuation; onClose: () => void }) {
  const ds = store.ds;
  const h = p.h.holding;
  const account = ds.accounts.find((a) => a.id === h.accountId)!;
  const others = balanceAccounts(ds).filter((a) => ['checking', 'savings', 'cash', 'investment'].includes(a.kind) && a.currency === account.currency);
  const [op, setOp] = useState<Op>('buy');
  const [qty, setQty] = useState('');
  const [amount, setAmount] = useState('');
  const [price, setPrice] = useState(p.h.quote ? formatScaled(p.h.quote.priceE8, PRICE_SCALE, 8).replace(/,/g, '') : '');
  const [source, setSource] = useState<PriceSource>('manual');
  const [other, setOther] = useState(account.id);
  const [date, setDate] = useState(today());
  const otherAcc = ds.accounts.find((a) => a.id === other) ?? account;

  const save = async () => {
    const q = parseScaled(qty, QTY_SCALE);
    const amt = parseMoney(amount, account.currency);
    try {
      if (op === 'price') {
        const pr = parseScaled(price, PRICE_SCALE);
        if (pr === null || pr <= 0n) throw new Error('Precio inválido');
        await store.addPrice({ id: uid('q_'), holdingId: h.id, date, priceE8: pr.toString(), source });
        toast('Precio actualizado');
      } else if (op === 'income') {
        if (!amt || amt <= 0) throw new Error('Monto inválido');
        await store.addTransaction(buildInvestmentIncome({ date, description: `Rendimiento ${h.symbol}`, amount: amt, to: otherAcc }));
        toast('Rendimiento registrado');
      } else {
        if (q === null || q <= 0n) throw new Error('Cantidad inválida');
        if (!amt || amt <= 0) throw new Error(op === 'buy' ? 'Indica el costo total' : 'Indica lo recibido');
        if (op === 'buy') {
          await store.recordTrade(buildInvestmentBuy({ date, description: `Compra ${h.symbol}`, account, holding: h, quantity: Number(q), cost: amt, funding: otherAcc }));
        } else {
          const pos = positionOf(ds.transactions, h.id, date);
          await store.recordTrade(buildInvestmentSell({ date, description: `Venta ${h.symbol}`, account, holding: h, quantity: Number(q), proceeds: amt, to: otherAcc, position: pos }));
        }
        toast(op === 'buy' ? 'Compra registrada' : 'Venta registrada');
      }
      p.onClose();
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const lastQuote = p.h.quote;
  return (
    <Sheet title={h.symbol} onClose={p.onClose} action={{ label: 'Guardar', onClick: save }}>
      <div class="muted" style={{ marginBottom: 10 }}>
        {ds.settings.hideAmounts ? '•••' : formatScaled(BigInt(p.h.qty), QTY_SCALE)} unidades · costo promedio {ds.settings.hideAmounts ? '•••' : p.h.qty ? formatScaled(impliedPrice(p.h.cost, p.h.qty, account.currency), PRICE_SCALE, 4) : '—'}
        {lastQuote && ` · último precio ${formatDate(lastQuote.date)} (${diffDays(lastQuote.date, today())} d)`}
      </div>
      <Seg value={op} onChange={setOp} options={[['buy', 'Compra'], ['sell', 'Venta'], ['income', 'Dividendo'], ['price', 'Precio']]} />
      {(op === 'buy' || op === 'sell') && (
        <>
          <Field label="Cantidad (títulos)"><Text inputMode="decimal" value={qty} onValue={setQty} placeholder="Ej. 10 o 0.5" /></Field>
          <Field label={op === 'buy' ? 'Costo total (con comisiones)' : 'Importe neto recibido'}><Text inputMode="decimal" value={amount} onValue={setAmount} /></Field>
          <Field label={op === 'buy' ? 'Pagado desde' : 'Depositado en'} hint={op === 'buy' && other !== account.id ? 'Aportación desde otra cuenta: no es gasto.' : undefined}>
            <select class="input" value={other} onChange={(e) => setOther((e.target as HTMLSelectElement).value)}>{others.map((a) => <option value={a.id}>{a.id === account.id ? `${a.name} (efectivo de la cuenta)` : a.name}</option>)}</select>
          </Field>
        </>
      )}
      {op === 'income' && (
        <>
          <Field label="Monto recibido (neto de retenciones)"><Text inputMode="decimal" value={amount} onValue={setAmount} /></Field>
          <Field label="Depositado en"><select class="input" value={other} onChange={(e) => setOther((e.target as HTMLSelectElement).value)}>{others.map((a) => <option value={a.id}>{a.name}</option>)}</select></Field>
        </>
      )}
      {op === 'price' && (
        <>
          <Field label="Precio por título"><Text inputMode="decimal" value={price} onValue={setPrice} /></Field>
          <Seg value={source} onChange={setSource} options={[['manual', 'Capturado'], ['estimate', 'Estimado']]} />
          <p class="hint">“Capturado” es un precio que viste en tu casa de bolsa; “Estimado” es un cálculo tuyo (p. ej. Cetes con su rendimiento devengado).</p>
        </>
      )}
      <Field label="Fecha"><input class="input" type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></Field>
    </Sheet>
  );
}
