import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signingRow } from './testing/routeHarness';

const m = vi.hoisted(() => ({ access: vi.fn(), job: {} as object, scopes: null as string | null }));
vi.mock('@/server/mobile/jobAssignment', () => ({ callerJobAccess: (...a: unknown[]) => m.access(...a) }));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), sql: { NVarChar: () => 'NVarChar' } }));

import { mobileSigningAccess, mobileStateError } from './mobileAccess';

const pool = {
  request: () => {
    const r = { input: () => r, query: async () => ({ recordset: [{ ...m.job, workshop_scopes: m.scopes }] }) };
    return r;
  },
} as never;
const me = { id: 'm1', email: 'ccr@example.com', fullName: 'Ali Bin Abu', role: 'ccr' };
const pair = (o: object) => ({ scope: 'Open Rental', workshop: 'Customer', ccrEmail: 'ccr@example.com', ...o });
const scopes = (...pairs: object[]) => { m.scopes = JSON.stringify(pairs); };

beforeEach(() => {
  vi.clearAllMocks();
  m.access.mockResolvedValue('OK');
  m.job = {};
});

describe('mobileSigningAccess', () => {
  it('is null for a job that is missing or not the caller\'s', async () => {
    m.access.mockResolvedValue('NOT_ASSIGNED');
    expect(await mobileSigningAccess(pool, 'J1', me)).toBeNull();
    m.access.mockResolvedValue('NOT_FOUND');
    expect(await mobileSigningAccess(pool, 'J1', me)).toBeNull();
  });

  it('allows an assigned caller on a live rental without signing legs', async () => {
    scopes();
    m.job = { jobType: 'Open Rental', status: 'IN_PROGRESS' };
    expect((await mobileSigningAccess(pool, 'J1', me))?.canSign).toBe(true);
    m.job = { jobType: 'Open Rental', status: 'FAILED' };
    expect((await mobileSigningAccess(pool, 'J1', me))?.canSign).toBe(false);
  });

  it.each([
    ['my open Open Rental pair', [pair({})], true],
    ['my Open-Close pair', [pair({ scope: 'Open-Close Rental' })], true],
    ['delivered but still open (after a void)', [pair({ deliveredAt: '2026-12-17T01:00:00Z' })], true],
    ['completed', [pair({ completed: true })], false],
    ['unsuccessful', [pair({ unsuccessful: true })], false],
    ['someone else\'s pair', [pair({ ccrEmail: 'other@example.com' })], false],
    ['a collection leg only', [pair({ scope: 'Close Rental' })], false],
    ['legacy pair matched by name', [pair({ ccrEmail: null, ccr: 'ali bin abu' })], true],
  ])('canSign for %s', async (_label, pairs, canSign) => {
    scopes(...pairs);
    expect(await mobileSigningAccess(pool, 'J1', me)).toEqual({ jobId: 'J1', canSign });
  });
});

describe('mobileStateError', () => {
  const sha = 'a'.repeat(64);
  it.each([
    [{ status: 'awaiting' as const }, sha, null],
    [{ status: 'awaiting' as const }, 'b'.repeat(64), 'AGREEMENT_SIGN_REPLACED'],
    [{ status: 'replaced' as const }, sha, 'AGREEMENT_SIGN_REPLACED'],
    [{ status: 'voided' as const }, sha, 'AGREEMENT_SIGN_VOIDED'],
    [{ status: 'signed' as const }, sha, 'AGREEMENT_SIGN_ALREADY_SIGNED'],
    [{ status: 'unable' as const }, sha, 'AGREEMENT_SIGN_BAD_STATE'],
    [{ status: 'placing' as const }, sha, 'AGREEMENT_SIGN_BAD_STATE'],
  ])('%j → %s', (o, hash, code) => {
    expect(mobileStateError(signingRow(o), hash.toUpperCase())?.code ?? null).toBe(code);
  });
});
