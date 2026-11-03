import { withUnit } from './dateValues';

interface FieldLabelProps {
  /** Sentence-case label, e.g. "Vehicle plate". */
  label: string;
  /** Unit shown in brackets after the label, e.g. "km" or "SGD". */
  unit?: string;
  required?: boolean;
  /** Links to the control; omit for groups and use `id` + aria-labelledby. */
  htmlFor?: string;
  id?: string;
  className?: string;
}

/**
 * The one field label: sentence case, unit in brackets, one required marker
 * (a danger-coloured asterisk). Field, Input, Textarea, Select, Combobox and
 * the date fields all render this, so every form reads the same.
 */
export default function FieldLabel({ label, unit, required, htmlFor, id, className }: FieldLabelProps) {
  const text = withUnit(label, unit);
  const marker = required ? (
    <span className="ml-0.5 text-[var(--status-danger-fg)]" aria-hidden="true">*</span>
  ) : null;
  if (!htmlFor) {
    return (
      <span id={id} className={`label-th block ${className ?? ''}`}>
        {text}
        {marker}
      </span>
    );
  }
  return (
    <label id={id} htmlFor={htmlFor} className={`label-th block ${className ?? ''}`}>
      {text}
      {marker}
    </label>
  );
}
