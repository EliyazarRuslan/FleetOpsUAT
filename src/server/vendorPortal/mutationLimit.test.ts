import { describe, expect, it } from 'vitest';
import { VENDOR_MUTATION_LIMITS, limitVendorMutation } from './mutationLimit';

describe('limitVendorMutation', () => {
  it.each(Object.entries(VENDOR_MUTATION_LIMITS))('%s: %i allowed per 15 min, then 429 with Retry-After', async (action, max) => {
    const user = `vu-${action}-${Math.random()}`;
    for (let i = 0; i < max; i++) expect(await limitVendorMutation(action as keyof typeof VENDOR_MUTATION_LIMITS, user)).toBeNull();
    const res = await limitVendorMutation(action as keyof typeof VENDOR_MUTATION_LIMITS, user);
    expect(res?.status).toBe(429);
    expect(Number(res?.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await res?.json()).toEqual({ success: false, error: 'Too many changes in a short time — please wait a few minutes' });
  });

  it('limits are per vendor user and per action', async () => {
    const a = `vu-a-${Math.random()}`;
    for (let i = 0; i < VENDOR_MUTATION_LIMITS.supplementary; i++) await limitVendorMutation('supplementary', a);
    expect((await limitVendorMutation('supplementary', a))?.status).toBe(429);
    expect(await limitVendorMutation('supplementary', `vu-b-${Math.random()}`)).toBeNull();
    expect(await limitVendorMutation('decide', a)).toBeNull();
  });

  it('documented limits', () => {
    expect(VENDOR_MUTATION_LIMITS).toEqual({ draft: 120, decide: 30, supplementary: 10, 'ready-return': 30, 'estimated-ready': 30 });
  });
});
