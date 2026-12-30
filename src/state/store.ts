import { useEffect, useState } from 'preact/hooks';
import { initialAccounts } from '../domain/defaults';
import { today } from '../domain/dates';
import { ensureSystemAccounts, LedgerError, uid } from '../domain/ledger';
import { checkIntegrity } from '../domain/integrity';
import { impliedPrice } from '../domain/money';
import { budgetConflict } from '../domain/budgets';
import { materialize, skip } from '../domain/recurring';
import { demoDataSet } from '../domain/seed';
import {
  type Account,
  type Budget,
  type DataSet,
  emptyDataSet,
  type FxRate,
  type Goal,
  type Holding,
  type InstallmentPlan,
  type PriceQuote,
  type Recurring,
  type Settings,
  STORE_NAMES,
  type StoreName,
  type Transaction,
} from '../domain/types';
import { type Changes, isAutoSnapshot, openStorage, requestPersistence, type Storage } from '../storage/db';

type Listener = () => void;

export interface Status {
  ready: boolean;
  storageKind: 'indexeddb' | 'memory' | null;
  persisted: boolean | null;
  usage?: number;
  quota?: number;
  error?: string;
  snapshotWarning?: string;
}

/**
 * Fuente única de verdad en memoria, respaldada por IndexedDB.
 * Toda mutación se valida, se escribe en disco de forma atómica y solo después
 * se refleja en memoria: si la escritura falla, la UI no muestra datos que no existen.
 */
export class AppStore {
  ds: DataSet = emptyDataSet();
  status: Status = { ready: false, storageKind: null, persisted: null };
  private storage: Storage | null = null;
  private listeners = new Set<Listener>();
  private queue: Promise<unknown> = Promise.resolve();

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  /** Se incrementa en cada cambio; permite detectar cambios ocurridos antes de suscribirse. */
  version = 0;
  private emit() {
    this.version++;
    for (const l of this.listeners) l();
  }

  async init(storage?: Storage): Promise<void> {
    try {
      this.storage = storage ?? (await openStorage());
      let ds = await this.storage.loadAll();
      if (!ds.accounts.length) {
        if (STORE_NAMES.some(name => ds[name].length)) throw new LedgerError('Faltan las cuentas de la base local. No se reemplazaron los registros.');
        ds = { ...emptyDataSet(), accounts: initialAccounts(), settings: ds.settings };
        await this.storage.replaceAll(ds);
      } else {
        const ensured = ensureSystemAccounts(ds.accounts);
        const extra = ensured.filter((a) => !ds.accounts.some((x) => x.id === a.id));
        if (extra.length) {
          await this.storage.commit({ put: { accounts: extra } });
          ds.accounts = ensured;
        }
      }
      this.ds = ds;
      this.status = { ...this.status, ready: true, storageKind: this.storage.kind };
      this.emit();
      void this.run(() => this.dailySnapshot()).catch(() => {
        this.status.snapshotWarning = 'No se pudo guardar la instantánea diaria. Exporta un respaldo en Ajustes.';
        this.emit();
      });
      void requestPersistence().then((p) => {
        this.status = { ...this.status, ...p };
        this.emit();
      });
    } catch (e) {
      this.status = { ...this.status, ready: true, error: (e as Error).message };
      this.emit();
    }
  }

  private async dailySnapshot() {
    if (!this.storage || !this.ds.transactions.length) return;
    const list = await this.storage.listSnapshots();
    // el id es UTC: se compara la fecha LOCAL de la última instantánea automática
    const lastAuto = list.find((s) => isAutoSnapshot(s.reason));
    const last = lastAuto ? today(new Date(lastAuto.id)) : null;
    if (last !== today()) await this.storage.saveSnapshot(this.ds, 'Automático diario');
  }

  /** Serializa las escrituras para que dos toques rápidos no se pisen. */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(fn, fn);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** Espera las escrituras ya solicitadas, incluidas las instantáneas. */
  async whenIdle() {
    await this.queue;
  }

  private nextDs(c: Changes): DataSet {
    const next: DataSet = { ...this.ds };
    for (const n of STORE_NAMES) {
      const puts = c.put?.[n] as { id: string }[] | undefined;
      const dels = c.del?.[n];
      if (!puts?.length && !dels?.length) continue;
      if (puts?.some(row => dels?.includes(row.id))) throw new LedgerError('No se puede eliminar y guardar el mismo registro a la vez');
      const map = new Map((this.ds[n] as { id: string }[]).map((r) => [r.id, r]));
      for (const id of dels ?? []) map.delete(id);
      for (const r of puts ?? []) map.set(r.id, r);
      (next as unknown as Record<StoreName, unknown>)[n] = [...map.values()];
    }
    if (c.settings) next.settings = c.settings;
    return next;
  }

  /** Construye los cambios con el estado vigente al llegar al frente de la cola. */
  private change(build: (ds: DataSet) => Changes, reason?: string) {
    return this.run(async () => {
      if (!this.storage) throw new Error('Almacenamiento no disponible');
      const c = build(this.ds);
      const next = this.nextDs(c);
      const error = checkIntegrity(next).find(i => i.level === 'error');
      if (error) throw new LedgerError(error.message);
      const deleting = Object.values(c.del ?? {}).some(ids => ids.length);
      const incoming = new Set(c.put?.transactions?.map(t => t.id));
      const editing = incoming.size > 0 && this.ds.transactions.some(x => incoming.has(x.id));
      if (reason || deleting || editing) {
        const action = reason ?? (deleting ? 'eliminar registros' : 'editar movimiento');
        await this.storage.saveSnapshot(this.ds, 'Antes de: ' + action);
      }
      await this.storage.commit(c);
      this.ds = next;
      this.emit();
    });
  }

  apply(c: Changes) {
    return this.change(() => c);
  }

  importTransactions(transactions: Transaction[]) {
    return this.change(() => ({ put: { transactions } }), 'importar CSV');
  }

  // ---------- operaciones de alto nivel ----------

  addTransaction(tx: Transaction, extra: { plan?: InstallmentPlan } = {}) {
    const put: Changes['put'] = { transactions: [tx] };
    if (extra.plan) put.installmentPlans = [extra.plan];
    return this.apply({ put });
  }

  /** La primera cotización estimada pertenece a la misma escritura que su operación. */
  recordTrade(tx: Transaction) {
    return this.change(ds => {
      const instrument = tx.postings.find(p => p.holdingId);
      const payment = tx.postings.find(p => !p.holdingId);
      if (!instrument?.holdingId || !instrument.quantity || !payment || !['investment_buy', 'investment_sell'].includes(tx.kind))
        throw new LedgerError('Operación de inversión inválida');
      const put: Changes['put'] = { transactions: [tx] };
      if (!ds.prices.some(x => x.holdingId === instrument.holdingId)) {
        const price = impliedPrice(Math.abs(payment.amount), Math.abs(instrument.quantity), instrument.currency);
        if (price > 0n) put.prices = [{
          id: uid('q_'), holdingId: instrument.holdingId, date: tx.date, priceE8: price.toString(),
          source: 'estimate', note: 'Implícito en la primera operación (incluye comisiones)',
        }];
      }
      return { put };
    });
  }

  updateTransaction(tx: Transaction) {
    const updated: Transaction = { ...tx, updatedAt: new Date().toISOString() };
    return this.apply({ put: { transactions: [updated] } });
  }

  deleteTransaction(id: string) {
    return this.change(ds => {
      const plans = ds.installmentPlans.filter(p => p.txId === id).map(p => p.id);
      return { del: { transactions: [id], installmentPlans: plans } };
    });
  }

  saveAccount(a: Account) {
    return this.apply({ put: { accounts: [a] } });
  }

  /** Borra una cuenta solo si no tiene movimientos; si los tiene, debe archivarse. */
  deleteAccount(id: string) {
    return this.change(ds => {
      const account = ds.accounts.find(a => a.id === id);
      if (account?.system) throw new LedgerError('Las cuentas del sistema no se pueden borrar');
      if (ds.transactions.some(t => t.postings.some(p => p.accountId === id)))
        throw new LedgerError('Tiene movimientos. Puedes archivarla para conservar su historial.');
      if (ds.goals.some(g => g.accountIds.includes(id)) || ds.recurring.some(r => r.template.postings.some(p => p.accountId === id)))
        throw new LedgerError('Desvincula esta cuenta de sus metas o recurrentes antes de eliminarla.');
      const children = ds.accounts.filter(a => a.parentId === id).map(a => ({ ...a, parentId: undefined }));
      const holdings = new Set(ds.holdings.filter(h => h.accountId === id).map(h => h.id));
      return {
        put: { accounts: children },
        del: {
          accounts: [id],
          budgets: ds.budgets.filter(b => b.categoryId === id).map(b => b.id),
          holdings: [...holdings],
          prices: ds.prices.filter(p => holdings.has(p.holdingId)).map(p => p.id),
        },
        ...(ds.settings.defaultAccountId === id ? { settings: { ...ds.settings, defaultAccountId: undefined } } : {}),
      };
    });
  }

  saveHolding(h: Holding) {
    return this.apply({ put: { holdings: [h] } });
  }
  addPrice(p: PriceQuote) {
    return this.change(ds => {
      const ids = ds.prices.filter(x => x.holdingId === p.holdingId && x.date === p.date && x.id !== p.id).map(x => x.id);
      return { put: { prices: [p] }, del: { prices: ids } };
    });
  }
  addFx(r: FxRate) {
    return this.change(ds => {
      const ids = ds.fxRates.filter(x => x.currency === r.currency && x.date === r.date && x.id !== r.id).map(x => x.id);
      return { put: { fxRates: [r] }, del: { fxRates: ids } };
    });
  }
  saveBudget(b: Budget) {
    const clash = budgetConflict(this.ds, b.categoryId, b.id);
    if (clash) return Promise.reject(new LedgerError(`Ya hay un presupuesto en "${clash.name}", que contiene o está contenido en esta categoría`));
    const dup = this.ds.budgets.find((x) => x.id !== b.id && x.categoryId === b.categoryId && (x.month ?? '') === (b.month ?? ''));
    if (dup) return Promise.reject(new LedgerError('Esa categoría ya tiene presupuesto para ese periodo'));
    return this.apply({ put: { budgets: [b] } });
  }
  deleteBudget(id: string) {
    return this.apply({ del: { budgets: [id] } });
  }
  saveGoal(g: Goal) {
    return this.apply({ put: { goals: [g] } });
  }
  deleteGoal(id: string) {
    return this.apply({ del: { goals: [id] } });
  }
  saveRecurring(r: Recurring) {
    return this.apply({ put: { recurring: [r] } });
  }
  deleteRecurring(id: string) {
    return this.apply({ del: { recurring: [id] } });
  }
  registerRecurring(r: Recurring, date: string) {
    return this.change(ds => {
      const current = ds.recurring.find(x => x.id === r.id);
      if (!current?.active || current.nextDate !== date) throw new LedgerError('Esta ocurrencia ya no está pendiente');
      const { tx, next } = materialize(current, date);
      return { put: { transactions: [tx], recurring: [next] } };
    });
  }
  skipRecurring(r: Recurring) {
    return this.change(ds => {
      const current = ds.recurring.find(x => x.id === r.id);
      if (!current || current.nextDate !== r.nextDate) throw new LedgerError('Esta ocurrencia ya se procesó');
      return { put: { recurring: [skip(current)] } };
    });
  }
  saveSettings(s: Partial<Settings>) {
    return this.change(ds => ({ settings: { ...ds.settings, ...s } }));
  }

  /** Reemplaza todo (importación, datos de ejemplo, borrado). Guarda antes una instantánea. */
  replaceAll(ds: DataSet, reason: string) {
    return this.run(async () => {
      if (!this.storage) throw new Error('Almacenamiento no disponible');
      const errors = checkIntegrity(ds).filter((i) => i.level === 'error');
      if (errors.length) throw new LedgerError(errors[0]!.message);
      await this.storage.saveSnapshot(this.ds, `Antes de: ${reason}`);
      const { lockEnabled, lockHash, lockSalt } = this.ds.settings;
      const settings = { ...ds.settings, lockEnabled, lockHash, lockSalt };
      const next = { ...ds, accounts: ensureSystemAccounts(ds.accounts), settings };
      await this.storage.replaceAll(next);
      this.ds = next;
      this.emit();
    });
  }

  loadDemo() {
    return this.replaceAll(demoDataSet(today()), 'cargar datos de ejemplo');
  }

  resetAll() {
    return this.replaceAll({ ...emptyDataSet(), accounts: initialAccounts(), settings: { ...this.ds.settings, onboarded: false } }, 'borrar todo');
  }

  listSnapshots() {
    return this.storage?.listSnapshots() ?? Promise.resolve([]);
  }
  async restoreSnapshot(id: string) {
    const s = await this.storage?.getSnapshot(id);
    if (!s) throw new Error('Instantánea no encontrada');
    await this.replaceAll(s.data, 'restaurar instantánea');
  }
  snapshotNow(reason: string) {
    return this.run(async () => {
      if (!this.storage) throw new Error('Almacenamiento no disponible');
      await this.storage.saveSnapshot(this.ds, reason);
    });
  }
}

export const store = new AppStore();

/** Re-render ante cualquier cambio del store. */
export function useStore(): AppStore {
  const [, setTick] = useState(0);
  const seen = store.version;
  useEffect(() => {
    const unsub = store.subscribe(() => setTick((t) => t + 1));
    // si el store cambió entre el render y la suscripción (p. ej. init muy rápido), re-render
    if (store.version !== seen) setTick((t) => t + 1);
    return unsub;
  }, []);
  return store;
}
