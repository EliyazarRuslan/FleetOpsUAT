'use client';

import Link from 'next/link';
import { useState } from 'react';
import Button from '@/components/ui/Button';
import TablePager from '@/components/ui/TablePager';
import { PlateCell } from '@/components/ui/table';
import { fmtDateTime } from '@/lib/format/date';
import { caseRecordNeedsClosing } from '../_lib/caseStatus';
import { closedCasesHeading, CLOSED_PAGE_SIZE, type ClosedCasesMeta } from '../_lib/closedCases';
import type { BreakdownCase } from '../_lib/types';
import { CaseStatusBadge } from './CaseCells';

function EvidenceThumbs({ photos }: { photos: NonNullable<BreakdownCase['mobilePhotos']> }) {
  if (photos.length === 0) return null;
  return (
    <div className="flex items-center gap-1">
      {photos.slice(0, 4).map((p) => (
        <a
          key={p.id}
          href={p.url}
          target="_blank"
          rel="noopener noreferrer"
          className="block size-9 overflow-hidden rounded border border-neutral-200 hover:ring-2 hover:ring-primary"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- evidence thumbnail served from /public/uploads */}
          <img src={p.url} alt="Mobile evidence" className="size-full object-cover" loading="lazy" /> {/* react-doctor-disable-line react-doctor/nextjs-no-img-element -- user-uploaded evidence thumbnail from /public/uploads; fixed-size, no responsive srcset needed */}
        </a>
      ))}
      {photos.length > 4 && <span className="text-xs text-neutral-500">+{photos.length - 4}</span>}
    </div>
  );
}

function ClosedCaseRow({ breakdownCase: c, closing, onCloseCase }: {
  breakdownCase: BreakdownCase; closing: boolean; onCloseCase: (c: BreakdownCase) => void;
}) {
  const plate = c.vehicle.vehicleNumber;
  return (
    <li className="card flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
      <PlateCell plate={plate} className="text-sm" />
      <span className="min-w-0 flex-1 truncate text-sm text-neutral-500" title={c.summary}>{c.summary}</span>
      <EvidenceThumbs photos={c.mobilePhotos ?? []} />
      <CaseStatusBadge breakdownCase={c} />
      <span className="whitespace-nowrap text-xs tabular-nums text-neutral-500">
        {c.resolvedAt ? `Closed ${fmtDateTime(c.resolvedAt)}` : `Reported ${fmtDateTime(c.reportedAt)}`}
      </span>
      {caseRecordNeedsClosing(c) && (
        // Its planner job finished elsewhere, but the case record (and the
        // vehicle's Breakdown status) is still open — let the CCE close it.
        <Button size="compact" variant="command" loading={closing} onClick={() => onCloseCase(c)} aria-label={`Close case record for ${plate}`}>
          Close record
        </Button>
      )}
    </li>
  );
}

interface ClosedCasesProps {
  /** Resolved and cancelled cases after search/status filtering, newest first. */
  cases: BreakdownCase[];
  meta: ClosedCasesMeta | null;
  /** A closed status is selected in the filter — show the list expanded. */
  forceOpen: boolean;
  closingCaseId: string | null;
  onCloseCase: (c: BreakdownCase) => void;
}

/** Closed history (resolved + cancelled), collapsed by default and paged —
 *  the heading count always matches the rows the pager walks through. */
export default function ClosedCases({ cases, meta, forceOpen, closingCaseId, onCloseCase }: ClosedCasesProps) {
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState(1);
  if (cases.length === 0) return null;
  const open = expanded || forceOpen;
  const pageCount = Math.ceil(cases.length / CLOSED_PAGE_SIZE);
  const current = Math.min(page, pageCount);
  const shown = cases.slice((current - 1) * CLOSED_PAGE_SIZE, current * CLOSED_PAGE_SIZE);
  const heading = closedCasesHeading(cases, meta);

  return (
    <section aria-label="Closed cases">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setExpanded(!open)}
          className="interactive rounded text-sm font-semibold text-neutral-500 hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
        >
          {open ? 'Hide' : 'Show'} {heading.title}
          {heading.note && <span className="font-normal"> · {heading.note}</span>}
        </button>
        <Link href="/recovery-completed" className="interactive rounded text-sm font-semibold text-charcoal underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal">
          Completed jobs in Recovery Completed →
        </Link>
      </div>
      {open && (
        <div className="mt-3">
          <p className="mb-2 text-xs text-neutral-500">Newest first, by closing date (reported date when no closing date was recorded).</p>
          <ul className="space-y-2">
            {shown.map((c) => (
              <ClosedCaseRow key={c.id} breakdownCase={c} closing={closingCaseId === c.id} onCloseCase={onCloseCase} />
            ))}
          </ul>
          <TablePager page={current} pageCount={pageCount} onPage={setPage} total={cases.length} pageSize={CLOSED_PAGE_SIZE} label="closed cases" />
        </div>
      )}
    </section>
  );
}
