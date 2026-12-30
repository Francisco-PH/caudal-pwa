import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { idbStorage, memoryStorage, openIdb } from '../src/storage/db';
import { storageNameFor } from '../src/storage/namespace';
import { demoDataSet } from '../src/domain/seed';
import { netWorthAt } from '../src/domain/reports';

const AS_OF = '2026-12-29';

describe('persistencia IndexedDB', () => {
  it('mantiene los nombres existentes y distingue solo la ruta de la nueva PWA', () => {
    for (const path of ['/', '/index.html', '/caudal/', '/caudal/index.html', '/caudal-pwa-otra/']) {
      expect(storageNameFor(path)).toBe('caudal');
    }
    for (const path of ['/caudal-pwa', '/caudal-pwa/', '/caudal-pwa/index.html']) {
      expect(storageNameFor(path)).toBe('caudal-pwa');
    }
  });

  it('abrir y sustituir el libro nuevo deja intacto el de la instalación original', async () => {
    const factory = new IDBFactory();
    const original = await openIdb(factory, storageNameFor('/caudal/'));
    const copy = await openIdb(factory, storageNameFor('/caudal-pwa/'));
    const ds = demoDataSet(AS_OF);
    await idbStorage(original).replaceAll(ds);
    expect((await idbStorage(copy).loadAll()).transactions).toHaveLength(0);
    await idbStorage(copy).replaceAll({ ...ds, accounts: ds.accounts.map(a => ({ ...a, name: 'Copia' })) });
    expect((await idbStorage(original).loadAll()).accounts).toEqual(
      expect.arrayContaining(ds.accounts),
    );
    original.close();
    copy.close();
  });

  it('sobrevive a cerrar y reabrir la base (equivale a cerrar la app)', async () => {
    const factory = new IDBFactory();
    const ds = demoDataSet(AS_OF);
    const db1 = await openIdb(factory, 'test1');
    await idbStorage(db1).replaceAll(ds);
    db1.close();
    const db2 = await openIdb(factory, 'test1');
    const loaded = await idbStorage(db2).loadAll();
    expect(loaded.transactions.length).toBe(ds.transactions.length);
    expect(netWorthAt(loaded, AS_OF).netWorth).toBe(netWorthAt(ds, AS_OF).netWorth);
    expect(loaded.settings.onboarded).toBe(true);
  });

  it('commit es atómico: un error deja todo como estaba', async () => {
    const factory = new IDBFactory();
    const db = await openIdb(factory, 'test2');
    const st = idbStorage(db);
    const ds = demoDataSet(AS_OF);
    await st.replaceAll(ds);
    const tx = ds.transactions[0]!;
    await expect(
      st.commit({
        put: {
          transactions: [{ ...tx, id: 'nuevo' }],
          // registro sin keyPath: provoca error y aborta toda la transacción
          budgets: [{} as never],
        },
      }),
    ).rejects.toBeTruthy();
    const after = await st.loadAll();
    expect(after.transactions.some((t) => t.id === 'nuevo')).toBe(false);
  });

  it('elimina y conserva instantáneas de recuperación limitadas', async () => {
    const factory = new IDBFactory();
    const db = await openIdb(factory, 'test3');
    const st = idbStorage(db);
    const ds = demoDataSet(AS_OF);
    await st.replaceAll(ds);
    await st.commit({ del: { transactions: [ds.transactions[0]!.id] } });
    expect((await st.loadAll()).transactions.length).toBe(ds.transactions.length - 1);
    for (let i = 0; i < 5; i++) {
      await st.saveSnapshot(ds, `r${i}`, 3);
      await new Promise((r) => setTimeout(r, 2));
    }
    const list = await st.listSnapshots();
    expect(list.map((s) => s.reason)).toEqual(['r4', 'r3', 'r2']);
    const snap = await st.getSnapshot(list[0]!.id);
    expect(snap!.data.transactions.length).toBe(ds.transactions.length);
  });

  it('almacenamiento en memoria de respaldo funciona igual', async () => {
    const st = memoryStorage();
    const ds = demoDataSet(AS_OF);
    await st.replaceAll(ds);
    await st.commit({ put: { goals: [{ ...ds.goals[0]!, name: 'Cambio' }] } });
    expect((await st.loadAll()).goals.find((g) => g.id === ds.goals[0]!.id)!.name).toBe('Cambio');
  });
});
