'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import SettingsSection from '@/components/settings/SettingsSection';
import Button from '@/components/ui/Button';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { preopenQcEnabledInBrowserBundle } from '@/lib/preopen/flag';
import { ENFORCEMENT_MODES, type EnforcementMode } from '@/lib/preopen/types';
import { TableRowSkeleton } from './skeletons';

const ENDPOINT = '/api/settings/preopen-qc';
const QUERY_KEY = ['settings', 'preopen-qc'] as const;

/** Mirrors NUMBER_SETTINGS in src/server/appSettings.ts (a server-only module);
 *  the API re-validates, so these only stop an obviously bad Save. */
const BOUNDS = {
  tyreMaxAgeYears: { min: 1, max: 20 },
  treadReplaceMm: { min: 1.6, max: 10 },
} as const;

type NumberKey = keyof typeof BOUNDS;

interface PreopenQcSettings {
  enforcement: EnforcementMode;
  tyreMaxAgeYears: number;
  treadReplaceMm: number;
  /** Fixed by law — shown, never edited. */
  legalTreadMm: number;
}

type SettingsPatch = Partial<Pick<PreopenQcSettings, 'enforcement' | NumberKey>>;

const MODE_LABEL: Record<EnforcementMode, string> = { warn: 'Warn', block: 'Block' };
const MODE_OPTIONS = ENFORCEMENT_MODES.map((value) => ({ value, label: MODE_LABEL[value] }));
const isMode = (v: string): v is EnforcementMode => (ENFORCEMENT_MODES as readonly string[]).includes(v);

type Body = { success?: boolean; data?: PreopenQcSettings; error?: string };

async function call(init?: RequestInit): Promise<PreopenQcSettings> {
  const res = await fetch(ENDPOINT, init);
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as Body;
    throw new Error(failed.error ?? 'Pre-open settings are unavailable');
  }
  const body = (await res.json().catch(() => ({}))) as Body;
  if (!body.success || !body.data) throw new Error(body.error ?? 'Pre-open settings are unavailable');
  return body.data;
}

/** A typed threshold → its number, or null while it is blank, non-numeric or out of range. */
function parseThreshold(key: NumberKey, text: string): number | null {
  const n = text.trim() === '' ? Number.NaN : Number(text);
  const { min, max } = BOUNDS[key];
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/** Settings → Pre-open QC (spec 2026-11-02 §9, decision E2). Hidden while the flag is off. */
export default function PreopenQcSection() {
  if (!preopenQcEnabledInBrowserBundle()) return null;
  return <PreopenQcPane />;
}

function PreopenQcPane() {
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: () => call() });
  const saved = query.data;
  return (
    <SettingsSection
      eyebrow="Pre-open QC"
      title="Pre-open readiness"
      description="How strictly a rental handover needs a QC-passed pre-open check, and when the pre-open flags a tyre for replacement."
    >
      {query.isError && <ErrorInlineAlert message={query.error instanceof Error ? query.error.message : 'Pre-open settings are unavailable'} />}
      {query.isLoading && (
        <div className="card" aria-busy="true" aria-label="Loading pre-open settings">
          {Array.from({ length: 3 }).map((_, i) => <TableRowSkeleton key={i} cols={2} />)}
        </div>
      )}
      {saved && <PreopenQcForm key={`${saved.enforcement}|${saved.tyreMaxAgeYears}|${saved.treadReplaceMm}`} saved={saved} />}
    </SettingsSection>
  );
}

interface FormProps {
  saved: PreopenQcSettings;
}

interface Draft {
  enforcement: EnforcementMode;
  ageText: string;
  treadText: string;
}

/** Only the keys whose valid draft value differs from the saved one. */
function buildPatch(saved: PreopenQcSettings, draft: Draft, age: number | null, tread: number | null): SettingsPatch {
  return {
    ...(draft.enforcement !== saved.enforcement ? { enforcement: draft.enforcement } : {}),
    ...(age !== null && age !== saved.tyreMaxAgeYears ? { tyreMaxAgeYears: age } : {}),
    ...(tread !== null && tread !== saved.treadReplaceMm ? { treadReplaceMm: tread } : {}),
  };
}

/** Holds only the user's edits (null = untouched, so the saved value shows). The form is
 *  remounted (via key) whenever the saved values change, which clears the edits. */
function useDraft(saved: PreopenQcSettings) {
  const [edits, setEdits] = useState<Partial<Draft>>({});
  const draft: Draft = {
    enforcement: saved.enforcement,
    ageText: String(saved.tyreMaxAgeYears),
    treadText: String(saved.treadReplaceMm),
    ...edits,
  };
  const edit = (patch: Partial<Draft>) => setEdits((prev) => ({ ...prev, ...patch }));
  return { draft, edit };
}

function useSavePreopenSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsPatch) =>
      call({ method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }),
    onSuccess: (data) => {
      queryClient.setQueryData(QUERY_KEY, data);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast.success('Pre-open settings saved');
    },
  });
}

interface EnforcementFieldProps {
  value: EnforcementMode;
  disabled: boolean;
  onChange: (value: EnforcementMode) => void;
}

function EnforcementField({ value, disabled, onChange }: EnforcementFieldProps) {
  return (
    <div className="space-y-1.5">
      <Select
        id="preopen-enforcement"
        label="Handover enforcement"
        options={MODE_OPTIONS}
        value={value}
        disabled={disabled}
        className="max-w-xs"
        onChange={(e) => { if (isMode(e.target.value)) onChange(e.target.value); }}
      />
      <p className="text-xs text-neutral-500">
        Warn lets deliveries go ahead and logs them. Block stops a delivery without a QC-passed pre-open; a manager can override.
      </p>
    </div>
  );
}

interface ThresholdFieldsProps {
  ageText: string;
  treadText: string;
  ageValid: boolean;
  treadValid: boolean;
  disabled: boolean;
  onAge: (value: string) => void;
  onTread: (value: string) => void;
}

const rangeHint = (key: NumberKey) => `Between ${BOUNDS[key].min} and ${BOUNDS[key].max}`;

function ThresholdFields({ ageText, treadText, ageValid, treadValid, disabled, onAge, onTread }: ThresholdFieldsProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Input
        id="preopen-tyre-max-age"
        type="number"
        inputMode="decimal"
        label="Replace tyres older than"
        unit="years"
        min={BOUNDS.tyreMaxAgeYears.min}
        max={BOUNDS.tyreMaxAgeYears.max}
        step={1}
        value={ageText}
        disabled={disabled}
        onChange={(e) => onAge(e.target.value)}
        error={ageValid ? undefined : rangeHint('tyreMaxAgeYears')}
        hint="Counted from the tyre's DOT week and year."
      />
      <Input
        id="preopen-tread-replace"
        type="number"
        inputMode="decimal"
        label="Replace tread below"
        unit="mm"
        min={BOUNDS.treadReplaceMm.min}
        max={BOUNDS.treadReplaceMm.max}
        step={0.1}
        value={treadText}
        disabled={disabled}
        onChange={(e) => onTread(e.target.value)}
        error={treadValid ? undefined : rangeHint('treadReplaceMm')}
        hint="Tread below the legal minimum always fails."
      />
    </div>
  );
}

function PreopenQcForm({ saved }: FormProps) {
  const { draft, edit } = useDraft(saved);
  const save = useSavePreopenSettings();
  const age = parseThreshold('tyreMaxAgeYears', draft.ageText);
  const tread = parseThreshold('treadReplaceMm', draft.treadText);
  const patch = buildPatch(saved, draft, age, tread);
  const canSave = age !== null && tread !== null && Object.keys(patch).length > 0 && !save.isPending;

  return (
    <div className="card space-y-5 p-4">
      <EnforcementField
        value={draft.enforcement}
        disabled={save.isPending}
        onChange={(value) => edit({ enforcement: value })}
      />
      <ThresholdFields
        ageText={draft.ageText}
        treadText={draft.treadText}
        ageValid={age !== null}
        treadValid={tread !== null}
        disabled={save.isPending}
        onAge={(value) => edit({ ageText: value })}
        onTread={(value) => edit({ treadText: value })}
      />
      <p className="text-xs text-neutral-500">
        Legal minimum tread: {saved.legalTreadMm} mm (fixed by law, not a setting).
      </p>
      {save.isError && <ErrorInlineAlert message={save.error instanceof Error ? save.error.message : 'Could not save'} />}
      <div className="flex justify-end">
        <Button type="button" variant="primary" size="sm" disabled={!canSave} loading={save.isPending} onClick={() => save.mutate(patch)}>
          Save pre-open settings
        </Button>
      </div>
    </div>
  );
}
