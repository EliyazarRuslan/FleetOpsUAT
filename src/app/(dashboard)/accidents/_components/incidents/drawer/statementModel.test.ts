import { describe, expect, it } from 'vitest';
import { parseRecipients, revealablePeople, statementActions, statementFacts } from './statementModel';

const form = {
  accident: { occurredAt: '2026-10-20T01:30:00Z', location: 'PIE towards Changi', vehicleNo: 'SNC1234A' },
  driver: { name: 'Tan Ah Kow', nricMasked: 'S****567D', email: 'tan@example.com' },
  conditions: { passengers: [{ id: 'p1', name: 'Lim', nricMasked: 'T****123A' }, { id: 'p2', name: 'Ong' }] },
  parties: {
    thirdParties: [{ id: 't1', driverName: 'Wong', plate: 'SGX1A', nricMasked: 'F****999X' }],
    injured: [{ id: 'i1', nricMasked: 'S****000Z' }],
  },
  sketch: { circumstances: 'Rear-ended at the lights.' },
};

describe('statementFacts', () => {
  it('reads the key facts from a masked form', () => {
    const facts = statementFacts(form);
    expect(facts.occurredAt).toBe('2026-10-20T01:30:00Z');
    expect(facts.location).toBe('PIE towards Changi');
    expect(facts.driver).toMatchObject({ name: 'Tan Ah Kow', nricMasked: 'S****567D', target: { who: 'driver' } });
    expect(facts.thirdParties[0]).toMatchObject({ name: 'Wong', detail: 'SGX1A', target: { who: 'thirdParty', id: 't1' } });
    expect(facts.passengers).toHaveLength(2);
    expect(facts.passengers[1].target).toBeNull();
    expect(facts.injured[0].name).toBe('Injured person 1');
    expect(facts.circumstances).toBe('Rear-ended at the lights.');
    expect(facts.driverEmail).toBe('tan@example.com');
  });

  it('survives junk and empty forms', () => {
    const facts = statementFacts({ accident: 'x', driver: [], conditions: { passengers: 'no' }, parties: { thirdParties: [null, 3] } });
    expect(facts.driver).toBeNull();
    expect(facts.passengers).toEqual([]);
    expect(facts.thirdParties).toHaveLength(2);
    expect(facts.thirdParties[0].target).toBeNull();
    expect(statementFacts({}).occurredAt).toBeNull();
  });

  it('never surfaces a clear nric field', () => {
    const facts = statementFacts({ driver: { name: 'A', nric: 'S1234567D' } });
    expect(JSON.stringify(facts)).not.toContain('S1234567D');
  });
});

describe('revealablePeople', () => {
  it('lists only people with a masked NRIC, driver first', () => {
    expect(revealablePeople(statementFacts(form)).map((p) => p.key)).toEqual(['driver', 'thirdParty:t1', 'passenger:p1', 'injured:i1']);
  });
});

describe('statementActions', () => {
  const all = () => true;
  it('a draft can be continued and voided but not emailed', () => {
    expect(statementActions({ status: 'DRAFT', hasPdf: false }, all)).toMatchObject({ continueDraft: true, void: true, email: false, openPdf: false, makePdf: false });
  });
  it('a signed statement without the insurer copy offers Make PDF; the masked PDF and email work regardless', () => {
    expect(statementActions({ status: 'SIGNED', hasPdf: false }, all)).toMatchObject({ makePdf: true, openPdf: true, email: true });
  });
  it('a signed statement can be opened (masked) and emailed', () => {
    expect(statementActions({ status: 'SIGNED', hasPdf: true }, all)).toMatchObject({ openPdf: true, openFullPdf: true, email: true, emailFull: true, continueDraft: false });
  });
  it('void statements cannot be voided again; permissions gate actions', () => {
    expect(statementActions({ status: 'VOID', hasPdf: false }, all).void).toBe(false);
    expect(statementActions({ status: 'SIGNED', hasPdf: true }, () => false))
      .toMatchObject({ email: false, void: false, reveal: false, openPdf: true, openFullPdf: false, emailFull: false });
  });
  it('the full-NRIC PDF and its email need reveal-nric', () => {
    const noReveal = (a: string) => a !== 'reveal-nric';
    expect(statementActions({ status: 'SIGNED', hasPdf: true }, noReveal)).toMatchObject({ openPdf: true, openFullPdf: false, email: true, emailFull: false });
  });
});

describe('parseRecipients', () => {
  it('splits, trims and de-duplicates', () => {
    expect(parseRecipients(' a@x.com, A@x.com; b@y.co ')).toEqual({ to: ['a@x.com', 'b@y.co'], error: null });
  });
  it('requires 1 to 3 valid addresses', () => {
    expect(parseRecipients('').error).toMatch(/at least one/);
    expect(parseRecipients('a@x.com b@x.com c@x.com d@x.com').error).toMatch(/at most 3/);
    expect(parseRecipients('a@x.com nope').error).toMatch(/nope is not a valid/);
  });
});
