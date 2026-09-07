/**
 * Shared in-memory `Storage` stub for tests.
 *
 * This project's jsdom + Node combination ships no working
 * `window.localStorage` (jsdom now defers to Node's native Web Storage, which
 * is gated behind a flag this repo doesn't pass) — install this stub so code
 * under test that reads/writes `window.localStorage` actually persists
 * instead of silently no-op'ing.
 */
export function installLocalStorageStub(): Storage {
  const store = new Map<string, string>();
  const stub: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, 'localStorage', { value: stub, configurable: true });
  return stub;
}
