import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { VENDOR_PORTAL_DDL, hasVendorPortalSchema, resetVendorPortalSchemaCache } from './schema';

const exec = (ready: number) => {
  const query = vi.fn().mockResolvedValue({ recordset: [{ ready }] });
  return { exec: { request: () => ({ query }) }, query };
};

describe('VENDOR_PORTAL_DDL', () => {
  it('is idempotent: every statement is guarded', () => {
    for (const stmt of VENDOR_PORTAL_DDL) expect(stmt).toMatch(/^\s*IF /);
  });
  it('starts with a precheck for required tables', () => {
    expect(VENDOR_PORTAL_DDL[0]).toContain('THROW');
    expect(VENDOR_PORTAL_DDL[0]).toContain('fc_vendors');
  });
  it('constrains markup to the allowed factors', () => {
    expect(VENDOR_PORTAL_DDL.join('\n')).toContain('CK_quotation_items_markup');
  });
  it('creates the vendor user table with lockout + credential version', () => {
    const all = VENDOR_PORTAL_DDL.join('\n');
    for (const col of ['fc_vendor_users', 'credential_version', 'failed_logins', 'locked_until', 'must_change_password'])
      expect(all).toContain(col);
  });
  it('adds vendor links, revision + idempotency columns', () => {
    const all = VENDOR_PORTAL_DDL.join('\n');
    for (const col of ['vendor_id', 'revision', 'quotation_revisions', 'idempotency_key', 'markup_factor', 'released_by'])
      expect(all).toContain(col);
  });
});

describe('hasVendorPortalSchema', () => {
  beforeEach(() => resetVendorPortalSchemaCache());
  it('caches only true', async () => {
    const off = exec(0);
    expect(await hasVendorPortalSchema(off.exec as never)).toBe(false);
    expect(await hasVendorPortalSchema(off.exec as never)).toBe(false);
    expect(off.query).toHaveBeenCalledTimes(2);
    const on = exec(1);
    expect(await hasVendorPortalSchema(on.exec as never)).toBe(true);
    expect(await hasVendorPortalSchema(on.exec as never)).toBe(true);
    expect(on.query).toHaveBeenCalledTimes(1);
  });
});
