'use client';

import { useState, type FormEvent } from 'react';
import Button from '@/components/ui/Button';
import { EMPTY_NEW_USER, newUserErrors, type NewVendorUser } from './vendorUsers.helpers';

interface AddVendorUserFormProps {
  saving: boolean;
  /** Resolves true when the user was created, so the form can clear. */
  onCreate: (values: NewVendorUser) => Promise<boolean>;
}

const inputCls = 'w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-charcoal transition-colors hover:border-[var(--color-warm-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal aria-[invalid=true]:border-[var(--status-danger-fg)]';

/** Keep browsers and password managers from offering to save or fill these fields. */
const NO_AUTOFILL = { autoComplete: 'off', 'data-1p-ignore': true, 'data-lpignore': 'true' } as const;

/** Inline "Add user" form; the server issues the temporary password. */
export default function AddVendorUserForm({ saving, onCreate }: AddVendorUserFormProps) {
  const [values, setValues] = useState<NewVendorUser>(EMPTY_NEW_USER);
  const [submitted, setSubmitted] = useState(false);
  const errors = submitted ? newUserErrors(values) : {};

  const set = (key: keyof NewVendorUser) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(newUserErrors(values)).length > 0) return;
    if (await onCreate(values)) {
      setValues(EMPTY_NEW_USER);
      setSubmitted(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate autoComplete="off" aria-label="Add vendor user" className="card space-y-3 p-4">
      <p className="label-th">Add user</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="vu-username" label="Username (email)" error={errors.username} required>
          <input id="vu-username" type="email" {...NO_AUTOFILL} value={values.username} onChange={set('username')}
            aria-invalid={Boolean(errors.username)} aria-describedby={errors.username ? 'vu-username-err' : undefined} className={inputCls} />
        </FormField>
        <FormField id="vu-display" label="Display name" error={errors.displayName} required>
          <input id="vu-display" {...NO_AUTOFILL} value={values.displayName} onChange={set('displayName')}
            aria-invalid={Boolean(errors.displayName)} aria-describedby={errors.displayName ? 'vu-display-err' : undefined} className={inputCls} />
        </FormField>
        <div className="sm:col-span-2">
          <FormField id="vu-email" label="Contact email (defaults to username)" error={errors.email}>
            <input id="vu-email" type="email" {...NO_AUTOFILL} value={values.email} onChange={set('email')}
              aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'vu-email-err' : undefined} className={inputCls} />
          </FormField>
        </div>
      </div>
      <div className="flex justify-end">
        <Button type="submit" size="sm" loading={saving}>Add user</Button>
      </div>
    </form>
  );
}

function FormField({ id, label, error, required, children }: {
  id: string; label: string; error?: string; required?: boolean; children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="label-th mb-1 block">
        {label}{required && <span className="text-[var(--status-danger-fg)]"> *</span>}
      </label>
      {children}
      {error && <p id={`${id}-err`} className="mt-1 text-xs text-[var(--status-danger-fg)]">{error}</p>}
    </div>
  );
}
