'use client';

import { MediaThumb } from '@/components/ui/MediaThumb';
import type { StaffStatementDto } from '@/lib/accidents/web/types';
import { fileHref } from '../../../_lib/incidentApi';
import { statementFileView } from './attachmentModel';

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2';
const THUMB = `interactive block size-16 overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] ${FOCUS}`;

/** Sketch thumbnail and the statement's own files, each opening in a new tab (NRIC documents: audited, or restricted). */
export default function StatementFiles({ caseId, statement, canReveal }: { caseId: string; statement: StaffStatementDto; canReveal: boolean }) {
  const files = statement.attachments.map((a) => ({ id: a.id, view: statementFileView(caseId, statement.id, a, canReveal) }));
  if (!statement.hasSketch && files.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Sketch and files">
      {statement.hasSketch && (
        <li>
          <a href={fileHref.sketch(caseId, statement.id)} target="_blank" rel="noopener noreferrer" className={THUMB} aria-label="Open the accident sketch in a new tab">
            <MediaThumb url={fileHref.sketch(caseId, statement.id)} alt="Accident sketch" />
          </a>
        </li>
      )}
      {files.map(({ id, view }) => (
        <li key={id}>
          {view.kind === 'missing' || view.kind === 'restricted' ? (
            <span className={`${THUMB} flex items-center justify-center p-1 text-center text-xs text-neutral-500`} title={view.kind === 'restricted' ? 'Needs NRIC access' : undefined}>
              {view.kind === 'restricted' ? `${view.name} · NRIC access only` : view.name}
            </span>
          ) : (
            <a href={view.href} target="_blank" rel="noopener noreferrer" className={`${THUMB} flex items-center justify-center p-1 text-center text-xs text-neutral-600`} aria-label={`Open ${view.name} in a new tab${view.kind === 'nric' ? ' (shows an NRIC, recorded in History)' : ''}`}>
              {view.kind === 'image' ? <MediaThumb url={view.href} alt={view.name} /> : <span className="line-clamp-3 break-all">{view.name}</span>}
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
