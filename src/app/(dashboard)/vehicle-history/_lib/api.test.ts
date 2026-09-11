import { afterEach, expect, it, vi } from 'vitest';
import { downloadHistoryWorkbook } from './api';
afterEach(() => vi.unstubAllGlobals());
it('includes the custom upper bound in the export request', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({ error: 'Unavailable' }) });
  vi.stubGlobal('fetch', fetcher);
  await expect(downloadHistoryWorkbook('TEST123', null, [], '2026-09-02T16:00:00.000Z')).rejects.toThrow('Unavailable');
  expect(new URL(fetcher.mock.calls[0][0], 'http://localhost').searchParams.get('before')).toBe('2026-09-02T16:00:00.000Z');
});
