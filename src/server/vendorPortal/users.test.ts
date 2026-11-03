import { describe, it, expect, vi, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';

type Call = { sql: string; inputs: Record<string, unknown> };
type Reply = { recordset?: Record<string, unknown>[]; rowsAffected?: number[] };

const state = vi.hoisted(() => ({ calls: [] as Call[], replies: [] as Reply[] }));

function makeExecutor() {
  return {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return req; },
        async query(q: string) {
          state.calls.push({ sql: q, inputs });
          const reply = state.replies.shift() ?? {};
          return { recordset: reply.recordset ?? [], rowsAffected: reply.rowsAffected ?? [1] };
        },
      };
      return req;
    },
  };
}

vi.mock('@/lib/db', () => ({
  sql: { NVarChar: (n: number) => `NVarChar(${n})`, Int: 'Int', Bit: 'Bit' },
  getPool: vi.fn(async () => makeExecutor()),
  getReadPool: async () => makeExecutor(),
}));

import {
  DUMMY_HASH, LOCK_AFTER_FAILS, LOCK_MINUTES, VendorUserError, changeOwnPassword, createVendorUser,
  findVendorUserForLogin, findVendorUserForSession, listVendorUsers, normaliseUsername, recordLoginFailure,
  recordLoginSuccess, resetVendorPassword, setVendorUserActive,
} from './users';

const STRONG = 'Tr1cky-Horse-Battery';
const exec = () => makeExecutor() as never;

beforeEach(() => {
  state.calls.length = 0;
  state.replies.length = 0;
});

describe('normaliseUsername', () => {
  it('trims and lower-cases', () => {
    expect(normaliseUsername('  Ahmad@Vendor.SG ')).toBe('ahmad@vendor.sg');
  });
});

describe('session/login lookups', () => {
  const row = {
    id: 'u1', vendor_id: 'v1', username: 'ahmad', display_name: 'Ahmad', credential_version: 3,
    active: 1, must_change_password: 0, password_hash: '$2b$12$x', locked_until: null,
  };

  it('maps the session row without the hash', async () => {
    state.replies.push({ recordset: [row] });
    const user = await findVendorUserForSession(exec(), 'u1');
    expect(user).toEqual({
      id: 'u1', vendorId: 'v1', username: 'ahmad', displayName: 'Ahmad', credentialVersion: 3,
      active: true, mustChangePassword: false,
    });
    expect(state.calls[0].sql).not.toContain('password_hash');
    expect(state.calls[0].inputs).toEqual({ id: 'u1' });
  });

  it('returns null for an unknown id', async () => {
    expect(await findVendorUserForSession(exec(), 'nope')).toBeNull();
  });

  it('login lookup normalises the username and returns the hash', async () => {
    state.replies.push({ recordset: [row] });
    const user = await findVendorUserForLogin(exec(), ' AHMAD ');
    expect(state.calls[0].inputs.username).toBe('ahmad');
    expect(user?.passwordHash).toBe('$2b$12$x');
    expect(user?.lockedUntil).toBeNull();
  });
});

describe('lockout', () => {
  it('recordLoginFailure increments, restarts after an expired lock, and skips locked rows', async () => {
    await recordLoginFailure(exec(), 'u1');
    const { sql, inputs } = state.calls[0];
    expect(sql).toContain('failed_logins + 1');
    expect(sql).toContain('WHEN locked_until IS NOT NULL AND locked_until <= GETDATE() THEN 1 ELSE failed_logins + 1 END');
    expect(sql).toContain('DATEADD(MINUTE, @mins, GETDATE()) ELSE NULL END');
    expect(sql).toMatch(/WHERE id = @id AND \(locked_until IS NULL OR locked_until <= GETDATE\(\)\)/);
    expect(inputs).toEqual({ id: 'u1', limit: 5, mins: 15 });
    expect(LOCK_AFTER_FAILS).toBe(5);
    expect(LOCK_MINUTES).toBe(15);
  });

  it('recordLoginSuccess clears the counter and the lock', async () => {
    await recordLoginSuccess(exec(), 'u1');
    expect(state.calls[0].sql).toMatch(/failed_logins = 0, locked_until = NULL/);
    expect(state.calls[0].sql).toContain('last_login_at = GETDATE()');
  });
});

describe('createVendorUser', () => {
  const base = { vendorId: 'v1', username: ' New.User ', displayName: 'New User', email: null, createdBy: 7 };

  it('rejects a password over 72 bytes with 400', async () => {
    await expect(createVendorUser({ ...base, tempPassword: 'Aa1!'.repeat(19) })).rejects.toMatchObject({ status: 400 });
    expect(state.calls).toHaveLength(0);
  });

  it('rejects a weak password with 400 before touching the DB', async () => {
    await expect(createVendorUser({ ...base, tempPassword: 'short' })).rejects.toMatchObject({ status: 400 });
    expect(state.calls).toHaveLength(0);
  });

  it('rejects a duplicate username with 409', async () => {
    state.replies.push({ recordset: [{ id: 'existing' }] });
    const err = await createVendorUser({ ...base, tempPassword: STRONG }).catch((e) => e);
    expect(err).toBeInstanceOf(VendorUserError);
    expect(err.status).toBe(409);
    expect(state.calls).toHaveLength(1);
  });

  it('maps a unique-index race to 409', async () => {
    let n = 0;
    const { getPool } = await import('@/lib/db');
    vi.mocked(getPool).mockResolvedValueOnce({
      request: () => {
        const req = {
          input() { return req; },
          async query() {
            n += 1;
            if (n === 1) return { recordset: [] };
            throw Object.assign(new Error('dup'), { number: 2627 });
          },
        };
        return req;
      },
    } as never);
    await expect(createVendorUser({ ...base, tempPassword: STRONG })).rejects.toMatchObject({ status: 409 });
  });

  it('inserts a lower-cased user with a bcrypt hash and forced change', async () => {
    const { id } = await createVendorUser({ ...base, tempPassword: STRONG });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    const insert = state.calls[1];
    expect(insert.sql).toContain('INSERT INTO fc_vendor_users');
    expect(insert.inputs.username).toBe('new.user');
    expect(insert.inputs.hash).toMatch(/^\$2[aby]\$12\$/);
    expect(insert.inputs.hash).not.toBe(STRONG);
    expect(await bcrypt.compare(STRONG, insert.inputs.hash as string)).toBe(true);
  });
});

describe('resetVendorPassword', () => {
  it('re-hashes, forces a change, bumps credential_version and clears the lock', async () => {
    state.replies.push({ recordset: [{ username: 'ahmad' }] });
    await resetVendorPassword('u1', STRONG);
    const { sql, inputs } = state.calls[1];
    expect(sql).toContain('credential_version = credential_version + 1');
    expect(sql).toContain('must_change_password = 1');
    expect(sql).toContain('locked_until = NULL');
    expect(inputs.hash).toMatch(/^\$2[aby]\$/);
    expect(inputs.hash).not.toBe(STRONG);
  });

  it('404s when the user does not exist', async () => {
    await expect(resetVendorPassword('nope', STRONG)).rejects.toMatchObject({ status: 404 });
  });

  it('400s on a password containing the username', async () => {
    state.replies.push({ recordset: [{ username: 'ahmadvendor' }] });
    await expect(resetVendorPassword('u1', 'xxAhmadVendor99')).rejects.toMatchObject({ status: 400 });
  });
});

describe('changeOwnPassword', () => {
  it('clears the forced-change flag and bumps credential_version', async () => {
    state.replies.push({ recordset: [{ username: 'ahmad' }] });
    await changeOwnPassword('u1', STRONG);
    const { sql } = state.calls[1];
    expect(sql).toContain('must_change_password = 0');
    expect(sql).toContain('credential_version = credential_version + 1');
  });
});

describe('setVendorUserActive', () => {
  it('bumps credential_version only when deactivating', async () => {
    await setVendorUserActive('u1', false);
    expect(state.calls[0].inputs.active).toBe(0);
    expect(state.calls[0].sql).toMatch(/CASE WHEN @active = 0 THEN credential_version \+ 1/);
  });

  it('clears the lockout when reactivating', async () => {
    await setVendorUserActive('u1', true);
    expect(state.calls[0].inputs.active).toBe(1);
    expect(state.calls[0].sql).toContain('failed_logins = CASE WHEN @active = 1 THEN 0 ELSE failed_logins END');
    expect(state.calls[0].sql).toContain('locked_until = CASE WHEN @active = 1 THEN NULL ELSE locked_until END');
  });

  it('404s when no row was updated', async () => {
    state.replies.push({ rowsAffected: [0] });
    await expect(setVendorUserActive('nope', true)).rejects.toMatchObject({ status: 404 });
  });
});

describe('listVendorUsers', () => {
  it('maps rows without exposing hashes', async () => {
    state.replies.push({
      recordset: [{
        id: 'u1', username: 'ahmad', display_name: 'Ahmad', email: null, active: 1, must_change_password: 1,
        last_login_at: new Date('2026-10-19T01:00:00Z'), locked_until: null,
      }],
    });
    const rows = await listVendorUsers('v1');
    expect(rows).toEqual([{
      id: 'u1', username: 'ahmad', displayName: 'Ahmad', email: null, active: true, mustChangePassword: true,
      lastLoginAt: '2026-10-19T01:00:00.000Z', lockedUntil: null,
    }]);
    expect(state.calls[0].sql).not.toContain('password_hash');
  });
});

describe('DUMMY_HASH', () => {
  it('is a valid cost-12 bcrypt hash that compares false without throwing', async () => {
    expect(DUMMY_HASH).toMatch(/^\$2[aby]\$12\$[./A-Za-z0-9]{53}$/);
    await expect(bcrypt.compare('x', DUMMY_HASH)).resolves.toBe(false);
  });
});

describe('getVendorName', () => {
  it('binds the vendor id and returns the name', async () => {
    const { getVendorName } = await import('./users');
    state.replies.push({ recordset: [{ name: 'Ahmad Motors' }] });
    await expect(getVendorName('v1')).resolves.toBe('Ahmad Motors');
    expect(state.calls[0].sql).toContain('FROM fc_vendors WHERE id = @vendorId');
    expect(state.calls[0].inputs.vendorId).toBe('v1');
  });

  it('returns null for an unknown vendor', async () => {
    const { getVendorName } = await import('./users');
    await expect(getVendorName('nope')).resolves.toBeNull();
  });
});
