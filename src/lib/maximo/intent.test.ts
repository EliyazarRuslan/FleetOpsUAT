import { describe, expect, it } from 'vitest';
import { HeldError } from './errors';
import { DESCRIPTION_MAX, buildIntent, formatMoney } from './intent';
import type { ApprovedQuotation, JobSnapshot, MaximoAsset } from './types';

const asset: MaximoAsset = { assetnum: 'A100', siteid: 'GBE', agreement: 'AG-1', customer: 'ACME' };

const original: ApprovedQuotation = {
  id: 1,
  ref: 'Q-1',
  kind: 'ORIGINAL',
  subtotal: '1200.00',
  tax: '108.00',
  total: '1308.00',
  approvedAt: new Date('2026-11-19T17:30:00Z'), // 20 Nov in Singapore, 19 Nov in UTC
};
const supplementary: ApprovedQuotation = {
  id: 2,
  ref: 'Q-2',
  kind: 'SUPPLEMENTARY',
  subtotal: '300.00',
  tax: '27.00',
  total: '327.00',
  approvedAt: new Date('2026-11-24T02:00:00Z'),
};

function job(over: Partial<JobSnapshot> = {}): JobSnapshot {
  return {
    workshopJobId: 'WJ-9',
    plate: ' SGX1234A ',
    workshopName: 'Main Workshop',
    vendorName: 'Ace Motors',
    repairType: 'BODY_WORK',
    jobStatus: 'APPROVED',
    mileageIn: 45210,
    existingWoNumber: null,
    approved: [original, supplementary],
    sig: null,
    subtotal: '1500.00',
    total: '1635.00',
    ...over,
  };
}

describe('buildIntent', () => {
  it('builds the four-line long description from two quotations', () => {
    expect(buildIntent(job(), asset).longDescription).toBe(
      [
        'FleetOps workshop job WJ-9',
        'Q-1 · Original · vendor cost $1,200.00 + GST $108.00 = $1,308.00 · approved 20 Nov 2026',
        'Q-2 · Supplementary · vendor cost $300.00 + GST $27.00 = $327.00 · approved 24 Nov 2026',
        'Approved total: vendor cost $1,500.00 · with GST $1,635.00',
      ].join('\n'),
    );
  });

  it('prints "approved —" when approvedAt is null', () => {
    const intent = buildIntent(job({ approved: [{ ...original, approvedAt: null }] }), asset);
    expect(intent.longDescription.split('\n')[1]).toBe(
      'Q-1 · Original · vendor cost $1,200.00 + GST $108.00 = $1,308.00 · approved —',
    );
  });

  it('formats the date in Singapore time, not UTC or the machine zone', () => {
    const intent = buildIntent(job({ approved: [original] }), asset);
    expect(intent.longDescription).toContain('approved 20 Nov 2026');
    const early = buildIntent(
      job({ approved: [{ ...original, approvedAt: new Date('2026-12-05T00:00:00Z') }] }),
      asset,
    );
    expect(early.longDescription).toContain('approved 5 Dec 2026');
  });

  it('prints September as Sep', () => {
    const intent = buildIntent(
      job({ approved: [{ ...original, approvedAt: new Date('2026-09-10T00:00:00Z') }] }),
      asset,
    );
    expect(intent.longDescription).toContain('approved 10 Sep 2026');
  });

  it('builds the description from type, plate and vendor', () => {
    expect(buildIntent(job({ repairType: 'BODY_WORK' }), asset).description).toBe(
      'FleetOps BODY WORK · SGX1234A · Ace Motors',
    );
  });

  it('falls back to the workshop name when there is no vendor', () => {
    const intent = buildIntent(job({ vendorName: null }), asset);
    expect(intent.vendorName).toBe('Main Workshop');
    expect(intent.description.endsWith('· Main Workshop')).toBe(true);
  });

  it('cuts a long description to 100 characters ending in an ellipsis', () => {
    const intent = buildIntent(job({ vendorName: 'V'.repeat(140) }), asset);
    expect(DESCRIPTION_MAX).toBe(100);
    expect(intent.description).toHaveLength(100);
    expect(intent.description.endsWith('…')).toBe(true);
    expect(intent.description.slice(0, 99)).toBe(
      `FleetOps BODY WORK · SGX1234A · ${'V'.repeat(140)}`.slice(0, 99),
    );
  });

  it('does not cut a description of exactly 100 characters', () => {
    const base = 'FleetOps BODY WORK · SGX1234A · ';
    const intent = buildIntent(job({ vendorName: 'V'.repeat(100 - base.length) }), asset);
    expect(intent.description).toHaveLength(100);
    expect(intent.description.endsWith('…')).toBe(false);
  });

  it('maps SERVICING to PM and everything else to CM', () => {
    expect(buildIntent(job({ repairType: 'SERVICING' }), asset).worktype).toBe('PM');
    expect(buildIntent(job({ repairType: 'BODY_WORK' }), asset).worktype).toBe('CM');
  });

  it('carries asset and job fields onto the intent', () => {
    expect(buildIntent(job(), asset)).toMatchObject({
      externalRefId: 'WJ-9',
      siteid: 'GBE',
      assetnum: 'A100',
      agreement: 'AG-1',
      customer: 'ACME',
      plate: 'SGX1234A',
      mileageIn: 45210,
      vendorCost: '1500.00',
      total: '1635.00',
      vendorName: 'Ace Motors',
    });
  });

  it.each([null, '', '   '])('holds PLATE_MISSING for plate %j', (plate) => {
    expect(() => buildIntent(job({ plate }), asset)).toThrowError(
      expect.objectContaining({ name: 'HeldError', code: 'PLATE_MISSING' }),
    );
  });

  it.each([
    ['no approved quotations', { approved: [] }],
    ['null subtotal', { subtotal: null }],
    ['null total', { total: null }],
  ])('holds NO_APPROVED_QUOTATION for %s', (_label, over) => {
    let caught: unknown;
    try {
      buildIntent(job(over), asset);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(HeldError);
    expect((caught as HeldError).code).toBe('NO_APPROVED_QUOTATION');
  });
});

describe('formatMoney', () => {
  it.each([
    ['1234567.5', '$1,234,567.50'],
    ['1200', '$1,200.00'],
    ['0.5', '$0.50'],
    ['1200.00', '$1,200.00'],
    ['999', '$999.00'],
    ['-1500.5', '-$1,500.50'],
  ])('formats %s as %s', (input, expected) => {
    expect(formatMoney(input)).toBe(expected);
  });

  it('prints non-decimal text unchanged after $', () => {
    expect(formatMoney('abc')).toBe('$abc');
    expect(formatMoney('1e5')).toBe('$1e5');
  });
});
