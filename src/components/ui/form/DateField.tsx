import type { InputHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import FormField from './FormField';
import { FieldShell } from './LockedAdornment';
import { CONTROL_CLS, NATIVE_FIELD_CLS } from './controlStyles';

interface DateFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
  id: string;
  label: string;
  /** 'yyyy-MM-dd' (date) or 'yyyy-MM-ddTHH:mm' (date-time), Singapore wall time. */
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  hint?: string;
  error?: string | null;
  className?: string;
}

function DateInput({ kind, id, label, value, onChange, required, hint, error, className, ...rest }: DateFieldProps & { kind: 'date' | 'datetime-local' }) {
  return (
    <FormField label={label} htmlFor={id} required={required} hint={hint} error={error} className={className}>
      <FieldShell locked={rest.disabled || rest.readOnly}>
        <input
          {...rest}
          id={id}
          type={kind}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          className={cn(CONTROL_CLS, NATIVE_FIELD_CLS, 'tabular-nums', error && 'border-[var(--color-danger)]')}
        />
      </FieldShell>
    </FormField>
  );
}

/**
 * Date picker (native `type="date"`, never free text). Value is a
 * Singapore-calendar 'yyyy-MM-dd' — use `todaySg()` from `@/lib/sgTime` for
 * defaults.
 */
export function DateField(props: DateFieldProps) {
  return <DateInput kind="date" {...props} />;
}

/**
 * Date-and-time picker (native `datetime-local`). Value is Singapore wall
 * time 'yyyy-MM-ddTHH:mm' — `nowSgDateTimeInput()` gives "now"; use
 * `legacyDateTimeText()` when the API column is legacy free text.
 */
export function DateTimeField(props: DateFieldProps) {
  return <DateInput kind="datetime-local" {...props} />;
}
