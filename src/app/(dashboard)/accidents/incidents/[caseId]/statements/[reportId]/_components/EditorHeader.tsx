'use client';

import Link from 'next/link';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { caseHref, saveLabel, statusWord } from '../_lib/editorModel';
import type { StatementEditor } from '../_lib/useStatementEditor';

const SAVE_TONE = { idle: 'neutral', saving: 'info', saved: 'success', conflict: 'danger', error: 'danger' } as const;

function SaveStatus({ e }: { e: StatementEditor }) {
  const { save } = e.draft;
  if (e.locked) return null;
  const label = saveLabel(save.state);
  return (
    <div className="flex items-center gap-2">
      <span role="status" aria-live="polite" className="min-h-6">
        {label && <StatusBadge tone={SAVE_TONE[save.state]}>{label}</StatusBadge>}
      </span>
      {save.state === 'error' && (
        <Button size="sm" variant="command" onClick={() => void e.draft.flush()} aria-label="Retry saving the statement">Retry</Button>
      )}
    </div>
  );
}

/** Incident, plate, statement status, autosave state and the way back to the case. */
export default function EditorHeader({ e }: { e: StatementEditor }) {
  const dto = e.draft.dto;
  const word = dto ? statusWord(dto.status) : null;
  return (
    <header className="flex flex-col gap-3">
      <Link
        href={caseHref(e.caseId)}
        className="interactive w-fit rounded text-sm font-semibold text-charcoal underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
      >
        ← Back to the case
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="m-0 text-xs font-semibold uppercase tracking-[var(--tracking-eyebrow)] text-neutral-600">
            {dto?.incidentNo ?? 'Incident'}{dto?.vehicleNo ? ` · ${dto.vehicleNo}` : ''}
          </p>
          <h1 className="page-title m-0">Accident statement</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {word && <StatusBadge tone={word.tone}>{word.label}</StatusBadge>}
          <SaveStatus e={e} />
        </div>
      </div>
      {e.draft.save.state === 'conflict' && (
        <div role="alert" className="card flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-[var(--color-danger)] p-3 text-sm text-charcoal">
          <span>{e.draft.save.message}</span>
          <Button size="sm" variant="command" onClick={e.draft.reload}>Reload</Button>
        </div>
      )}
      {e.draft.save.state === 'error' && (
        <p role="alert" className="m-0 text-sm text-[var(--color-danger)]">{e.draft.save.message} Use Retry, or keep editing — it tries again.</p>
      )}
      {e.viewOnly && !e.locked && (
        <p role="status" className="m-0 text-sm text-neutral-700">You don&apos;t have permission to fill statements — view only.</p>
      )}
    </header>
  );
}
