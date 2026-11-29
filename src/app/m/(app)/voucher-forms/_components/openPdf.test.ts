/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('@/lib/mobile/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mobile/client')>()),
  getMobileToken: () => 'tok',
  mobileApi: { post: m.post },
}));

import { openVoucherPdf } from './openPdf';

const order: string[] = [];

beforeEach(() => {
  order.length = 0;
  m.post.mockReset();
  m.post.mockImplementation(async () => {
    order.push('generate');
    return {};
  });
  vi.stubGlobal('fetch', vi.fn(async () => {
    order.push('fetch');
    return new Response(new Blob(['%PDF']), { status: 200 });
  }));
  vi.spyOn(window, 'open').mockReturnValue({ location: { href: '' }, close: vi.fn() } as unknown as Window);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('openVoucherPdf', () => {
  it('a draft re-issues first, then loads the PDF uncached', async () => {
    await openVoucherPdf(7, { refresh: true });
    expect(m.post).toHaveBeenCalledWith('/api/mobile/voucher-forms/7/generate', {});
    expect(order).toEqual(['generate', 'fetch']);
    expect(vi.mocked(fetch).mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });

  it('a refused re-issue still opens the stored PDF', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.post.mockRejectedValue(new Error('STAGE_INCOMPLETE'));
    await openVoucherPdf(7, { refresh: true });
    expect(order).toEqual(['fetch']);
    expect(err).toHaveBeenCalledTimes(1);
  });

  it('a signed voucher opens without re-issuing', async () => {
    await openVoucherPdf(7);
    expect(m.post).not.toHaveBeenCalled();
    expect(order).toEqual(['fetch']);
  });
});
