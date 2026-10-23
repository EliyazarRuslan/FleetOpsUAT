'use client';

import Link from 'next/link';
import Button from '@/components/ui/Button';
import { fileHref } from '@/app/(dashboard)/accidents/_lib/incidentApi';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { StaffStatementDto } from '@/lib/accidents/web/types';
import { caseHref } from '../_lib/editorModel';
import type { StatementEditor } from '../_lib/useStatementEditor';

const LINK = 'interactive inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-semibold text-charcoal underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal';

const ROLE: Record<string, string> = { DRIVER: 'Driver', POLICYHOLDER: 'Policyholder', WITNESS: 'Witness' };

function Signatures({ list }: { list: StaffStatementDto['signatures'] }) {
  if (list.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-neutral-700">
      {list.map((s) => (
        <li key={`${s.role}-${s.signedAt}`}>
          {ROLE[s.role] ?? s.role}{s.name ? ` · ${s.name}` : ''} — {fmtSgDateTime(s.signedAt)}
        </li>
      ))}
    </ul>
  );
}

function PdfActions({ e }: { e: StatementEditor }) {
  const { flow, caseId, reportId } = e;
  const ready = flow.pdfReady ?? e.draft.dto?.hasPdf ?? false;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {ready
        ? <a href={fileHref.pdf(caseId, reportId)} target="_blank" rel="noopener noreferrer" className={LINK}>Open PDF</a>
        : <Button variant="primary" loading={flow.pdfBusy} onClick={() => void flow.makePdf()}>Make PDF</Button>}
      <Link href={caseHref(caseId)} className={LINK}>Back to the case</Link>
      {flow.pdfError && <p role="alert" className="m-0 w-full text-sm text-[var(--color-danger)]">{flow.pdfError}</p>}
    </div>
  );
}

/** Signed (here or before) or cancelled: what happened, and the PDF. */
export default function StatusPanel({ e }: { e: StatementEditor }) {
  const dto = e.draft.dto;
  if (dto?.status === 'VOID') {
    return (
      <section aria-labelledby="status-heading" className="card flex flex-col gap-2 border-l-4 border-l-[var(--color-warm-border)] p-4">
        <h2 id="status-heading" className="m-0 text-base font-semibold text-charcoal">This statement was cancelled</h2>
        {dto.voidReason && <p className="m-0 text-sm text-neutral-700">Reason: {dto.voidReason}</p>}
        <p className="m-0 text-sm text-neutral-700">It is shown read-only.</p>
        <Link href={caseHref(e.caseId)} className={`${LINK} w-fit`}>Back to the case</Link>
      </section>
    );
  }
  const signedAt = dto?.signedAt ? fmtSgDateTime(dto.signedAt) : null;
  return (
    <section aria-labelledby="status-heading" className="card flex flex-col gap-3 border-l-4 border-l-[var(--color-success)] p-4">
      <h2 id="status-heading" className="m-0 text-base font-semibold text-charcoal">
        Statement signed{signedAt ? ` · ${signedAt}` : ''}
      </h2>
      <p className="m-0 text-sm text-neutral-700">It is locked. Changes now go through a new statement.</p>
      <Signatures list={dto?.signatures ?? []} />
      <PdfActions e={e} />
    </section>
  );
}
