import type { ReactNode } from 'react';

/** One label/value in a CaseSection. */
export interface CaseField {
  /** Field key; the label defaults to fieldLabel(key) ("jobPic" → "Job PIC"). */
  key: string;
  label?: string;
  /** Read view. Empty values (null, '', '—') hide the field. */
  value: ReactNode;
  /** Span the full grid width (addresses, remarks). */
  wide?: boolean;
  /** Present = editable in edit mode; the draft value comes from useCaseEdit. */
  edit?: {
    kind?: 'text' | 'textarea' | 'tel' | 'email' | 'date';
    /** Custom control (select, date picker, lookup) — it draws its own label. */
    render?: (props: CaseFieldEditorProps) => ReactNode;
  };
}

/** What a custom field editor receives in edit mode. */
export interface CaseFieldEditorProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}

const EMPTY_TEXT = new Set(['', '—', '-']);

/** Null, undefined, false and blank / dash-only strings count as empty. */
export function isEmptyValue(value: ReactNode): boolean {
  if (value === null || value === undefined || value === false) return true;
  if (typeof value === 'string') return EMPTY_TEXT.has(value.trim());
  return false;
}
