import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { QUOTATION_STATUS_VALUES, VENDOR_PORTAL_DDL, hasVendorPortalSchema, resetVendorPortalSchemaCache } from './schema';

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
  it('widens CK_quotations_status (drop only when awaiting_vendor is missing, then re-add) right after the precheck', () => {
    const [, drop, add] = VENDOR_PORTAL_DDL;
    expect(drop).toContain("name = 'CK_quotations_status'");
    expect(drop).toContain("CHARINDEX('awaiting_vendor', definition) = 0");
    expect(drop).toContain('DROP CONSTRAINT CK_quotations_status');
    expect(add).toMatch(/^\s*IF NOT EXISTS \(SELECT 1 FROM sys\.check_constraints WHERE name = 'CK_quotations_status'\)/);
    expect(add).toContain('WITH CHECK ADD CONSTRAINT CK_quotations_status');
    for (const v of ['draft', 'sent', 'pending', 'approved', 'rejected', 'expired', 'awaiting_vendor', 'withdrawn'])
      expect(add).toContain(`'${v}'`);
    expect(QUOTATION_STATUS_VALUES).toHaveLength(8);
  });
  it('adds no item_type constraint (DB already has one)', () => {
    expect(VENDOR_PORTAL_DDL.join('\n')).not.toMatch(/CHECK \(\[?item_type/);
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
  it('is not ready until the status rule includes awaiting_vendor', async () => {
    const on = exec(1);
    await hasVendorPortalSchema(on.exec as never);
    const q = String(on.query.mock.calls[0][0]);
    expect(q).toContain("name = 'CK_quotations_status'");
    expect(q).toContain("CHARINDEX('awaiting_vendor', definition) > 0");
  });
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
