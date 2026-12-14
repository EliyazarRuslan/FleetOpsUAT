import { describe, expect, it } from 'vitest';
import { buildInvoiceDraft, type InvoiceJobFacts } from './draft';
import { MX_FEE_TYPE } from './types';

const base: InvoiceJobFacts = {
  kind: 'LIMOUSINE',
  jobCode: 'L7P0AAH',
  serviceType: 'TRANSFER',
  jobDate: '2026-12-12',
  completed: true,
  mxCustomer: 'C00000430',
  cancellation: null,
  lines: [
    { chargeType: 'BASE_FARE', description: '', amount: '450.00' },
    { chargeType: 'PARKING', description: 'T3 car park', amount: '37.5' },
  ],
};

const codes = (facts: InvoiceJobFacts) => buildInvoiceDraft(facts).blockers.map((b) => b.code);

describe('buildInvoiceDraft', () => {
  it('builds a Transfer request: one fee type, cost centre 015, a line per charge', () => {
    const draft = buildInvoiceDraft(base);
    expect(draft.blockers).toEqual([]);
    expect(draft.totalCents).toBe(48750);
    expect(draft.request).toEqual({
      externalRef: 'L7P0AAH',
      customer: 'C00000430',
      costCentre: '015',
      description: 'BEING CHARGES FOR LIMOUSINE SERVICE - JOB L7P0AAH ON 12/12/2026',
      lines: [
        { type: MX_FEE_TYPE.TRANSFER, description: 'Base fare', amount: 450 },
        { type: MX_FEE_TYPE.TRANSFER, description: 'Parking - T3 car park', amount: 37.5 },
      ],
    });
  });

  it('maps a Disposal job to the disposal fee type', () => {
    const draft = buildInvoiceDraft({ ...base, serviceType: 'DISPOSAL' });
    expect(draft.feeType).toBe(MX_FEE_TYPE.DISPOSAL);
    expect(draft.request?.lines.every((l) => l.type === MX_FEE_TYPE.DISPOSAL)).toBe(true);
  });

  it('maps a Chauffeur job to chauffeur charges on cost centre 012', () => {
    const draft = buildInvoiceDraft({ ...base, kind: 'CHAUFFEUR', serviceType: null, jobCode: 'C7P0AAH' });
    expect(draft.feeType).toBe(MX_FEE_TYPE.CHAUFFEUR);
    expect(draft.request?.costCentre).toBe('012');
    expect(draft.request?.description).toBe('BEING CHARGES FOR CHAUFFEUR SERVICE - JOB C7P0AAH ON 12/12/2026');
  });

  it('sends a discount as a negative line and deducts it from the total', () => {
    const draft = buildInvoiceDraft({
      ...base,
      lines: [
        { chargeType: 'BASE_FARE', description: '', amount: '300' },
        { chargeType: 'DISCOUNT', description: '10% corporate', amount: '50' },
      ],
    });
    expect(draft.totalCents).toBe(25000);
    expect(draft.request?.lines[1]).toEqual({ type: MX_FEE_TYPE.TRANSFER, description: 'Discount - 10% corporate', amount: -50 });
  });

  it('uses the typed text alone for an Other line, and flattens multi-line text', () => {
    const draft = buildInvoiceDraft({
      ...base,
      lines: [
        { chargeType: 'OTHER', description: 'Flower bouquet', amount: '20' },
        { chargeType: 'CHAUFFEUR', description: '08:00-12:00\n13:00-18:00', amount: '100' },
      ],
    });
    expect(draft.request?.lines.map((l) => l.description)).toEqual(['Flower bouquet', 'Chauffeur - 08:00-12:00; 13:00-18:00']);
  });

  it('drops zero lines and cuts a long description to the Maximo limit', () => {
    const draft = buildInvoiceDraft({
      ...base,
      lines: [
        { chargeType: 'BASE_FARE', description: '', amount: '100' },
        { chargeType: 'WAITING_TIME', description: '', amount: '0' },
        { chargeType: 'OTHER', description: 'x'.repeat(900), amount: '5' },
      ],
    });
    expect(draft.request?.lines).toHaveLength(2);
    expect(draft.request?.lines[1].description).toHaveLength(500);
  });

  it('bills a cancelled job as one cancellation line', () => {
    const draft = buildInvoiceDraft({ ...base, cancellation: 50 });
    expect(draft.totalCents).toBe(24375);
    expect(draft.request?.description).toBe('BEING CANCELLATION CHARGES FOR LIMOUSINE SERVICE - JOB L7P0AAH ON 12/12/2026');
    expect(draft.request?.lines).toEqual([
      { type: MX_FEE_TYPE.TRANSFER, description: 'Cancellation charge - 50% of S$487.50', amount: 243.75 },
    ]);
  });

  it('blocks a cancelled job billed at 0%', () => {
    expect(codes({ ...base, cancellation: 0 })).toEqual(['CANCELLED_NO_CHARGE']);
  });

  it('upper-cases the customer number', () => {
    expect(buildInvoiceDraft({ ...base, mxCustomer: ' c00000430 ' }).request?.customer).toBe('C00000430');
  });

  it.each([
    ['NOT_COMPLETED', { completed: false }],
    ['NO_JOB_CODE', { jobCode: null }],
    ['NO_JOB_CODE', { jobCode: 'L7P0AAH-TOO-LONG' }],
    ['NO_SERVICE_TYPE', { serviceType: null }],
    ['NO_MX_CUSTOMER', { mxCustomer: null }],
    ['NO_MX_CUSTOMER', { mxCustomer: 'bad code!' }],
    ['NO_CHARGES', { lines: [] }],
    ['BAD_AMOUNT', { lines: [{ chargeType: 'BASE_FARE' as const, description: '', amount: 'abc' }] }],
  ])('blocks with %s', (code, patch) => {
    const draft = buildInvoiceDraft({ ...base, ...patch });
    expect(draft.blockers.map((b) => b.code)).toContain(code);
    expect(draft.request).toBeNull();
  });

  it('blocks a total that is not above zero', () => {
    const draft = buildInvoiceDraft({
      ...base,
      lines: [
        { chargeType: 'BASE_FARE', description: '', amount: '50' },
        { chargeType: 'DISCOUNT', description: '', amount: '50' },
      ],
    });
    expect(draft.blockers.map((b) => b.code)).toEqual(['TOTAL_NOT_POSITIVE']);
  });

  it('reports every blocker at once, each with a plain message', () => {
    const draft = buildInvoiceDraft({ ...base, completed: false, mxCustomer: null });
    expect(draft.blockers.map((b) => b.code)).toEqual(['NOT_COMPLETED', 'NO_MX_CUSTOMER']);
    expect(draft.blockers.every((b) => b.message.length > 10)).toBe(true);
  });

  it('does not change the facts it was given', () => {
    const facts = { ...base, lines: base.lines.map((l) => ({ ...l })) };
    const before = JSON.stringify(facts);
    buildInvoiceDraft(facts);
    expect(JSON.stringify(facts)).toBe(before);
  });
});
