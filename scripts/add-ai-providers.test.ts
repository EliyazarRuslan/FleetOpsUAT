import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The script runs its migration on import, so this reads the SQL as text.
const source = readFileSync(path.join(__dirname, 'add-ai-providers.ts'), 'utf8');
const squash = (sql: string) => sql.replace(/\s+/g, ' ');
const sql = squash(source);

describe('add-ai-providers migration: general_chat CHECK on existing tables', () => {
  it('widens an existing usage CHECK only when it lacks general_chat', () => {
    expect(sql).toMatch(
      /IF EXISTS \( SELECT 1 FROM sys\.check_constraints WHERE name = N'CK_fc_ai_provider_assignments_usage' AND parent_object_id = OBJECT_ID\(N'fc_ai_provider_assignments'\) AND definition NOT LIKE N'%general\[_\]chat%' \)/,
    );
  });

  it('drops and re-adds the constraint with all three usages', () => {
    expect(sql).toContain('ALTER TABLE fc_ai_provider_assignments DROP CONSTRAINT CK_fc_ai_provider_assignments_usage;');
    expect(sql).toMatch(
      /ALTER TABLE fc_ai_provider_assignments (WITH CHECK )?ADD CONSTRAINT CK_fc_ai_provider_assignments_usage CHECK \(usage IN \(N'ops_assistant', N'insights_chat', N'general_chat'\)\);/,
    );
  });

  it('adds the constraint when the table exists without it, and is wrapped in a transaction', () => {
    expect(sql).toMatch(/IF OBJECT_ID\(N'fc_ai_provider_assignments', N'U'\) IS NOT NULL AND NOT EXISTS \( SELECT 1 FROM sys\.check_constraints WHERE name = N'CK_fc_ai_provider_assignments_usage'/);
    const widen = sql.slice(sql.indexOf("definition NOT LIKE N'%general[_]chat%'"));
    expect(widen).toMatch(/BEGIN TRAN;.*DROP CONSTRAINT.*ADD CONSTRAINT.*COMMIT;/);
  });

  it('runs the widening after the guarded CREATE TABLE and documents it', () => {
    expect(sql.indexOf("IF OBJECT_ID(N'fc_ai_provider_assignments', N'U') IS NULL")).toBeLessThan(sql.indexOf('DROP CONSTRAINT CK_fc_ai_provider_assignments_usage'));
    expect(source).toMatch(/created before general_chat/i);
  });
});
