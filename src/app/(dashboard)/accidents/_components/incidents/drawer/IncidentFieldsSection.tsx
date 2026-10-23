'use client';

import type { ReactNode } from 'react';
import CaseSection from '@/components/ui/case/CaseSection';
import type { CaseField, CaseFieldEditorProps } from '@/components/ui/case/caseFields';
import { DateField, DateTimeField } from '@/components/ui/form/DateField';
import Select from '@/components/ui/Select';
import { CASE_FIELDS, type CaseFieldKey } from '@/lib/accidents/casePatch';
import {
  CLAIM_OUTCOME_LABELS, CLAIM_STATUS_LABELS, CLAIMING_LABELS, COVERAGE_LABELS, optionsOf, SEVERITY_LABELS,
} from '@/lib/accidents/labels';
import type { IncidentCaseDto } from '@/lib/accidents/web/types';
import { fieldText } from './caseModel';
import { useIncidentEdit } from './useIncidentEdit';

const ENUM_OPTIONS: Partial<Record<CaseFieldKey, Array<{ value: string; label: string }>>> = {
  severity: optionsOf(SEVERITY_LABELS),
  coverage: optionsOf(COVERAGE_LABELS),
  claiming: optionsOf(CLAIMING_LABELS),
  claimStatus: optionsOf(CLAIM_STATUS_LABELS),
  claimOutcome: optionsOf(CLAIM_OUTCOME_LABELS),
};

const LONG_TEXT = new Set<CaseFieldKey>(['description', 'disputeReason']);

function editorFor(key: CaseFieldKey): CaseField['edit'] {
  const kind = CASE_FIELDS[key].kind;
  if (kind === 'enum') {
    const options = [{ value: '', label: 'Not set' }, ...(ENUM_OPTIONS[key] ?? [])];
    return {
      render: ({ id, label, value, onChange, disabled }: CaseFieldEditorProps) => (
        <Select id={id} label={label} options={options} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      ),
    };
  }
  if (kind === 'datetime') return { render: (p: CaseFieldEditorProps) => <DateTimeField id={p.id} label={p.label} value={p.value} onChange={p.onChange} disabled={p.disabled} /> };
  if (kind === 'date') return { render: (p: CaseFieldEditorProps) => <DateField id={p.id} label={p.label} value={p.value} onChange={p.onChange} disabled={p.disabled} /> };
  return { kind: LONG_TEXT.has(key) ? 'textarea' : 'text' };
}

/** A read-only extra row (computed values, links) shown under the section's fields. */
export interface ExtraField {
  key: string;
  label: string;
  value: ReactNode;
  wide?: boolean;
}

interface Props {
  title: string;
  kase: IncidentCaseDto;
  keys: readonly CaseFieldKey[];
  canEdit: boolean;
  refresh: () => Promise<void>;
  extra?: readonly ExtraField[];
  columns?: 2 | 3;
  children?: ReactNode;
}

/**
 * One titled block of incident fields: read view with labels (SGT dates,
 * vocabulary labels), Edit → typed controls, Save sends the changed keys only.
 */
export default function IncidentFieldsSection({ title, kase, keys, canEdit, refresh, extra = [], columns, children }: Props) {
  const edit = useIncidentEdit(kase, keys, refresh);
  const fields: CaseField[] = [
    ...keys.map((key) => {
      const text = fieldText(kase, key);
      return {
        key, label: CASE_FIELDS[key].label, wide: LONG_TEXT.has(key),
        // A node (not a string) so the read view always shows the refreshed label, never the raw edit value.
        value: text ? <span className="whitespace-pre-line">{text}</span> : '',
        edit: editorFor(key),
      };
    }),
    ...extra.map((x) => ({ key: x.key, label: x.label, value: x.value, wide: x.wide })),
  ];
  return (
    <CaseSection title={title} fields={fields} edit={edit} canEdit={canEdit} columns={columns}>
      {children}
    </CaseSection>
  );
}
