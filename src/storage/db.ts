/**
 * Persistencia local en IndexedDB. Una base, un object store por entidad, escrituras
 * atómicas multi-store (una transacción IDB por cambio lógico) y migraciones versionadas.
 * El almacenamiento temporal se reserva para la vista previa y las pruebas.
 */
import { type DataSet, defaultSettings, emptyDataSet, type Settings, STORE_NAMES, type StoreName } from '../domain/types';

import { storageName } from './namespace';

export const DB_NAME = storageName;
/** Versión del esquema IndexedDB. Cada incremento necesita una entrada en MIGRATIONS. */
export const DB_VERSION = 1;

type Migration = (db: IDBDatabase, tx: IDBTransaction) => void;

const MIGRATIONS: Record<number, Migration> = {
  1: (db) => {
    for (const name of STORE_NAMES) db.createObjectStore(name, { keyPath: 'id' });
    db.createObjectStore('settings', { keyPath: 'id' });
    // respaldos internos de recuperación (instantáneas completas)
    db.createObjectStore('snapshots', { keyPath: 'id' });
  },
};

export interface Changes {
  put?: { [K in StoreName]?: DataSet[K] };
  del?: Partial<Record<StoreName, string[]>>;
  settings?: Settings;
}

export interface Snapshot {
  id: string; // ISO timestamp
  reason: string;
  data: Omit<DataSet, 'settings'> & { settings: Settings };
}

export function isAutoSnapshot(reason: string): boolean {
  return reason.startsWith('Automático');
}

export interface Storage {
  kind: 'indexeddb' | 'memory';
  loadAll(): Promise<DataSet>;
  commit(c: Changes): Promise<void>;
  replaceAll(ds: DataSet): Promise<void>;
  saveSnapshot(ds: DataSet, reason: string, keep?: number): Promise<void>;
  listSnapshots(): Promise<{ id: string; reason: string; counts: number }[]>;
  getSnapshot(id: string): Promise<Snapshot | null>;
}

/** Copia profunda. structuredClone existe desde iOS 15.4; los datos son JSON puro, así que hay respaldo. */
export function clone<T>(v: T): T {
  return typeof structuredClone === 'function' ? structuredClone(v) : (JSON.parse(JSON.stringify(v)) as T);
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error ?? new Error('Error de escritura'));
    tx.onabort = () => rej(tx.error ?? new Error('Escritura cancelada'));
  });
}

export function openIdb(factory: IDBFactory = indexedDB, name = DB_NAME): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = factory.open(name, DB_VERSION);
    r.onupgradeneeded = (ev) => {
      const db = r.result;
      const tx = r.transaction!;
      for (let v = ev.oldVersion + 1; v <= DB_VERSION; v++) MIGRATIONS[v]?.(db, tx);
    };
    r.onsuccess = () => {
      const db = r.result;
      // si otra pestaña actualiza el esquema, cerramos para no bloquearla
      db.onversionchange = () => db.close();
      res(db);
    };
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('La base de datos está abierta en otra ventana con una versión anterior'));
  });
}

/** Incluso con reloj de baja resolución, cada punto de retorno conserva un id ISO único. */
function nextSnapshotId(last?: string) {
  return new Date(Math.max(Date.now(), last ? Date.parse(last) + 1 : 0)).toISOString();
}

export function idbStorage(db: IDBDatabase): Storage {
  return {
    kind: 'indexeddb',
    async loadAll() {
      const tx = db.transaction([...STORE_NAMES, 'settings'], 'readonly');
      const ds = emptyDataSet();
      const jobs = STORE_NAMES.map(async (n) => {
        (ds as unknown as Record<string, unknown>)[n] = await req(tx.objectStore(n).getAll());
      });
      const s = req(tx.objectStore('settings').get('settings')).then((v) => {
        ds.settings = { ...defaultSettings(), ...(v as Settings | undefined) };
      });
      await Promise.all([...jobs, s]);
      return ds;
    },
    async commit(c) {
      const stores = new Set<string>();
      for (const k of Object.keys(c.put ?? {})) stores.add(k);
      for (const k of Object.keys(c.del ?? {})) stores.add(k);
      if (c.settings) stores.add('settings');
      if (!stores.size) return;
      const tx = db.transaction([...stores], 'readwrite');
      const finished = done(tx);
      try {
        for (const [k, rows] of Object.entries(c.put ?? {})) for (const r of rows ?? []) tx.objectStore(k).put(r);
        for (const [k, ids] of Object.entries(c.del ?? {})) for (const id of ids ?? []) tx.objectStore(k).delete(id);
        if (c.settings) tx.objectStore('settings').put(c.settings);
      } catch (e) {
        // un error síncrono (p. ej. registro inválido) no aborta solo: si no abortamos,
        // las escrituras ya encoladas se confirmarían y el cambio quedaría a medias.
        tx.abort();
        await finished.catch(() => undefined);
        throw e;
      }
      await finished;
    },
    async replaceAll(ds) {
      const tx = db.transaction([...STORE_NAMES, 'settings'], 'readwrite');
      const finished = done(tx);
      try {
        for (const n of STORE_NAMES) {
          const st = tx.objectStore(n);
          st.clear();
          for (const r of ds[n]) st.put(r);
        }
        tx.objectStore('settings').put(ds.settings);
      } catch (e) {
        tx.abort();
        await finished.catch(() => undefined);
        throw e;
      }
      await finished;
    },
    async saveSnapshot(ds, reason, keep = 12) {
      const tx = db.transaction(['snapshots'], 'readwrite');
      const st = tx.objectStore('snapshots');
      const finished = done(tx);
      try {
        const all = (await req(st.getAll())) as Snapshot[];
        const id = nextSnapshotId(all.at(-1)?.id);
        st.add({ id, reason, data: ds } satisfies Snapshot);
        // Cada grupo rota por separado para conservar los puntos protectores.
        const same = all.filter(s => isAutoSnapshot(s.reason) === isAutoSnapshot(reason));
        for (const old of same.slice(0, Math.max(0, same.length + 1 - keep))) st.delete(old.id);
      } catch (e) {
        tx.abort();
        await finished.catch(() => undefined);
        throw e;
      }
      await finished;
    },
    async listSnapshots() {
      const tx = db.transaction(['snapshots'], 'readonly');
      const all = (await req(tx.objectStore('snapshots').getAll())) as Snapshot[];
      return all
        .map((s) => ({ id: s.id, reason: s.reason, counts: s.data.transactions.length }))
        .sort((a, b) => b.id.localeCompare(a.id));
    },
    async getSnapshot(id) {
      const tx = db.transaction(['snapshots'], 'readonly');
      return ((await req(tx.objectStore('snapshots').get(id))) as Snapshot | undefined) ?? null;
    },
  };
}

export function memoryStorage(): Storage {
  let ds = emptyDataSet();
  let snaps: Snapshot[] = [];
  return {
    kind: 'memory',
    async loadAll() {
      return clone(ds);
    },
    async commit(c) {
      for (const [k, rows] of Object.entries(c.put ?? {})) {
        const list = ds[k as StoreName] as { id: string }[];
        for (const r of rows ?? []) {
          const i = list.findIndex((x) => x.id === r.id);
          if (i >= 0) list[i] = clone(r);
          else list.push(clone(r));
        }
      }
      for (const [k, ids] of Object.entries(c.del ?? {})) {
        (ds as unknown as Record<string, { id: string }[]>)[k] = (ds[k as StoreName] as { id: string }[]).filter((x) => !(ids ?? []).includes(x.id));
      }
      if (c.settings) ds.settings = clone(c.settings);
    },
    async replaceAll(next) {
      ds = clone(next);
    },
    async saveSnapshot(d, reason, keep = 12) {
      snaps.push({ id: nextSnapshotId(snaps.at(-1)?.id), reason, data: clone(d) });
      const auto = isAutoSnapshot(reason);
      const same = snaps.filter((s) => isAutoSnapshot(s.reason) === auto);
      const drop = new Set(same.slice(0, Math.max(0, same.length - keep)).map((s) => s.id));
      snaps = snaps.filter((s) => !drop.has(s.id));
    },
    async listSnapshots() {
      return snaps.map((s) => ({ id: s.id, reason: s.reason, counts: s.data.transactions.length })).reverse();
    },
    async getSnapshot(id) {
      return snaps.find((s) => s.id === id) ?? null;
    },
  };
}

export async function openStorage(): Promise<Storage> {
  if (typeof indexedDB === 'undefined') throw new Error('Este navegador no permite guardar datos de forma permanente.');
  return idbStorage(await openIdb());
}

/** Pide almacenamiento persistente (en iOS se concede sobre todo a apps en pantalla de inicio). */
export async function requestPersistence(): Promise<{ persisted: boolean | null; usage?: number; quota?: number }> {
  const sm = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!sm?.persist) return { persisted: null };
  let persisted = (await sm.persisted?.()) ?? false;
  if (!persisted) persisted = await sm.persist().catch(() => false);
  const est = await sm.estimate?.().catch(() => undefined);
  const out: { persisted: boolean | null; usage?: number; quota?: number } = { persisted };
  if (est?.usage !== undefined) out.usage = est.usage;
  if (est?.quota !== undefined) out.quota = est.quota;
  return out;
}
