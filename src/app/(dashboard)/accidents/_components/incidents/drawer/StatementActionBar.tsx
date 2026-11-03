'use client';

import Link from 'next/link';
import Button from '@/components/ui/Button';
import { fileHref, statementEditorHref } from '../../../_lib/incidentApi';
import type { StatementActions } from './statementModel';

interface StatementActionBarProps {
  caseId: string;
  reportId: string;
  actions: StatementActions;
  makingPdf: boolean;
  onMakePdf: () => void;
  onEmail: () => void;
  onVoid: () => void;
}

const LINK = 'interactive inline-flex h-8 items-center rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 text-xs font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2';

/** The statement's actions; each shows only when the statement state and role allow it. */
export default function StatementActionBar({ caseId, reportId, actions, makingPdf, onMakePdf, onEmail, onVoid }: StatementActionBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {actions.openPdf && <a href={fileHref.pdf(caseId, reportId)} target="_blank" rel="noopener noreferrer" className={LINK}>Open PDF</a>}
      {actions.openFullPdf && (
        <a href={fileHref.fullPdf(caseId, reportId)} target="_blank" rel="noopener noreferrer" className={LINK} title="Shows full NRICs — each open is recorded in History">
          PDF with NRIC
        </a>
      )}
      {actions.makePdf && <Button variant="command" size="sm" loading={makingPdf} onClick={onMakePdf}>Make PDF</Button>}
      {actions.continueDraft && <Link href={statementEditorHref(caseId, reportId)} className={LINK}>Continue in office</Link>}
      {actions.email && <Button variant="command" size="sm" onClick={onEmail}>Email</Button>}
      {actions.void && <Button variant="ghost" size="sm" onClick={onVoid} className="text-[var(--status-danger-fg)]">Void</Button>}
    </div>
  );
}
