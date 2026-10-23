'use client';

import StatusWordBadge from '@/components/mobile/kit/StatusWordBadge';
import VisitProgress from '@/components/mobile/kit/VisitProgress';
import { buildWorkflow } from '@/lib/mobile/workflows';
import { WORK_STATUS, type StatusWord } from '@/lib/mobile/statusLanguage';
import { STEPS } from '@/lib/accidents/mobile/steps';
import type { AccidentDraft, SaveState } from './useAccidentDraft';

const SAVED: StatusWord = { label: 'Saved', tone: 'success', detail: 'The office has the latest version of this draft.' };
const CONFLICT: StatusWord = { label: 'Changed elsewhere', tone: 'danger', detail: 'Reload the statement to continue.' };

function saveWord(state: SaveState, nricPending: boolean): StatusWord | null {
  if (state === 'saving') return WORK_STATUS.sending;
  if (state === 'on-phone') return WORK_STATUS['saved-on-phone'];
  if (state === 'error') return WORK_STATUS['needs-retry'];
  if (state === 'conflict') return CONFLICT;
  if (state === 'saved' && !nricPending) return SAVED;
  return null;
}

interface WizardChromeProps {
  stepIndex: number;
  incidentNo: string | null;
  draft: AccidentDraft;
}

/** Progress through the seven steps, plus the draft's save state in statusLanguage words. */
export default function WizardChrome({ stepIndex, incidentNo, draft }: WizardChromeProps) {
  const word = saveWord(draft.save.state, draft.nricPending);
  return (
    <div className="flex flex-col gap-2 px-4 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-mobile-label font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-neutral-600">
          {incidentNo ?? 'New incident'}
        </p>
        <span aria-live="polite">{word && <StatusWordBadge word={word} />}</span>
      </div>
      <VisitProgress compact workflow={buildWorkflow('Accident statement progress', STEPS, stepIndex)} />
      {draft.save.state === 'conflict' && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-lg bg-[var(--color-cream)] p-3 text-mobile-support text-charcoal">
          <span>{draft.save.message}</span>
          <button type="button" onClick={draft.reload} className="interactive min-h-11 rounded-lg px-3 font-semibold underline">Reload</button>
        </div>
      )}
      {draft.nricPending && draft.save.state === 'on-phone' && (
        <p role="status" className="m-0 text-mobile-support text-[var(--color-warning)]">
          You are offline. The NRIC you typed stays in this screen only — keep it open until it saves, or type it again later.
        </p>
      )}
    </div>
  );
}
