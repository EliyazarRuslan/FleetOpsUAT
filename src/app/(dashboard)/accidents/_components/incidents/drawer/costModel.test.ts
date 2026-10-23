import { describe, expect, it } from 'vitest';
import type { CostLineDto } from '@/lib/accidents/web/types';
import { costPatch, draftFromLine, emptyCostDraft, totalsRows, validateCostDraft } from './costModel';

const line: CostLineDto = {
  id: 'c1', costType: 'REPAIR', claimType: 'OD', payer: 'INSURER', amount: '1200.50',
  invoiceNo: 'INV-1', note: null, createdAt: '2026-10-20T02:00:00Z',
};

describe('validateCostDraft', () => {
  it('asks for every required field on an empty draft', () => {
    const { body, errors } = validateCostDraft(emptyCostDraft());
    expect(body).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(['amount', 'claimType', 'costType', 'payer']);
  });

  it('normalises the amount to a 2-decimal string (never cents or a float)', () => {
    const { body } = validateCostDraft({ ...emptyCostDraft(), costType: 'TOWING', claimType: 'OD', payer: 'CUSTOMER', amount: '$1,250.5', invoiceNo: ' A1 ' });
    expect(body).toEqual({ costType: 'TOWING', claimType: 'OD', payer: 'CUSTOMER', amount: '1250.50', invoiceNo: 'A1', note: '' });
  });

  it('rejects negative, prose and 3-decimal amounts', () => {
    for (const amount of ['-5', 'about 100', '1.234']) {
      const { body, errors } = validateCostDraft({ ...draftFromLine(line), amount });
      expect(body).toBeNull();
      expect(errors.amount).toMatch(/at most 2 decimals/);
    }
  });

  it('caps the note length', () => {
    const { errors } = validateCostDraft({ ...draftFromLine(line), note: 'x'.repeat(501) });
    expect(errors.note).toBeDefined();
  });
});

describe('costPatch', () => {
  it('is empty when nothing changed', () => {
    const { body } = validateCostDraft(draftFromLine(line));
    expect(costPatch(line, body!)).toEqual({});
  });

  it('keeps only changed fields, including a cleared invoice number', () => {
    const { body } = validateCostDraft({ ...draftFromLine(line), amount: '1300', invoiceNo: '' });
    expect(costPatch(line, body!)).toEqual({ amount: '1300.00', invoiceNo: '' });
  });
});

describe('totalsRows', () => {
  it('orders rows by vocabulary and skips absent keys', () => {
    const rows = totalsRows({ total: '30.00', byClaimType: { TP: '10.00', OD: '20.00' }, byPayer: { GOLDBELL: '30.00' } });
    expect(rows.byClaimType.map((r) => r.key)).toEqual(['OD', 'TP']);
    expect(rows.byClaimType[0]).toEqual({ key: 'OD', label: 'Own damage', amount: '20.00' });
    expect(rows.byPayer).toEqual([{ key: 'GOLDBELL', label: 'Goldbell', amount: '30.00' }]);
  });
});
