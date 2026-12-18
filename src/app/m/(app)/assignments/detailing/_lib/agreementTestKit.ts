/**
 * Test-only helpers for the phone agreement screen: a view payload and an
 * in-memory Cache Storage (jsdom has none).
 */
import type { AgreementSigningView } from './agreementTypes';

export function agreementView(over: Partial<AgreementSigningView> = {}): AgreementSigningView {
  return {
    signingId: 's1',
    status: 'awaiting',
    stampStatus: null,
    signerName: null,
    signedUrl: null,
    originalSha256: 'a'.repeat(64),
    pageCount: 2,
    signPage: 2,
    box: { x: 50, y: 100, w: 200, h: 80 },
    pageWidth: 595,
    pageHeight: 842,
    pageImageUrls: [
      '/api/mobile/assignments/7/agreement-signing/pages/1?v=s1',
      '/api/mobile/assignments/7/agreement-signing/pages/2?v=s1',
    ],
    prefill: { name: 'Lim Ah Seng', emails: ['lim@example.com'] },
    canSign: true,
    ...over,
  };
}

export interface FakeCaches {
  store: Map<string, Map<string, Response>>;
  install: () => void;
  uninstall: () => void;
}

/** A minimal `caches` global: open / match / put / keys / delete, keyed by absolute URL. */
export function fakeCaches(): FakeCaches {
  const store = new Map<string, Map<string, Response>>();
  const abs = (u: string | Request) => new URL(typeof u === 'string' ? u : u.url, location.origin).href;
  const api = {
    open: async (name: string) => {
      const bucket = store.get(name) ?? new Map<string, Response>();
      store.set(name, bucket);
      return {
        match: async (u: string | Request) => bucket.get(abs(u))?.clone(),
        put: async (u: string | Request, r: Response) => {
          bucket.set(abs(u), r);
        },
        keys: async () => [...bucket.keys()].map((url) => ({ url }) as Request),
        delete: async (u: string | Request) => bucket.delete(abs(u)),
      };
    },
    delete: async (name: string) => store.delete(name),
  };
  return {
    store,
    install: () => {
      (globalThis as { caches?: unknown }).caches = api;
    },
    uninstall: () => {
      delete (globalThis as { caches?: unknown }).caches;
    },
  };
}
