import type { LookupKind } from '@/components/ui/form/LookupCombobox';
import { missingFields } from '@/components/ui/form/missingFields';

/** One field of the field-driven create modal (`CreateVehicleModal`). */
export interface CreateFieldDef {
  key: string;
  /** Sentence case. */
  label: string;
  required?: boolean;
  /** 'lookup' = searchable master list (see `lookup`); 'datetime' = date + time picker. */
  type?: 'text' | 'date' | 'datetime' | 'number' | 'select' | 'lookup';
  options?: { value: string; label: string }[];
  /** Select only: start empty (no first-option default) so the user must choose. */
  noDefault?: boolean;
  /** Which master list a 'lookup' field searches. */
  lookup?: LookupKind;
  /** Lookup only: accept a value outside the master list (explicit "Use 'x'" row). */
  allowFreeText?: boolean;
  /** Unit in the label: "km", "SGD". */
  unit?: string;
  /** Help line under the control. */
  hint?: string;
  /** Hint shown inside the empty control, e.g. an expected format. */
  placeholder?: string;
  /** Format check for a filled-in value: an inline error message, or null when valid. */
  validate?: (value: string) => string | null;
  /** Shape the value for the API (e.g. a picker value → the column's legacy text format). */
  toPayload?: (value: string) => string;
  /** Also send the value under these keys (one form field feeding several API columns). */
  mirrorTo?: readonly string[];
}

/** Labels of required fields still empty, in form order. */
export function missingCreateFields(fields: readonly CreateFieldDef[], form: Record<string, string>): string[] {
  return missingFields(fields.filter((f) => f.required).map((f) => ({ label: f.label, value: form[f.key] })));
}

/** POST body: empty values omitted so API defaults apply; numbers cast; `toPayload` applied. */
export function createPayload(fields: readonly CreateFieldDef[], form: Record<string, string>): Record<string, string | number> {
  const body: Record<string, string | number> = {};
  for (const f of fields) {
    const raw = (form[f.key] ?? '').trim();
    if (!raw) continue;
    if (f.type === 'number') body[f.key] = Number(raw);
    else body[f.key] = f.toPayload ? f.toPayload(raw) : raw;
    for (const key of f.mirrorTo ?? []) body[key] = body[f.key];
  }
  return body;
}
