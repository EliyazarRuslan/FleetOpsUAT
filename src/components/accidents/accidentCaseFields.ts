import { createElement, type ReactNode } from 'react';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import StatusBadge from '@/components/ui/StatusBadge';
import LookupCombobox from '@/components/ui/form/LookupCombobox';
import { DateField, DateTimeField } from '@/components/ui/form/DateField';
import { legacyDateTimeText } from '@/components/ui/form/dateValues';
import type { CaseField, CaseFieldEditorProps } from '@/components/ui/case/caseFields';
import { CLAIM_TYPE_OPTIONS, claimTypeLabel, claimTypeTone, registerOfSection } from '@/lib/accidentCases';
import { fmtDate } from '@/lib/format/date';
import { DETAIL_FIELDS, legacyDateTimeToInput, type AccidentFieldDef, type AccidentFieldGroup } from './accidentFields';
import { sectionLabel, sectionOptions } from './accidentLabels';
import type { AccidentEditableField, AccidentRow } from './types';

/**
 * CaseSection fields for the accident drawer, built from the shared
 * ACCIDENT_FIELDS list (same labels and order as "Log accident").
 */

type DetailDef = AccidentFieldDef & { key: AccidentEditableField };

export interface AccidentFieldContext {
  canEdit: (field: string) => boolean;
  /** CCE code → person name. */
  personName: (value: string | null | undefined) => string;
}

export const GROUP_TITLES: Record<AccidentFieldGroup, string> = {
  case: 'Case',
  workshop: 'Workshop and repair',
  billing: 'Billing and follow-up',
};

const groupDefs = (group: AccidentFieldGroup): DetailDef[] => DETAIL_FIELDS.filter((f) => f.group === group);

const isoDay = (value: string | null) => (value ? String(value).slice(0, 10) : '');

function editValue(def: DetailDef, row: AccidentRow): string {
  const raw = row[def.key];
  return def.input === 'date' ? isoDay(raw) : (raw ?? '').trim();
}

/** Starting values of a drawer section's fields, keyed by the PATCH field names. */
export function accidentEditValues(row: AccidentRow, group: AccidentFieldGroup): Record<string, string> {
  return Object.fromEntries(groupDefs(group).map((def) => [def.key, editValue(def, row)]));
}

function readValue(def: DetailDef, row: AccidentRow, ctx: AccidentFieldContext): ReactNode {
  const raw = (row[def.key] ?? '').trim();
  if (!raw) return '';
  if (def.key === 'claimType') return createElement(StatusBadge, { tone: claimTypeTone(raw), size: 'sm' }, claimTypeLabel(raw));
  if (def.key === 'section') return sectionLabel(raw);
  if (def.key === 'cce') return ctx.personName(raw);
  if (def.input === 'date') return fmtDate(isoDay(raw), raw);
  return raw;
}

type Option = { value: string; label: string };

/** Keep a stored value that is not in the list selectable, so editing never silently drops it. */
function withCurrent(options: Option[], value: string, label: (v: string) => string): Option[] {
  return value && !options.some((o) => o.value === value) ? [{ value, label: label(value) }, ...options] : options;
}

function selectOptions(key: AccidentEditableField, row: AccidentRow, value: string): Option[] {
  if (key === 'section') return withCurrent(sectionOptions(registerOfSection(row.section)), value, sectionLabel);
  return withCurrent(CLAIM_TYPE_OPTIONS, value, claimTypeLabel);
}

/** The accident date is legacy text ("13/07/2026 0930HRS"): a picker when it reads, else plain text. */
function dateTimeEditor(p: CaseFieldEditorProps): ReactNode {
  const picker = legacyDateTimeToInput(p.value);
  if (p.value && !picker) {
    return createElement(Input, { id: p.id, label: p.label, value: p.value, disabled: p.disabled, onChange: (e: { target: { value: string } }) => p.onChange(e.target.value) });
  }
  return createElement(DateTimeField, { id: p.id, label: p.label, value: picker, disabled: p.disabled, onChange: (v: string) => p.onChange(legacyDateTimeText(v)) });
}

type Editor = (p: CaseFieldEditorProps) => ReactNode;

function selectEditor(def: DetailDef, row: AccidentRow): Editor {
  return function renderSelect(p) {
    return createElement(Select, {
      id: p.id, label: p.label, value: p.value, disabled: p.disabled, placeholder: def.placeholder,
      options: selectOptions(def.key, row, p.value), onChange: (e) => p.onChange(e.target.value),
    });
  };
}

function lookupEditor(def: DetailDef): Editor {
  return function renderLookup(p) {
    return createElement(LookupCombobox, {
      id: p.id, label: p.label, value: p.value, disabled: p.disabled, kind: def.lookup ?? 'customer',
      allowFreeText: def.allowFreeText, placeholder: def.placeholder, onChange: (v: string) => p.onChange(v),
    });
  };
}

function dateEditor(p: CaseFieldEditorProps): ReactNode {
  return createElement(DateField, { id: p.id, label: p.label, value: p.value, disabled: p.disabled, onChange: p.onChange });
}

function editorFor(def: DetailDef, row: AccidentRow): Editor | undefined {
  if (def.input === 'select') return selectEditor(def, row);
  if (def.input === 'lookup') return lookupEditor(def);
  if (def.input === 'date') return dateEditor;
  if (def.input === 'datetime') return dateTimeEditor;
  return undefined;
}

function caseField(def: DetailDef, row: AccidentRow, ctx: AccidentFieldContext): CaseField {
  const field: CaseField = { key: def.key, label: def.label, value: readValue(def, row, ctx), wide: def.wide };
  if (!ctx.canEdit(def.key)) return field;
  const kind = def.input === 'textarea' ? 'textarea' : 'text';
  return { ...field, edit: { kind, render: editorFor(def, row) } };
}

/** One drawer section's fields; fields this role may not edit stay read-only in edit mode. */
export function accidentSectionFields(row: AccidentRow, group: AccidentFieldGroup, ctx: AccidentFieldContext): CaseField[] {
  return groupDefs(group).map((def) => caseField(def, row, ctx));
}

/** Read-only lifecycle dates and days in workshop. */
export function accidentProgressFields(row: AccidentRow): CaseField[] {
  const days = row.daysInWs == null ? '' : `${row.daysInWs} day${row.daysInWs === 1 ? '' : 's'}${row.dateReturn ? ' · returned' : ''}`;
  return [
    { key: 'daysInWs', label: 'Days in workshop', value: days },
    { key: 'repairDoneAt', label: 'Repair done', value: row.repairDoneAt ? fmtDate(row.repairDoneAt) : '' },
    { key: 'billedAt', label: 'Billed', value: row.billedAt ? fmtDate(row.billedAt) : '' },
    { key: 'mxClosedAt', label: 'MX closed', value: row.mxClosedAt ? fmtDate(row.mxClosedAt) : '' },
  ];
}
