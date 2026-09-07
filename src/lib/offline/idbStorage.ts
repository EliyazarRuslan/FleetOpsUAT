/**
 * Minimal async key/value store on IndexedDB (Module G — offline phase 1).
 *
 * Backs the persisted React Query cache for the mobile PWA. Kept in its OWN
 * database (`fleetops-query-cache`) so it never has to share a schema version
 * with the offline write queue (`fleetops-offline` in ./queue.ts).
 *
 * Shape matches TanStack's `AsyncStorage` contract so it can be handed straight
 * to `createAsyncStoragePersister({ storage })`. No React dependency.
 */

const DB_NAME = 'fleetops-query-cache';
const DB_VERSION = 1;
const STORE = 'kv';

export interface AsyncKeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

let dbPromise: Promise<IDBDatabase> | null = null;

/** Opens (and lazily caches) the connection. Rejects when `indexedDB` is unavailable (SSR, locked-down browsers). */
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open query cache DB'));
  });

  // Let a later call retry instead of caching the rejection forever.
  dbPromise.catch(() => {
    dbPromise = null;
  });

  return dbPromise;
}

function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function runWrite(fn: (store: IDBObjectStore) => void): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
      }),
  );
}

export const idbStorage: AsyncKeyValueStorage = {
  async getItem(key) {
    try {
      const db = await openDb();
      const value = await promisifyRequest(db.transaction(STORE, 'readonly').objectStore(STORE).get(key));
      return typeof value === 'string' ? value : null;
    } catch (err) {
      // No IndexedDB (SSR / private mode) or a broken DB → behave like an empty cache, but say so.
      console.warn('[query cache] read failed, treating as empty', err);
      return null;
    }
  },

  async setItem(key, value) {
    try {
      await runWrite((store) => {
        store.put(value, key);
      });
    } catch (err) {
      console.error('[query cache] failed to persist', err);
    }
  },

  async removeItem(key) {
    try {
      await runWrite((store) => {
        store.delete(key);
      });
    } catch (err) {
      console.error('[query cache] failed to remove', err);
    }
  },
};
