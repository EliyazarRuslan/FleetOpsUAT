import { describe, it, expect } from 'vitest';
import { keepServerDepartStamps } from './earlyJobStamps';

const STAMP = { departedAt: '2026-10-14T00:10:00.000Z', departedBy: 'Ravi Kumar', departReportedAt: '2026-10-14T00:05:00.000Z' };
const stored = [{ workshop: 'GBS', scope: 'S', seq: 1, ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com', ...STAMP }];

describe('keepServerDepartStamps (Depart is server-owned)', () => {
  it('drops a client-forged stamp on a pair that had none', () => {
    const incoming = [{ workshop: 'GBS', scope: 'S', seq: 1, ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com', departedAt: '2026-10-14T00:01:00.000Z', departedBy: 'me' }];
    const out = keepServerDepartStamps(incoming, [{ ...stored[0], departedAt: undefined, departedBy: undefined, departReportedAt: undefined }]);
    expect(out[0]).not.toHaveProperty('departedAt');
    expect(out[0]).not.toHaveProperty('departedBy');
  });

  it('overwrites a tampered stamp with the stored one', () => {
    const incoming = [{ workshop: 'GBS', scope: 'S', seq: 1, ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com', departedAt: '2026-10-14T00:01:00.000Z', departReportedAt: '2026-10-14T00:00:00.000Z' }];
    expect(keepServerDepartStamps(incoming, stored)[0]).toMatchObject(STAMP);
  });

  it('restores a stamp the client dropped, matched by seq', () => {
    const incoming = [{ workshop: 'GBS', scope: 'S2', seq: 1, ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com' }];
    expect(keepServerDepartStamps(incoming, stored)[0]).toMatchObject({ scope: 'S2', ...STAMP });
  });

  it('starts empty for a new pair', () => {
    const incoming = [{ workshop: 'GBS', scope: 'N', seq: 2, departedAt: STAMP.departedAt }];
    expect(keepServerDepartStamps(incoming, stored)[0]).not.toHaveProperty('departedAt');
  });

  it('drops the stamp when the visit moved to another CCR (R5)', () => {
    const incoming = [{ workshop: 'GBS', scope: 'S', seq: 1, ccr: 'Other', ccrEmail: 'other@x.com' }];
    expect(keepServerDepartStamps(incoming, stored)[0]).not.toHaveProperty('departedAt');
  });

  it('keeps the stamp when either side has no ccrEmail', () => {
    const noEmail = [{ workshop: 'GBS', scope: 'S', seq: 1, ccr: 'Someone Else' }];
    expect(keepServerDepartStamps(noEmail, stored)[0]).toMatchObject(STAMP);
    const legacyStored = [{ ...stored[0], ccrEmail: undefined }];
    const withEmail = [{ workshop: 'GBS', scope: 'S', seq: 1, ccr: 'Ravi Kumar', ccrEmail: 'ravi@x.com' }];
    expect(keepServerDepartStamps(withEmail, legacyStored)[0]).toMatchObject(STAMP);
  });

  it('does not mutate its inputs', () => {
    const incoming = [{ workshop: 'GBS', scope: 'S', seq: 1, ccrEmail: 'ravi@x.com', departedAt: 'forged' }];
    const snapshot = JSON.stringify(incoming);
    keepServerDepartStamps(incoming, stored);
    expect(JSON.stringify(incoming)).toBe(snapshot);
  });
});
