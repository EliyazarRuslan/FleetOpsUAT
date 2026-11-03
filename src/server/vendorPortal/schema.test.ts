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
  it('widens the quotations.status CHECK by column in one guarded, transactional batch right after the precheck', () => {
    const stmt = VENDOR_PORTAL_DDL[1];
    expect(stmt).toMatch(/^\s*IF EXISTS/);
    expect(stmt).toContain('JOIN sys.columns c ON c.object_id = cc.parent_object_id AND c.column_id = cc.parent_column_id');
    expect(stmt).toContain("c.name = 'status'");
    expect(stmt).not.toContain("name = 'CK_quotations_status'");
    expect(stmt).toContain("CHARINDEX('awaiting_vendor', cc.definition) = 0");
    expect(stmt).toContain('QUOTENAME(cc.name)');
    expect(stmt).toContain('EXEC sp_executesql @drop');
    expect(stmt).toMatch(/BEGIN TRY\s+BEGIN TRAN;[\s\S]*COMMIT;\s+END TRY\s+BEGIN CATCH\s+IF @@TRANCOUNT > 0 ROLLBACK;\s+THROW;\s+END CATCH/);
    expect(stmt).toContain('WITH CHECK ADD CONSTRAINT CK_quotations_status');
    expect(stmt.indexOf('DROP CONSTRAINT')).toBeLessThan(stmt.indexOf('ADD CONSTRAINT'));
    for (const v of ['draft', 'sent', 'pending', 'approved', 'rejected', 'expired', 'awaiting_vendor', 'withdrawn'])
      expect(stmt).toContain(`'${v}'`);
    expect(QUOTATION_STATUS_VALUES).toHaveLength(8);
  });
  it('adds no item_type constraint (DB already has one)', () => {
    expect(VENDOR_PORTAL_DDL.join('\n')).not.toMatch(/CHECK \(\[?item_type/);
  });
  it('ensures a quotation_id-led seek index on quotation_items (FORCESEEK target; deadlock regression)', () => {
    const stmt = VENDOR_PORTAL_DDL.find((x) => x.includes('IX_quotation_items_quotation'));
    expect(stmt).toBeDefined();
    expect(stmt).toMatch(/^\s*IF NOT EXISTS \(SELECT 1 FROM sys\.index_columns/);
    expect(stmt).toContain("ic.key_ordinal = 1 AND c.name = 'quotation_id'");
    expect(stmt).toContain('CREATE INDEX IX_quotation_items_quotation ON quotation_items (quotation_id)');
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
    expect(q).toContain("c.name = 'status'");
    expect(q).toMatch(/NOT EXISTS \(SELECT 1 FROM sys\.check_constraints cc[\s\S]*?CHARINDEX\('awaiting_vendor', cc\.definition\) = 0\)/);
    expect(q).toMatch(/AND EXISTS \(SELECT 1 FROM sys\.check_constraints cc[\s\S]*?CHARINDEX\('awaiting_vendor', cc\.definition\) > 0\)/);
  });
  it('is not ready without the quotation_items seek index the FORCESEEK reads need', async () => {
    const on = exec(1);
    await hasVendorPortalSchema(on.exec as never);
    expect(String(on.query.mock.calls[0][0])).toMatch(/AND EXISTS \(SELECT 1 FROM sys\.index_columns ic[\s\S]*?c\.name = 'quotation_id'\)/);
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
