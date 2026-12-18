/**
 * Cache Storage bucket for rental-agreement page images kept on the phone for
 * signing offline (filled by the sign screen's prefetchSigning.ts; kept across
 * service-worker updates — public/sw.js KNOWN_CACHES). Customer documents:
 * dropped on sign-out and when another user signs in.
 */
export const AGREEMENT_PAGES_CACHE = 'agreement-pages-v1';

/** Forget every stored agreement page. Never throws. */
export async function clearAgreementPages(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    await caches.delete(AGREEMENT_PAGES_CACHE);
  } catch (err) {
    console.error('[agreement-signing] could not clear stored pages', err);
  }
}
