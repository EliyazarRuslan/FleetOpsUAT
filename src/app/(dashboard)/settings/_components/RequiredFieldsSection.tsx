'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import { fmtSgDateTime } from '@/lib/sgTime';

interface RuleField {
  key: string;
  label: string;
  hint: string | null;
  required: boolean;
  defaultRequired: boolean;
  locked: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
}

interface RuleForm {
  key: string;
  label: string;
  description: string;
  fields: RuleField[];
}

/** Parse the `{ success, data, error }` envelope; a non-2xx carries its message in the body. */
async function readEnvelope<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `${fallback} (HTTP ${res.status})`);
  }
  const json = (await res.json()) as { success?: boolean; data?: T; error?: string };
  if (!json.success || json.data === undefined) throw new Error(json.error ?? fallback);
  return json.data;
}

async function fetchRules(): Promise<RuleForm[]> {
  return readEnvelope<RuleForm[]>(await fetch('/api/settings/form-rules'), 'Failed to load required-field rules');
}

/** Accessible switch — the only control on this screen, so it is styled here. */
function RequiredToggle({ checked, disabled, label, onChange }: { checked: boolean; disabled: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`${label} required`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`interactive relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
        checked ? 'border-[var(--color-primary-dark)] bg-[var(--color-primary)]' : 'border-[var(--color-warm-border)] bg-neutral-200'
      }`}
    >
      <span
        aria-hidden
        className={`inline-block size-5 rounded-full bg-[var(--color-white)] shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`}
      />
    </button>
  );
}

function FieldRow({ form, field, onToggle, busy }: { form: RuleForm; field: RuleField; onToggle: (formKey: string, fieldKey: string, required: boolean) => void; busy: boolean }) {
  const changed = field.required !== field.defaultRequired;
  return (
    <li className="flex items-center gap-4 border-t border-[var(--color-warm-border)] py-3 first:border-t-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">
          {field.label}
          {field.locked && (
            <span className="ml-2 rounded-sm bg-neutral-100 px-1.5 py-px text-3xs font-bold uppercase tracking-label text-neutral-500">Always required</span>
          )}
          {!field.locked && changed && (
            <span className="ml-2 rounded-sm bg-[var(--color-primary-100)] px-1.5 py-px text-3xs font-bold uppercase tracking-label text-[var(--color-primary-accessible)]">
              Changed · default {field.defaultRequired ? 'required' : 'optional'}
            </span>
          )}
        </p>
        <p className="text-xs text-neutral-500">
          {field.hint ?? (field.required ? 'Must be filled before submit' : 'Optional')}
          {field.updatedBy && field.updatedAt && (
            <span className="text-neutral-400"> · set by {field.updatedBy}, {fmtSgDateTime(field.updatedAt)}</span>
          )}
        </p>
      </div>
      <span className={`w-16 text-right text-xs font-semibold ${field.required ? 'text-[var(--color-primary-accessible)]' : 'text-neutral-400'}`}>
        {field.required ? 'Required' : 'Optional'}
      </span>
      <RequiredToggle
        checked={field.required}
        disabled={field.locked || busy}
        label={`${form.label} — ${field.label}`}
        onChange={(next) => onToggle(form.key, field.key, next)}
      />
    </li>
  );
}

/**
 * Settings → Required Fields. Admin decides which form fields are mandatory
 * on the mobile forms (and the web surfaces that mirror them). Saves on
 * toggle; the phone picks it up on its next rules fetch.
 */
export default function RequiredFieldsSection() {
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const { data, isLoading, isError } = useQuery({ queryKey: ['settings-form-rules'], queryFn: fetchRules });

  const save = useMutation({
    mutationFn: async (v: { formKey: string; fieldKey: string; required: boolean }) => {
      const res = await fetch('/api/settings/form-rules', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(v) });
      await readEnvelope(res, 'Failed to save');
      return v;
    },
    onMutate: async (v) => {
      // Optimistic flip so the switch answers the tap at once.
      await queryClient.cancelQueries({ queryKey: ['settings-form-rules'] });
      const previous = queryClient.getQueryData<RuleForm[]>(['settings-form-rules']);
      queryClient.setQueryData<RuleForm[]>(['settings-form-rules'], (old) =>
        old?.map((f) => (f.key === v.formKey ? { ...f, fields: f.fields.map((x) => (x.key === v.fieldKey ? { ...x, required: v.required } : x)) } : f)),
      );
      setError('');
      return { previous };
    },
    onError: (err, _v, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(['settings-form-rules'], ctx.previous);
      setError(err instanceof Error ? err.message : 'Failed to save');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['settings-form-rules'] }),
  });

  return (
    <SettingsSection
      eyebrow="Forms"
      title="Required Fields"
      description="Choose which fields must be filled before a form can be submitted. Applies to the mobile forms and the web screens that mirror them; changes reach phones within a minute."
    >
      {error && <p role="alert" className="mb-3 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">{error}</p>}
      {isLoading && <p className="text-sm text-neutral-500">Loading…</p>}
      {isError && <p className="text-sm text-[var(--status-danger-fg)]">Could not load required-field rules.</p>}
      <div className="space-y-5">
        {(data ?? []).map((form) => (
          <section key={form.key} aria-labelledby={`rules-${form.key}`} className="rounded-xl border border-[var(--color-warm-border)] bg-surface-raised">
            <header className="border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-4 py-3">
              <h3 id={`rules-${form.key}`} className="text-sm font-semibold text-ink">{form.label}</h3>
              <p className="text-xs text-neutral-500">{form.description}</p>
            </header>
            <ul className="px-4">
              {form.fields.map((field) => (
                <FieldRow key={field.key} form={form} field={field} busy={save.isPending} onToggle={(formKey, fieldKey, required) => save.mutate({ formKey, fieldKey, required })} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </SettingsSection>
  );
}
