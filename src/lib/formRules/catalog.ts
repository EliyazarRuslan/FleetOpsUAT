/**
 * Required-field rules — the catalog of form fields an admin may make
 * mandatory or optional from Settings → Required Fields.
 *
 * Client-safe: pure data + helpers. The DB only stores OVERRIDES
 * (fc_form_field_rules); anything not overridden uses `defaultRequired`.
 * Fields marked `locked` are always required and cannot be toggled (core
 * identity the rest of the system depends on).
 * Spec: docs/superpowers/specs/2026-10-02-action-taken-required-fields-design.md
 */

export type FormKey = 'mobile-breakdown-report' | 'mobile-detailing-job';

export interface FormFieldSpec {
  key: string;
  label: string;
  defaultRequired: boolean;
  /** Always required; the toggle is disabled. */
  locked?: boolean;
  /** Short hint shown under the label in Settings. */
  hint?: string;
}

export interface FormSpec {
  key: FormKey;
  label: string;
  description: string;
  fields: FormFieldSpec[];
}

export const FORM_RULES_CATALOG: readonly FormSpec[] = [
  {
    key: 'mobile-breakdown-report',
    label: 'Breakdown / Accident report (mobile)',
    description: 'The SRT report filed from the phone when attending a breakdown.',
    fields: [
      { key: 'jobType', label: 'Job Type', defaultRequired: true, locked: true },
      { key: 'callTakenBy', label: 'Call Taken By', defaultRequired: true },
      { key: 'model', label: 'Model', defaultRequired: true },
      { key: 'company', label: 'Company', defaultRequired: true },
      { key: 'location', label: 'Location', defaultRequired: true },
      { key: 'breakdownDetails', label: 'Breakdown Details', defaultRequired: true },
      { key: 'actionTaken', label: 'Action Taken', defaultRequired: true, hint: 'What the SRT did on site' },
      { key: 'remarks', label: 'Remarks', defaultRequired: true },
      { key: 'replacementNeeded', label: 'Replacement Needed', defaultRequired: true, hint: 'Yes / No' },
      { key: 'workshop', label: 'Workshop', defaultRequired: false },
      { key: 'towingVendor', label: 'Towing Vendor', defaultRequired: false },
    ],
  },
  {
    key: 'mobile-detailing-job',
    label: 'Detailing / Recovery job form (mobile)',
    description: 'The CCR / SRT job form submitted from the phone.',
    fields: [
      { key: 'vehicleNumber', label: 'Vehicle Number', defaultRequired: true, locked: true },
      { key: 'jobPic', label: 'Job PIC', defaultRequired: true },
      { key: 'actionTaken', label: 'Action Taken', defaultRequired: true, hint: 'What was done on the job' },
      { key: 'remarks', label: 'Remarks', defaultRequired: false },
    ],
  },
];

/** Effective rules: form → field → required. */
export type FormRules = Record<string, Record<string, boolean>>;

/** Overrides as stored: form → field → required. */
export type FormRuleOverrides = Record<string, Record<string, boolean>>;

export function findFormSpec(formKey: string): FormSpec | undefined {
  return FORM_RULES_CATALOG.find((f) => f.key === formKey);
}

export function findFieldSpec(formKey: string, fieldKey: string): FormFieldSpec | undefined {
  return findFormSpec(formKey)?.fields.find((f) => f.key === fieldKey);
}

/** Catalog defaults with overrides laid over; locked fields ignore overrides. */
export function effectiveRules(overrides: FormRuleOverrides = {}): FormRules {
  const rules: FormRules = {};
  for (const form of FORM_RULES_CATALOG) {
    const byField: Record<string, boolean> = {};
    for (const field of form.fields) {
      const override = overrides[form.key]?.[field.key];
      byField[field.key] = field.locked ? true : override ?? field.defaultRequired;
    }
    rules[form.key] = byField;
  }
  return rules;
}

/** Catalog defaults alone — what the app enforces before the rules query has loaded. */
export const DEFAULT_FORM_RULES: FormRules = effectiveRules();

/**
 * Is `fieldKey` required on `formKey`? Fields outside the catalog fall back
 * to `fallback` so a hard-coded rule in a form keeps working unchanged.
 */
export function isRequired(rules: FormRules | undefined, formKey: FormKey, fieldKey: string, fallback = false): boolean {
  const value = (rules ?? DEFAULT_FORM_RULES)[formKey]?.[fieldKey];
  return value ?? fallback;
}

/** A blank answer: empty/whitespace string, null, undefined, or an unanswered Yes/No. */
export function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/**
 * Catalog fields on `formKey` that are required and blank in `values`
 * (keyed by field key). The form adds its own non-catalog checks on top.
 */
export function missingRequired(rules: FormRules | undefined, formKey: FormKey, values: Record<string, unknown>): string[] {
  const spec = findFormSpec(formKey);
  if (!spec) return [];
  return spec.fields
    .filter((f) => isRequired(rules, formKey, f.key) && isBlank(values[f.key]))
    .map((f) => f.key);
}
