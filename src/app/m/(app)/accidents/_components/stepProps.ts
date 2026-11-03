import type { DraftForm, NricMasks } from '@/lib/accidents/mobile/draft';
import type { Issue } from '@/lib/accidents/mobile/steps';
import type { AccidentDraft } from './useAccidentDraft';

/** What every SAS step screen receives. */
export interface StepProps {
  form: DraftForm;
  masks: NricMasks;
  set: AccidentDraft['setSection'];
  /** The message for a field path once the CCR has tried to move on (else undefined). */
  errorAt: (path: string) => string | undefined;
  disabled: boolean;
}

/** Field-error lookup over the step's issues, shown only after an attempt to continue. */
export function errorLookup(issues: readonly Issue[], show: boolean): StepProps['errorAt'] {
  const byPath = new Map(issues.map((i) => [i.path, i.message]));
  return (path) => (show ? byPath.get(path) : undefined);
}

/** Merge a patch into one section of the form. */
export function patchSection<K extends keyof DraftForm>(form: DraftForm, set: StepProps['set'], key: K, patch: Partial<NonNullable<DraftForm[K]>>): void {
  set(key, { ...(form[key] as object), ...patch } as DraftForm[K]);
}
