'use client';

import FormField from '@/components/ui/form/FormField';
import { INPUT_CLS, TEXTAREA_CLS } from './formStyles';

interface JobTextFieldProps {
  id: string;
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  /** Multi-line (textarea) instead of a single-line input. */
  multiline?: boolean;
  type?: 'text' | 'email';
  placeholder?: string;
  maxLength?: number;
  hint?: string;
  className?: string;
}

/** A labelled text input / textarea for the job form sections. */
export default function JobTextField({ id, label, value, onChange, multiline, type = 'text', placeholder, maxLength, hint, className }: JobTextFieldProps) {
  return (
    <FormField label={label} htmlFor={id} hint={hint} className={className}>
      {multiline ? (
        <textarea id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} rows={2} maxLength={maxLength} placeholder={placeholder} className={TEXTAREA_CLS} />
      ) : (
        <input id={id} type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} maxLength={maxLength} placeholder={placeholder} className={INPUT_CLS} />
      )}
    </FormField>
  );
}
