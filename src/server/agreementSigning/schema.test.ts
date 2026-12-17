import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AGREEMENT_SIGNING_DDL, agreementSigningReady, hasAgreementSigningSchema, resetAgreementSigningSchemaCache,
} from './schema';

describe('AGREEMENT_SIGNING_DDL', () => {
  it('guards each statement and scopes index guards to their tables', () => {
    for (const statement of AGREEMENT_SIGNING_DDL) {
      expect(statement).toMatch(/^IF (NOT EXISTS|OBJECT_ID\([^)]+\) IS NULL)/);
      const index = statement.match(/CREATE (?:UNIQUE )?INDEX (\w+) ON (\w+)/);
      if (index) expect(statement).toContain(`name = '${index[1]}' AND object_id = OBJECT_ID('${index[2]}')`);
    }
  });

  it('limits statuses and allows one active signing per job', () => {
    const ddl = AGREEMENT_SIGNING_DDL.join(' ').replace(/\s+/g, ' ');
    expect(ddl).toContain('CREATE TABLE fc_job_agreement_signings');
    expect(ddl).toContain("CHECK (status IN ('placing','awaiting','signed','unable','voided','replaced'))");
    expect(ddl).toContain("CHECK (stamp_status IS NULL OR stamp_status IN ('pending','done','failed'))");
    expect(ddl).toContain("CREATE UNIQUE INDEX UX_jas_job_active ON fc_job_agreement_signings (job_id) WHERE status IN ('placing','awaiting','signed','unable')");
  });

  it('keeps the NRIC suffix and alternate ID note in mutually exclusive branches', () => {
    const ddl = AGREEMENT_SIGNING_DDL[0].replace(/\s+/g, ' ');
    expect(ddl).toContain('signer_nric_last4 NVARCHAR(4) NULL');
    expect(ddl).toContain('signer_no_nric BIT NOT NULL CONSTRAINT DF_jas_no_nric DEFAULT 0');
    expect(ddl).toContain('signer_id_note NVARCHAR(40) NULL');
    expect(ddl).toContain('CONSTRAINT CK_jas_id_branch CHECK ((signer_no_nric = 0 AND signer_id_note IS NULL) OR (signer_no_nric = 1 AND signer_nric_last4 IS NULL))');
  });

  it('keeps indexed events independent of cancelled signing rows', () => {
    const ddl = AGREEMENT_SIGNING_DDL.join(' ');
    expect(ddl).not.toMatch(/FOREIGN KEY|REFERENCES/i);
    expect(ddl).toContain('CREATE TABLE fc_job_agreement_signing_events');
    expect(ddl).toContain('signing_id NVARCHAR(100)');
    expect(ddl).toContain('detail NVARCHAR(MAX)');
    expect(AGREEMENT_SIGNING_DDL.at(-1)).toContain('CREATE INDEX IX_jase_signing ON fc_job_agreement_signing_events (signing_id)');
  });
});

function probe(ready: number) {
  const query = vi.fn().mockResolvedValue({ recordset: [{ ready }] });
  const executor = { request: () => ({ query }) } as unknown as Parameters<typeof hasAgreementSigningSchema>[0];
  return { executor, query };
}

describe('agreement signing readiness', () => {
  afterEach(() => {
    resetAgreementSigningSchemaCache();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('checks both tables, the active signing index and the final event index', async () => {
    const { executor, query } = probe(1);
    await hasAgreementSigningSchema(executor);
    const sql = query.mock.calls[0][0].replace(/\s+/g, ' ');
    expect(sql).toContain("OBJECT_ID('fc_job_agreement_signings') IS NOT NULL");
    expect(sql).toContain("AND OBJECT_ID('fc_job_agreement_signing_events') IS NOT NULL");
    expect(sql).toContain("AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_jas_job_active' AND object_id = OBJECT_ID('fc_job_agreement_signings'))");
    expect(sql).toContain("AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_jase_signing' AND object_id = OBJECT_ID('fc_job_agreement_signing_events'))");
  });

  it('warns once, retries until ready and caches only success until reset', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { executor, query } = probe(0);
    expect(await hasAgreementSigningSchema(executor)).toBe(false);
    expect(await hasAgreementSigningSchema(executor)).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith('[agreement-signing] schema missing — run npx tsx scripts/add-agreement-signing.ts');
    query.mockResolvedValue({ recordset: [{ ready: 1 }] });
    expect(await hasAgreementSigningSchema(executor)).toBe(true);
    expect(await hasAgreementSigningSchema(executor)).toBe(true);
    expect(query).toHaveBeenCalledTimes(3);
    resetAgreementSigningSchemaCache();
    expect(await hasAgreementSigningSchema(executor)).toBe(true);
    expect(query).toHaveBeenCalledTimes(4);
  });

  it('skips the probe while disabled and requires the schema when enabled', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { executor, query } = probe(0);
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', '0');
    expect(await agreementSigningReady(executor)).toBe(false);
    expect(query).not.toHaveBeenCalled();
    vi.stubEnv('AGREEMENT_SIGNING_ENABLED', 'true');
    expect(await agreementSigningReady(executor)).toBe(false);
    query.mockResolvedValue({ recordset: [{ ready: 1 }] });
    expect(await agreementSigningReady(executor)).toBe(true);
  });
});
