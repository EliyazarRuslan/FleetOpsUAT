import { describe, expect, it } from 'vitest';
import { isServiceAccount, withoutServiceAccounts } from './serviceAccounts';

describe('isServiceAccount', () => {
  it.each([
    [{ email: 'admin@fleetops.local', name: 'System Admin' }],
    [{ email: 'appadmin@goldbell.com.sg', name: 'AppAdmin' }],
    [{ email: 'APPADMIN@goldbell.com.sg', name: null }],
    [{ email: 'someone@gbcr.com.sg', name: 'AppAdmin' }],
    [{ email: 'vapt01@gbcr.com.sg', name: 'Pen Tester' }],
    [{ email: 'vapt.cce@goldbellcorp.com', name: null }],
    [{ email: 'x@gbcr.com.sg', name: 'VAPT User 2' }],
    [{ email: 'test001@gbcr.com.sg', name: null }],
    [{ email: 'a@gbcr.com.sg', name: 'TEST001' }],
    [{ email: 'test@gbcr.com.sg', name: 'Test' }],
    [{ email: 'admin@gbcr.com', name: 'System Administrator' }],
    [{ email: 'anyone@example.com', name: 'Someone' }],
    [{ email: 'qa@fleetops.local', name: 'QA' }],
  ])('flags %o', (person) => {
    expect(isServiceAccount(person)).toBe(true);
  });

  it.each([
    [{ email: 'eliyazar@goldbellcorp.com', name: 'Mohd Eliyazar' }],
    [{ email: 'ccr_1631@gbcr.com.sg', name: 'Imran Rahmat' }],
    [{ email: 'ccr_1645@gbcr.com.sg', name: 'CCR_1645' }],
    [{ email: 'custcare@gbcr.com.sg', name: 'GBCR Customer Care' }],
    [{ email: 'gbcrgoldbell@gmail.com', name: 'Servicer Recovery Team' }],
    [{ email: 'dummy@fleetops.com', name: 'Dickson Ng' }],
    [{ email: 'tester.lim@gbcr.com.sg', name: 'Celeste Lim' }],
    [{ email: 'adminteam@gbcr.com.sg', name: 'Admin Team' }],
    [{ email: null, name: null }],
  ])('keeps %o', (person) => {
    expect(isServiceAccount(person)).toBe(false);
  });
});

describe('withoutServiceAccounts', () => {
  it('drops flagged rows, keeps order, does not mutate the input', () => {
    const rows = [
      { id: 1, email: 'admin@fleetops.local', full_name: 'System Admin' },
      { id: 2, email: 'imran@gbcr.com.sg', full_name: 'Imran' },
      { id: 3, email: 'z@gbcr.com.sg', full_name: 'AppAdmin' },
      { id: 4, email: 'kim@gbcr.com.sg', full_name: 'Kim' },
    ];
    const out = withoutServiceAccounts(rows, (r) => ({ email: r.email, name: r.full_name }));
    expect(out.map((r) => r.id)).toEqual([2, 4]);
    expect(rows).toHaveLength(4);
  });
});
