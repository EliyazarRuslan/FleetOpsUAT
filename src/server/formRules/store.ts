/**
 * fc_form_field_rules access — the admin overrides behind Settings →
 * Required Fields. A missing table (migration not yet run) reads as "no
 * overrides" so every form keeps its catalog defaults.
 * Spec: docs/superpowers/specs/2026-10-02-action-taken-required-fields-design.md
 */
import { getPool, getReadPool, sql } from '@/lib/db';
import { effectiveRules, findFieldSpec, type FormRuleOverrides, type FormRules } from '@/lib/formRules/catalog';

export interface FormRuleRow {
  form_key: string;
  field_key: string;
  required: boolean;
  updated_by: string | null;
  updated_at: Date | string;
}

const MISSING_TABLE = /fc_form_field_rules/i;

export async function loadFormRuleRows(): Promise<FormRuleRow[]> {
  try {
    const pool = await getReadPool();
    const res = await pool.request().query<FormRuleRow>(
      'SELECT form_key, field_key, required, updated_by, updated_at FROM fc_form_field_rules',
    );
    return res.recordset;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (MISSING_TABLE.test(message) && /invalid object/i.test(message)) {
      console.error('[form-rules] fc_form_field_rules missing — run scripts/add-action-taken-and-form-rules.ts; using catalog defaults');
      return [];
    }
    throw err;
  }
}

export function rowsToOverrides(rows: readonly FormRuleRow[]): FormRuleOverrides {
  const out: FormRuleOverrides = {};
  for (const r of rows) {
    (out[r.form_key] ??= {})[r.field_key] = Boolean(r.required);
  }
  return out;
}

/** Catalog defaults with the stored overrides applied. */
export async function loadEffectiveFormRules(): Promise<FormRules> {
  return effectiveRules(rowsToOverrides(await loadFormRuleRows()));
}

export class FormRuleError extends Error {}

/** Upsert one override. Throws FormRuleError for unknown or locked fields. */
export async function saveFormRule(formKey: string, fieldKey: string, required: boolean, updatedBy: string): Promise<void> {
  const spec = findFieldSpec(formKey, fieldKey);
  if (!spec) throw new FormRuleError('Unknown form field');
  if (spec.locked) throw new FormRuleError(`${spec.label} is always required`);
  const pool = await getPool();
  await pool
    .request()
    .input('form', sql.VarChar(60), formKey)
    .input('field', sql.VarChar(60), fieldKey)
    .input('required', sql.Bit, required)
    .input('by', sql.NVarChar(255), updatedBy.slice(0, 255))
    .query(`
      MERGE fc_form_field_rules AS t
      USING (SELECT @form AS form_key, @field AS field_key) AS s
        ON t.form_key = s.form_key AND t.field_key = s.field_key
      WHEN MATCHED THEN UPDATE SET required = @required, updated_by = @by, updated_at = GETDATE()
      WHEN NOT MATCHED THEN INSERT (form_key, field_key, required, updated_by, updated_at)
        VALUES (@form, @field, @required, @by, GETDATE());
    `);
}
