'use client';

import { fmtDateTime } from '@/lib/format/date';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePeopleDirectory } from '@/hooks/usePeopleDirectory';
import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import SaveBar from '@/components/ui/SaveBar';
import { stageFlag, withoutKeys, type StagedFlags } from '../_lib/staging';
import { useSettingsUnsavedGuard } from '../_lib/settingsNavigation';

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
      className="interactive dashboard-touch group/switch inline-flex w-11 shrink-0 items-center rounded-full disabled:cursor-not-allowed"
    >
      <span aria-hidden className={`inline-flex h-6 w-11 items-center rounded-full border transition-colors group-disabled/switch:border-warm-border group-disabled/switch:bg-disabled-bg ${
        checked ? 'group-enabled/switch:border-[var(--color-primary-dark)] group-enabled/switch:bg-[var(--color-primary)]' : 'group-enabled/switch:border-[var(--color-warm-border)] group-enabled/switch:bg-neutral-200'
      }`}>
        <span
          aria-hidden
          className={`inline-block size-5 rounded-full ${disabled ? 'bg-disabled-fg shadow-none' : 'bg-[var(--color-white)] shadow'} transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`}
        />
      </span>
    </button>
  );
}

function FieldRow({ form, field, onToggle, busy }: { form: RuleForm; field: RuleField; onToggle: (formKey: string, fieldKey: string, required: boolean) => void; busy: boolean }) {
  const changed = field.required !== field.defaultRequired;
  // Settings is super_admin only, so web users are readable here.
  const people = usePeopleDirectory({ includeWebUsers: true });
  return (
    <li className="flex items-center gap-4 border-t border-[var(--color-warm-border)] py-3 first:border-t-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">
          {field.label}
          {field.locked && (
            // polish-allow:uppercase Tiny required badge.
            <span className="ml-2 rounded-sm bg-neutral-100 px-1.5 py-px text-3xs font-bold uppercase tracking-label text-neutral-500">Always required</span>
          )}
          {!field.locked && changed && (
            <span className="ml-2 rounded-sm bg-[var(--color-primary-100)] px-1.5 py-px text-3xs font-bold text-[var(--color-primary-accessible)]">
              Changed · default {field.defaultRequired ? 'required' : 'optional'}
            </span>
          )}
        </p>
        <p className="text-xs text-neutral-500">
          {field.hint ?? (field.required ? 'Must be filled before submit' : 'Optional')}
          {field.updatedBy && field.updatedAt && (
            <span className="text-neutral-500"> · set by {people.name(field.updatedBy)}, {fmtDateTime(field.updatedAt)}</span>
          )}
        </p>
      </div>
      <span className={`w-16 text-right text-xs font-semibold ${field.required ? 'text-[var(--color-primary-accessible)]' : 'text-neutral-500'}`}>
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

const RULES_KEY = ['settings-form-rules'];
const ruleKey = (formKey: string, fieldKey: string) => `${formKey}::${fieldKey}`;

/** Saved rules with staged toggles laid over them (new objects only). */
function overlayRules(forms: RuleForm[], staged: StagedFlags): RuleForm[] {
  return forms.map((form) => ({
    ...form,
    fields: form.fields.map((f) => {
      const next = staged[ruleKey(form.key, f.key)];
      return next === undefined ? f : { ...f, required: next };
    }),
  }));
}

async function putRule(key: string, required: boolean): Promise<void> {
  const [formKey, fieldKey] = key.split('::');
  const res = await fetch('/api/settings/form-rules', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ formKey, fieldKey, required }),
  });
  await readEnvelope(res, 'Failed to save');
}

/** Staged toggles for the Required Fields screen: held locally until save(). */
function useStagedRules(saved: RuleForm[] | undefined) {
  const queryClient = useQueryClient();
  const [staged, setStaged] = useState<StagedFlags>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggle = (formKey: string, fieldKey: string, required: boolean) => {
    const savedValue = saved?.find((f) => f.key === formKey)?.fields.find((x) => x.key === fieldKey)?.required;
    setStaged((prev) => stageFlag(prev, ruleKey(formKey, fieldKey), required, savedValue));
  };

  const save = async () => {
    setSaving(true);
    try {
      const entries = Object.entries(staged);
      const results = await Promise.allSettled(entries.map(([key, required]) => putRule(key, required)));
      const ok = entries.flatMap(([key], i) => (results[i].status === 'fulfilled' ? [key] : []));
      const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      await queryClient.invalidateQueries({ queryKey: RULES_KEY });
      setStaged((prev) => withoutKeys(prev, ok));
      setError(failed ? (failed.reason instanceof Error ? failed.reason.message : 'Failed to save') : '');
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setStaged({});
    setError('');
  };

  return { forms: saved ? overlayRules(saved, staged) : undefined, count: Object.keys(staged).length, saving, error, toggle, save, discard };
}

/**
 * Settings → Required Fields. Admin decides which form fields are mandatory
 * on the mobile forms (and the web surfaces that mirror them). Toggles are
 * staged until Save; the phone picks them up on its next rules fetch.
 */
export default function RequiredFieldsSection() {
  const { data, isLoading, isError } = useQuery({ queryKey: RULES_KEY, queryFn: fetchRules });
  const rules = useStagedRules(data);
  useSettingsUnsavedGuard(rules.count > 0);

  return (
    <SettingsSection
      eyebrow="Forms"
      title="Required Fields"
      description="Choose which fields must be filled before a form can be submitted. Changes are held until you press Save, then reach phones within a minute. Applies to the mobile forms and the web screens that mirror them."
    >

      {isLoading && <p className="text-sm text-neutral-500">Loading…</p>}
      {isError && <p className="text-sm text-[var(--status-danger-fg)]">Could not load required-field rules.</p>}
      <div className="space-y-5">
        {(rules.forms ?? []).map((form) => (
          <section key={form.key} aria-labelledby={`rules-${form.key}`} className="rounded-xl border border-[var(--color-warm-border)] bg-surface-raised">
            <header className="border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-4 py-3">
              <h3 id={`rules-${form.key}`} className="text-sm font-semibold text-ink">{form.label}</h3>
              <p className="text-xs text-neutral-500">{form.description}</p>
            </header>
            <ul className="px-4">
              {form.fields.map((field) => (
                <FieldRow key={field.key} form={form} field={field} busy={rules.saving} onToggle={rules.toggle} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      <SaveBar mode="staged" count={rules.count} saving={rules.saving} error={rules.error || null} onSave={() => void rules.save()} onDiscard={rules.discard} />
    </SettingsSection>
  );
}
