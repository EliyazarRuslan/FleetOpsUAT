import { describe, expect, it, vi } from 'vitest';
import type { VoucherConditions } from '../condition/useVoucherConditions';

const m = vi.hoisted(() => ({ scopes: [] as string[] }));
vi.mock('@/lib/offline/clientId', () => ({
  getStableClientId: (scope: string) => {
    m.scopes.push(scope);
    return 'minted-1';
  },
}));

import { bodyworkConditionIds } from './bodyworkConditionIds';

const base = (over: Partial<VoucherConditions> = {}): VoucherConditions =>
  ({ enabled: true, loading: false, error: false, conditions: new Map(), prefill: new Map(), drafts: new Map(), confirms: new Map(), ...over }) as VoucherConditions;

describe('bodyworkConditionIds', () => {
  it('fresh pre-open: only the id the bodywork card minted (same scope as SectionCondition)', () => {
    expect(bodyworkConditionIds(base(), '7')).toEqual(['minted-1']);
    expect(m.scopes.at(-1)).toBe('condition:7:bodywork');
  });

  it('server, draft and minted ids, de-duplicated', () => {
    const data = base({
      conditions: new Map([['bodywork', { condition: { id: 'srv-1' } }]]) as unknown as VoucherConditions['conditions'],
      drafts: new Map([['bodywork', { payload: { id: 'minted-1' } }]]) as unknown as VoucherConditions['drafts'],
    });
    expect(bodyworkConditionIds(data, '7')).toEqual(['srv-1', 'minted-1']);
  });
});
