/**
 * Ask the browser to treat this origin's storage as persistent (Module G).
 *
 * Without it, Chrome on Android may evict IndexedDB — including queued
 * offline submissions and their photo blobs — when the device runs low on
 * space. Installed PWAs / engaged sites are granted persistence silently;
 * otherwise the browser may decline, which is fine: the call is advisory.
 *
 * @returns true when storage is (now) persistent.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const storage = navigator.storage;
  if (!storage || typeof storage.persist !== 'function' || typeof storage.persisted !== 'function') {
    return false;
  }
  try {
    if (await storage.persisted()) return true;
    return await storage.persist();
  } catch (err) {
    console.warn('[offline] storage.persist() failed', err);
    return false;
  }
}
