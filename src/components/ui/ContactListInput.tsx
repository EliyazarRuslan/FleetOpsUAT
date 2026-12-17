'use client';

import { cn } from '@/lib/utils';
import { FieldShell } from './form/LockedAdornment';
import { NATIVE_FIELD_CLS } from './form/controlStyles';
import Input from '@/components/ui/Input';
import { joinContacts, MAX_CONTACTS, splitContacts } from '@/lib/contacts';

const TRAILING_SEPARATOR = /[\/,;\n]\s*$/;

interface ContactListInputProps {
  /** Stored string ("9123 / 8123"); the component edits it as rows. */
  value: string;
  onChange: (joined: string) => void;
  idPrefix: string;
  label?: string;
  /** `web` = plain inputs styled by the caller's classes; `mobile` = ui/Input lg. */
  variant?: 'web' | 'mobile';
  inputClassName?: string;
  labelClassName?: string;
  disabled?: boolean;
}

/**
 * Repeatable contact-number rows over one stored string. Rows are edited
 * positionally; blanks drop out when joined so an emptied row disappears on
 * the next render of the parent's value.
 */
export default function ContactListInput({
  value,
  onChange,
  idPrefix,
  label = 'Contact Number',
  variant = 'web',
  inputClassName,
  labelClassName,
  disabled,
}: ContactListInputProps) {
  const rows = splitContacts(value);
  // Always offer one editable row, even when the stored string is empty. A
  // trailing separator ("9123 / ", from Add) is a blank row the user is about
  // to type into; splitContacts drops blanks, so restore it here.
  const pendingBlank = rows.length > 0 && rows.length < MAX_CONTACTS && TRAILING_SEPARATOR.test(value);
  const editable = rows.length === 0 ? [''] : pendingBlank ? [...rows, ''] : rows;
  const canAdd = editable.length < MAX_CONTACTS && editable[editable.length - 1].trim() !== '';

  const update = (idx: number, next: string) => {
    const copy = [...editable];
    copy[idx] = next;
    onChange(joinContactsKeepingBlank(copy, idx));
  };
  const remove = (idx: number) => onChange(joinContacts(editable.filter((_, i) => i !== idx)));
  const add = () => onChange(`${joinContacts(editable)} / `);

  return (
    <div>
      {label && (
        <label className={labelClassName} htmlFor={`${idPrefix}-contact-0`}>
          {label}{editable.length > 1 ? ` (${editable.length})` : ''}
        </label>
      )}
      <div className="flex flex-col gap-2">
        {editable.map((row, idx) => (
          <ContactRow
            key={idx} // react-doctor-disable-line react-doctor/no-array-index-as-key -- rows are positional edits over one string; no stable identity exists
            id={`${idPrefix}-contact-${idx}`}
            value={row}
            variant={variant}
            inputClassName={inputClassName}
            disabled={disabled}
            removable={editable.length > 1}
            onChange={(v) => update(idx, v)}
            onRemove={() => remove(idx)}
          />
        ))}
      </div>
      {canAdd && !disabled && (
        <button
          type="button"
          onClick={add}
          className="interactive touch-hit mt-1.5 text-xs font-semibold contact-add text-primary-accessible hover:underline"
        >
          + Add another number
        </button>
      )}
    </div>
  );
}

/** Join while preserving a trailing blank row the user is still typing into. */
function joinContactsKeepingBlank(rows: string[], editedIdx: number): string {
  const joined = joinContacts(rows);
  const editedIsLastAndBlank = editedIdx === rows.length - 1 && rows[editedIdx].trim() === '';
  return editedIsLastAndBlank && rows.length > 1 ? `${joined} / ` : joined;
}

function ContactRow({
  id,
  value,
  variant,
  inputClassName,
  disabled,
  removable,
  onChange,
  onRemove,
}: {
  id: string;
  value: string;
  variant: 'web' | 'mobile';
  inputClassName?: string;
  disabled?: boolean;
  removable: boolean;
  onChange: (v: string) => void;
  onRemove: () => void;
}) {
  const input =
    variant === 'mobile' ? (
      <Input id={id} inputSize="lg" type="tel" inputMode="tel" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Contact number" disabled={disabled} aria-label="Contact number" />
    ) : (
      <FieldShell locked={disabled}>
        <input
          id={id}
          type="tel"
          inputMode="tel"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(inputClassName, NATIVE_FIELD_CLS, !inputClassName && '[--field-padding:0px]')}
          disabled={disabled}
          aria-label="Contact number"
        />
      </FieldShell>
    );
  return (
    <div className="flex items-center gap-2">
      <div className={cn('min-w-0 flex-1', variant === 'web' && !inputClassName && '[&>[data-locked]]:w-max')}>
        {input}
      </div>
      {removable && !disabled && (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove this number"
          className="interactive touch-hit flex size-9 shrink-0 items-center justify-center rounded-full text-decor dashboard:text-neutral-500 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)] dashboard:hover:text-[var(--status-danger-fg)]"
        >
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
}
