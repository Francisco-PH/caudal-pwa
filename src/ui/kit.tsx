import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { formatMoney, type CurrencyCode, type Minor } from '../domain/money';
import { Glyph } from './Symbols';
import { store } from '../state/store';

// ---------- iconos (trazos propios, 24×24) ----------
const P = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;
export const Icon = {
  home: () => (<svg viewBox="0 0 24 24" {...P}><path d="M3 10 12 3l9 7v9a2 2 0 0 1-2 2h-5v-7h-4v7H5a2 2 0 0 1-2-2z" /></svg>),
  list: () => (<svg viewBox="0 0 24 24" {...P}><path d="M4 8h16m-5-5 5 5M20 16H4m5 5-5-5" /></svg>),
  wallet: () => (<svg viewBox="0 0 24 24" {...P}><path d="M3 8V6l13-3v4M3 7h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM21 12h-6v5h6" /></svg>),
  chart: () => (<svg viewBox="0 0 24 24" {...P}><path d="M4 19h16" /><path d="M5 15l4-4 3.5 3L19 7" /></svg>),
  more: () => (<svg viewBox="0 0 24 24" {...P}><rect x="4" y="4" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="2" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="2" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2" /></svg>),
  plus: () => (<svg viewBox="0 0 24 24" {...P} stroke-width={2.2}><path d="M12 5v14M5 12h14" /></svg>),
  chev: () => (<svg viewBox="0 0 24 24" {...P} width={16} height={16}><path d="m9 6 6 6-6 6" /></svg>),
  back: () => (<svg viewBox="0 0 24 24" {...P} width={20} height={20}><path d="m15 6-6 6 6 6" /></svg>),
  eye: () => (<svg viewBox="0 0 24 24" {...P} width={20} height={20}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.8" /></svg>),
  eyeOff: () => (<svg viewBox="0 0 24 24" {...P} width={20} height={20}><path d="M3 3l18 18M10.6 6.2A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a15.7 15.7 0 0 1-3 3.6M6.3 7.6A15.4 15.4 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4.3-1.1" /></svg>),
  search: () => (<svg viewBox="0 0 24 24" {...P}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.3-4.3" /></svg>),
  del: () => (<svg viewBox="0 0 24 24" {...P} width={22} height={22}><path d="M9 6h11v12H9l-6-6 6-6Z" /><path d="m12.5 9.5 5 5M17.5 9.5l-5 5" /></svg>),
};

// ---------- dinero ----------
/** También protege fragmentos de texto, ayudas y opciones que no admiten componentes. */
export function moneyText(...args: Parameters<typeof formatMoney>) {
  return store.ds.settings.hideAmounts ? '$•••••' : formatMoney(...args);
}
export function Money(p: { v: Minor; cur?: CurrencyCode; signed?: boolean; compact?: boolean; tone?: boolean; class?: string }) {
  const hidden = store.ds.settings.hideAmounts;
  const text = moneyText(p.v, p.cur ?? 'MXN', { signed: !!p.signed, compact: !!p.compact });
  const tone = p.tone ? (p.v > 0 ? 'pos' : p.v < 0 ? 'neg' : '') : '';
  return (
    <span class={`num ${tone} ${hidden ? 'blurred' : ''} ${p.class ?? ''}`} aria-label={hidden ? 'importe oculto' : text}>
      {text}
    </span>
  );
}

// ---------- navegación ----------
// Rutas por hash (#/cuentas/<id>) para que Atrás funcione en la PWA. En la vista previa
// embebida el hash no siempre es utilizable, así que la ruta vive también en memoria.
export const IS_PREVIEW = import.meta.env.VITE_PREVIEW === '1';
let memRoute = '';
const ROUTE_EVENT = 'caudal:route';
function currentHash(): string {
  return IS_PREVIEW ? memRoute : location.hash;
}
export function useRoute(): string[] {
  const [h, setH] = useState(currentHash());
  useEffect(() => {
    const on = () => {
      setH(currentHash());
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', on);
    addEventListener(ROUTE_EVENT, on);
    return () => {
      removeEventListener('hashchange', on);
      removeEventListener(ROUTE_EVENT, on);
    };
  }, []);
  const parts = h.replace(/^#\/?/, '').split('/').filter(Boolean);
  return parts.length ? parts : ['inicio'];
}
export function go(path: string) {
  const h = '#/' + path.replace(/^\//, '');
  if (IS_PREVIEW) {
    memRoute = h;
    dispatchEvent(new Event(ROUTE_EVENT));
    scrollTo(0, 0);
  } else location.hash = h;
}

export function TopBar(p: { title: string; back?: string | boolean; right?: ComponentChildren }) {
  return (
    <div class="topbar">
      <div style={{ minWidth: 0 }}>
        {p.back && (
          <button class="back" onClick={() => (typeof p.back === 'string' ? go(p.back) : IS_PREVIEW ? go('inicio') : history.back())}>
            <Icon.back />
            Atrás
          </button>
        )}
        <h1>{p.title}</h1>
      </div>
      {p.right}
    </div>
  );
}

export function Section(p: { title: string; action?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <>
      <div class="section">
        <h2>{p.title}</h2>
        {p.action}
      </div>
      {p.children}
    </>
  );
}

// ---------- hoja modal ----------
export function Sheet(p: { title: string; closeLabel?: string; onClose: () => void; action?: { label: string; onClick: () => void; disabled?: boolean }; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const act = async () => {
    if (!p.action || p.action.disabled || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try { await p.action.onClick(); }
    catch (e) { toast((e as Error).message || 'No se pudo completar la operación'); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const close = () => { if (!inFlight.current) p.onClose(); };
  useLayoutEffect(() => {
    dismissToast();
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const priorOverflow = document.body.style.overflow;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key !== 'Tab' || !ref.current) return;
      const items = ref.current.querySelectorAll<HTMLElement>('button:enabled, input:enabled, select:enabled, textarea:enabled, a[href]');
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (document.activeElement === ref.current || !ref.current.contains(document.activeElement)
          || document.activeElement === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      removeEventListener('keydown', onKey);
      document.body.style.overflow = priorOverflow;
      prev?.focus?.();
    };
  }, []);
  return (
    <>
      <div class="scrim" onClick={close} />
      <div class="sheet" role="dialog" aria-modal="true" aria-label={p.title} tabIndex={-1} ref={ref}>
        <div class="grab" />
        <header>
          <button onClick={close} disabled={busy}>{p.closeLabel ?? 'Cancelar'}</button>
          <h3>{p.title}</h3>
          {p.action ? (
            <button class="sheet-action" onClick={act} disabled={busy || p.action.disabled} style={{ fontWeight: 650 }}>
              {p.action.label}
            </button>
          ) : (
            <span style={{ minWidth: 60 }} />
          )}
        </header>
        <div class="body">{p.children}</div>
      </div>
    </>
  );
}

// ---------- controles ----------
export function Seg<T extends string>(p: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  return (
    <div class="seg" role="group" aria-label={p.label}>
      {p.options.map(([v, l]) => (
        <button type="button" aria-pressed={p.value === v} onClick={() => p.onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function Field(p: { label: string; hint?: string; children: ComponentChildren }) {
  return (
    <label class="field">
      <span>{p.label}</span>
      {p.children}
      {p.hint && <div class="hint">{p.hint}</div>}
    </label>
  );
}

export function Text(p: JSX.InputHTMLAttributes<HTMLInputElement> & { onValue: (v: string) => void }) {
  const { onValue, ...rest } = p;
  return <input class="input" {...rest} onInput={(e) => onValue((e.target as HTMLInputElement).value)} />;
}

export function Toggle(p: { label: string; sub?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label class="toggle">
      <div>
        <div>{p.label}</div>
        {p.sub && <div class="muted" style={{ fontSize: 13, marginTop: 2 }}>{p.sub}</div>}
      </div>
      <span class="switch">
        <input type="checkbox" role="switch" checked={p.checked} onChange={(e) => p.onChange((e.target as HTMLInputElement).checked)} aria-label={p.label} />
        <span />
      </span>
    </label>
  );
}

export function Empty(p: { title: string; text?: string; action?: ComponentChildren; glyph?: string }) {
  return (
    <div class="empty">
      <div class="glyph" aria-hidden="true">{p.glyph ?? <Glyph name="book" size={27} />}</div>
      <div class="t">{p.title}</div>
      {p.text && <div>{p.text}</div>}
      {p.action && <div style={{ marginTop: 16 }}>{p.action}</div>}
    </div>
  );
}

export function Bar(p: { label?: string; value: number; max: number; tone?: 'pos' | 'neg' | 'warn' | 'accent' }) {
  const pct = p.max > 0 ? Math.max(0, Math.min(100, (p.value / p.max) * 100)) : 0;
  const color = p.tone === 'neg' ? 'var(--neg)' : p.tone === 'warn' ? 'var(--warn)' : p.tone === 'pos' ? 'var(--pos)' : 'var(--accent)';
  return (
    <div class="bar-track" role="progressbar" aria-label={p.label ?? 'Avance'} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div class="bar-fill" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

// ---------- avisos ----------
type ToastMsg = { text: string; undo?: () => void | Promise<void>; id: number; sensitive: boolean };
let pushToast: (t: ToastMsg) => void = () => {};
let toastId = 0;
let dismissToast = () => {};
export function toast(text: string, undo?: ToastMsg['undo'], sensitive = false) {
  pushToast({ text, sensitive, id: ++toastId, ...(undo ? { undo } : {}) });
}
export function Toaster() {
  const [t, setT] = useState<ToastMsg | null>(null);
  useEffect(() => {
    dismissToast = () => setT(null);
    pushToast = (m) => {
      setT(m);
      setTimeout(() => setT((cur) => (cur?.id === m.id ? null : cur)), m.undo ? 5000 : 2600);
    };
    return () => { dismissToast = () => {}; pushToast = () => {}; };
  }, []);
  if (!t) return null;
  return (
    <div class="toast" role="status">
      <span>{t.sensitive && store.ds.settings.hideAmounts ? 'Movimiento guardado' : t.text}</span>
      {t.undo && (
        <button
          onClick={() => {
            setT(null);
            void attempt(async () => t.undo!());
          }}
        >
          Deshacer
        </button>
      )}
    </div>
  );
}

/** Ejecuta una acción async y muestra el error de forma legible. */
export async function attempt(fn: () => Promise<unknown>, ok?: string): Promise<boolean> {
  try {
    await fn();
    if (ok) toast(ok);
    return true;
  } catch (e) {
    toast((e as Error).message || 'Algo salió mal');
    return false;
  }
}

/** Confirmación. En la vista previa embebida confirm() está bloqueado y los datos son ficticios. */
export function ask(message: string): boolean {
  if (IS_PREVIEW) return true;
  try {
    return window.confirm(message);
  } catch {
    return false;
  }
}

export function haptic() {
  // iOS Safari no expone vibración; en otros navegadores, un toque sutil.
  (navigator as Navigator & { vibrate?: (n: number) => void }).vibrate?.(8);
}
