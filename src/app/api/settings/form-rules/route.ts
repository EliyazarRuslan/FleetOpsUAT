import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import { logActionAudit } from '@/server/audit';
import { FORM_RULES_CATALOG, effectiveRules } from '@/lib/formRules/catalog';
import { FormRuleError, loadFormRuleRows, rowsToOverrides, saveFormRule } from '@/server/formRules/store';

/**
 * Settings → Required Fields (super_admin).
 *
 * GET — every catalog form with its fields and the effective rule
 *       (override wins, else default), plus who/when last changed each.
 * PUT — { formKey, fieldKey, required } upserts one override. Locked
 *       fields are rejected. Mobile picks the change up on its next
 *       /api/mobile/form-rules fetch.
 */

const putSchema = z.object({
  formKey: z.string().min(1).max(60),
  fieldKey: z.string().min(1).max(60),
  required: z.boolean(),
});

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);
    const rows = await loadFormRuleRows();
    const overrides = rowsToOverrides(rows);
    const rules = effectiveRules(overrides);
    const meta = new Map(rows.map((r) => [`${r.form_key}::${r.field_key}`, r]));
    const forms = FORM_RULES_CATALOG.map((form) => ({
      key: form.key,
      label: form.label,
      description: form.description,
      fields: form.fields.map((f) => {
        const row = meta.get(`${form.key}::${f.key}`);
        return {
          key: f.key,
          label: f.label,
          hint: f.hint ?? null,
          required: rules[form.key][f.key],
          defaultRequired: f.defaultRequired,
          locked: f.locked === true,
          updatedBy: row?.updated_by ?? null,
          updatedAt: row ? new Date(row.updated_at).toISOString() : null,
        };
      }),
    }));
    return NextResponse.json({ success: true, data: forms });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.error('[settings form-rules GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load required-field rules' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
    }
    const { formKey, fieldKey, required } = parsed.data;
    try {
      await saveFormRule(formKey, fieldKey, required, user.email);
    } catch (err) {
      if (err instanceof FormRuleError) return NextResponse.json({ success: false, error: err.message }, { status: 400 });
      throw err;
    }
    await logActionAudit(user, {
      action: 'UPDATE',
      module: 'settings',
      recordTable: 'fc_form_field_rules',
      recordId: `${formKey}::${fieldKey}`,
      newValue: JSON.stringify({ required }),
      summary: `Required-field rule: ${formKey}.${fieldKey} → ${required ? 'required' : 'optional'}`,
    });
    return NextResponse.json({ success: true, data: { formKey, fieldKey, required } });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.error('[settings form-rules PUT]', error);
    return NextResponse.json({ success: false, error: 'Failed to save required-field rule' }, { status: 500 });
  }
}
