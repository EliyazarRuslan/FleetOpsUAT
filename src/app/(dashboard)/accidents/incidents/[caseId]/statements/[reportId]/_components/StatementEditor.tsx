'use client';

import Link from 'next/link';
import Button from '@/components/ui/Button';
import Page from '@/components/ui/Page';
import { STEPS } from '@/lib/accidents/mobile/steps';
import { caseHref } from '../_lib/editorModel';
import { useStatementEditor, type StatementEditor as Editor } from '../_lib/useStatementEditor';
import EditorHeader from './EditorHeader';
import StatusPanel from './StatusPanel';
import StepNav from './StepNav';
import StepPanel from './StepPanel';

function Gate({ caseId, text, role }: { caseId: string; text: string; role: 'alert' | 'status' }) {
  return (
    <Page>
      <section className="card mx-auto flex max-w-xl flex-col items-start gap-3 p-6">
        <p role={role} className="m-0 text-base text-charcoal">{text}</p>
        <Link href={caseHref(caseId)} className="interactive rounded text-sm font-semibold text-charcoal underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal">
          Back to the case
        </Link>
      </section>
    </Page>
  );
}

function StepFooter({ e }: { e: Editor }) {
  const next = STEPS[e.index + 1];
  const open = e.byStep[e.step].length;
  const showOpen = !e.locked && open > 0 && Boolean(e.common.errorAt(e.byStep[e.step][0].path));
  return (
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-warm-border)] pt-4">
      <Button variant="command" onClick={e.back} disabled={e.index === 0}>Back</Button>
      {showOpen && <p role="status" className="m-0 text-sm text-[var(--color-warning)]">{open} to fix on this step — you can come back to it.</p>}
      {next && <Button variant="primary" onClick={e.next}>Next: {next.label}</Button>}
    </footer>
  );
}

/** Office SAS entry: header, step nav on the left, the current step on the right. */
export default function StatementEditor({ caseId, reportId }: { caseId: string; reportId: string }) {
  const e = useStatementEditor(caseId, reportId);
  if (e.draft.loadError) return <Gate caseId={caseId} text={e.draft.loadError} role="alert" />;
  if (!e.draft.ready) return <Gate caseId={caseId} text="Loading the statement…" role="status" />;
  return (
    <Page>
      <EditorHeader e={e} />
      {e.locked && <StatusPanel e={e} />}
      <div className="grid items-start gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-4">
          <StepNav current={e.step} byStep={e.byStep} onGo={e.go} locked={e.locked} />
        </div>
        <section aria-labelledby="step-heading" className="flex max-w-3xl flex-col gap-4">
          <h2 id="step-heading" className="m-0 text-lg font-semibold text-charcoal">
            {e.index + 1}. {STEPS[e.index].label}
          </h2>
          <StepPanel e={e} />
          <StepFooter e={e} />
        </section>
      </div>
    </Page>
  );
}
