import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', () => ({ sql: {} }));
import { BACK_TO_BACK_DDL, hasBackToBackTable, resetBackToBackTableCache } from './schema';
import { BACK_TO_BACK_CLOSED_HOW, BACK_TO_BACK_REASON_CODES, BACK_TO_BACK_STATUSES } from '@/lib/backToBack/types';

const exec = (ready: number) => {
  const query = vi.fn().mockResolvedValue({ recordset: [{ ready }] });
  return { exec: { request: () => ({ query }) } as never, query };
};
const find = (needle: string) => BACK_TO_BACK_DDL.find((s) => s.includes(needle)) ?? '';
const table = () => find('CREATE TABLE fc_back_to_back');
const checkOf = (name: string) => table().match(new RegExp(`CONSTRAINT ${name} CHECK \\(([^\\n]*)\\)`))?.[1] ?? '';

describe('BACK_TO_BACK_DDL', () => {
  it('every statement is guarded (idempotent re-runs)', () => {
    for (const s of BACK_TO_BACK_DDL) expect(s).toMatch(/^\s*IF /);
  });

  it('is purely additive', () => {
    for (const s of BACK_TO_BACK_DDL) expect(s).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE\b|\bUPDATE\b|\bALTER\b/i);
  });

  it('creates fc_back_to_back with every spec column', () => {
    const t = table();
    for (const col of [
      'id INT IDENTITY(1,1) NOT NULL PRIMARY KEY',
      'source_job_id NVARCHAR(100) NOT NULL',
      'source_pair_seq INT NOT NULL',
      'b_job_id NVARCHAR(100) NULL',
      'customer_vehicle NVARCHAR(20) NOT NULL',
      'planned_vehicle NVARCHAR(20) NOT NULL',
      'actual_vehicle NVARCHAR(20) NOT NULL',
      'customer_code NVARCHAR(50) NULL',
      'company NVARCHAR(200) NOT NULL',
      'reason NVARCHAR(30) NOT NULL',
      'reason_text NVARCHAR(500) NULL',
      'remark NVARCHAR(500) NULL',
      'photo_url NVARCHAR(400) NULL',
      'gps_lat DECIMAL(9,6) NULL',
      'gps_lng DECIMAL(9,6) NULL',
      'created_by_mobile_user_id NVARCHAR(100) NOT NULL',
      'created_by_name NVARCHAR(200) NOT NULL',
      'status NVARCHAR(12) NOT NULL',
      'closed_how NVARCHAR(12) NULL',
      'closed_at DATETIME2 NULL',
      'closed_by NVARCHAR(200) NULL',
      'chain_root_id INT NULL',
      'undone_at DATETIME2 NULL',
      'undone_by NVARCHAR(200) NULL',
      'undo_reason NVARCHAR(500) NULL',
      'client_request_id NVARCHAR(64) NULL',
    ]) expect(t).toContain(col);
    expect(t).toMatch(/created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_b2b_created DEFAULT GETDATE\(\)/);
    expect(t).toMatch(/status NVARCHAR\(12\) NOT NULL CONSTRAINT DF_fc_b2b_status DEFAULT 'OPEN'/);
  });

  it.each([
    ['CK_fc_b2b_status', BACK_TO_BACK_STATUSES],
    ['CK_fc_b2b_reason', BACK_TO_BACK_REASON_CODES],
    ['CK_fc_b2b_closed_how', BACK_TO_BACK_CLOSED_HOW],
  ])('%s lists every vocabulary value', (name, values) => {
    const check = checkOf(name);
    expect(check).not.toBe('');
    for (const v of values) expect(check).toContain(`'${v}'`);
  });

  it('guards the stored photo URL to /uploads/', () => {
    expect(checkOf('CK_fc_b2b_photo_url')).toContain("photo_url IS NULL OR photo_url LIKE '/uploads/%'");
  });

  it('creates the four spec indexes, each guarded on its own table', () => {
    const expected: Record<string, string> = {
      IX_fc_b2b_status: '(status)',
      IX_fc_b2b_source_job: '(source_job_id)',
      IX_fc_b2b_b_job: '(b_job_id)',
      IX_fc_b2b_planned_status: '(planned_vehicle, status)',
    };
    for (const [name, cols] of Object.entries(expected)) {
      const stmt = find(`CREATE INDEX ${name}`);
      expect(stmt).toContain(`ON fc_back_to_back ${cols}`);
      expect(stmt).toContain(`name = '${name}' AND object_id = OBJECT_ID('fc_back_to_back')`);
    }
  });

  it('makes the confirm idempotent: unique (CCR, client_request_id) where set, guarded', () => {
    const stmt = find('CREATE UNIQUE INDEX UX_fc_b2b_client_request');
    expect(stmt).toContain('ON fc_back_to_back (created_by_mobile_user_id, client_request_id)');
    expect(stmt).toContain('WHERE client_request_id IS NOT NULL');
    expect(stmt).toContain(`name = 'UX_fc_b2b_client_request' AND object_id = OBJECT_ID('fc_back_to_back')`);
  });

  it('filtered OPEN-only indexes back the per-Submit ledger lookups (b_job_id / source_job_id), guarded', () => {
    const expected: Record<string, string> = {
      IX_fc_b2b_b_job_open: '(b_job_id)',
      IX_fc_b2b_source_job_open: '(source_job_id)',
    };
    for (const [name, cols] of Object.entries(expected)) {
      const stmt = find(`CREATE INDEX ${name} `);
      expect(stmt).toContain(`ON fc_back_to_back ${cols}`);
      expect(stmt).toContain("WHERE status = 'OPEN'");
      expect(stmt).toMatch(/^\s*IF NOT EXISTS/);
      expect(stmt).toContain(`name = '${name}' AND object_id = OBJECT_ID('fc_back_to_back')`);
    }
  });

  it('ends with the index the readiness check looks for', () => {
    expect(BACK_TO_BACK_DDL[BACK_TO_BACK_DDL.length - 1]).toContain('CREATE INDEX IX_fc_b2b_planned_status');
  });
});

describe('hasBackToBackTable', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    resetBackToBackTableCache();
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => errorSpy.mockRestore());

  it('checks the table and its last index', async () => {
    const t = exec(1);
    await expect(hasBackToBackTable(t.exec)).resolves.toBe(true);
    const text = String(t.query.mock.calls[0][0]);
    expect(text).toContain("OBJECT_ID('fc_back_to_back')");
    expect(text).toContain("name = 'IX_fc_b2b_planned_status'");
  });

  it('caches true: the second call does not query', async () => {
    const t = exec(1);
    await hasBackToBackTable(t.exec);
    await hasBackToBackTable(t.exec);
    expect(t.query).toHaveBeenCalledTimes(1);
  });

  it('does not cache false: re-checks until the table appears, warning once', async () => {
    const missing = exec(0);
    await expect(hasBackToBackTable(missing.exec)).resolves.toBe(false);
    await expect(hasBackToBackTable(missing.exec)).resolves.toBe(false);
    expect(missing.query).toHaveBeenCalledTimes(2);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(String(errorSpy.mock.calls[0][0])).toContain('scripts/add-back-to-back-table.ts');
    const ready = exec(1);
    await expect(hasBackToBackTable(ready.exec)).resolves.toBe(true);
  });

  it('reset clears the cache', async () => {
    const t = exec(1);
    await hasBackToBackTable(t.exec);
    resetBackToBackTableCache();
    await hasBackToBackTable(t.exec);
    expect(t.query).toHaveBeenCalledTimes(2);
  });
});
