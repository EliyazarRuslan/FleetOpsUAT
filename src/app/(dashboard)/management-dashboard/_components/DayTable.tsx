'use client';

import { useState } from 'react';
import type { JobRow, JobsBucket } from '@/lib/managementDashboard/types';
import { dayTableAria } from '../_lib/dailyJobs.helpers';
import { int } from '../_lib/format';
import JobRowsList from './JobRowsList';
import PctBar from './PctBar';

const HEADS = ['Period', 'D', 'R', 'Created', 'Done', 'Canc', 'Fail', 'Open'];

interface RowProps {
  bucket: JobsBucket;
  rows: JobRow[] | undefined;
  expanded: boolean;
  onToggle: () => void;
}

/** One period row plus, when open, the jobs behind it. */
function DayRow({ bucket, rows, expanded, onToggle }: RowProps) {
  const canExpand = Boolean(rows?.length);
  const cells = [bucket.createdDetailing, bucket.createdRecovery, bucket.created, bucket.completed, bucket.cancelled, bucket.failed, bucket.open];

  return (
    <>
      <tr className="border-t border-[var(--color-warm-border)]">
        <th scope="row" className="py-2 pl-3 pr-2 text-left text-xs font-semibold text-charcoal">
          {canExpand ? (
            <button type="button" onClick={onToggle} aria-expanded={expanded} className="interactive rounded-sm px-1 py-0.5 text-left hover:text-[var(--color-primary-accessible)]">
              <span aria-hidden className="mr-1 inline-block w-2 text-neutral-400">{expanded ? '▾' : '▸'}</span>
              {bucket.label}
            </button>
          ) : (
            <span className="pl-4">{bucket.label}</span>
          )}
        </th>
        {cells.map((value, index) => (
          <td key={HEADS[index + 1]} className="px-2 py-2 text-right text-xs tabular-nums text-neutral-600">{int(value)}</td>
        ))}
        <td className="py-2 pl-2 pr-3 text-right text-xs"><PctBar value={bucket.completionPct} /></td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={HEADS.length + 1} className="bg-[var(--color-neutral-50)] p-0">
            <JobRowsList rows={rows ?? []} />
          </td>
        </tr>
      )}
    </>
  );
}

interface Props {
  buckets: JobsBucket[];
  jobsByBucket: Record<string, JobRow[]>;
}

/** Per-period counts, with day rows opening onto the jobs behind them. */
export default function DayTable({ buckets, jobsByBucket }: Props) {
  const [open, setOpen] = useState<string | null>(null);

  if (buckets.length === 0) return <p className="py-10 text-center text-xs text-neutral-400">No jobs in this window</p>;

  return (
    <div className="max-h-[420px] overflow-auto">
      <table className="w-full min-w-[40rem] border-collapse" aria-label={dayTableAria(buckets)}>
        <thead className="dash-sticky-head sticky top-0 z-10">
          <tr>
            {HEADS.map((head, index) => (
              <th key={head} scope="col" className={`label-th px-2 py-2 ${index === 0 ? 'pl-3 text-left' : 'text-right'}`}>{head}</th>
            ))}
            <th scope="col" className="label-th py-2 pl-2 pr-3 text-right">Completion</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((bucket) => (
            <DayRow
              key={bucket.key}
              bucket={bucket}
              rows={jobsByBucket[bucket.key]}
              expanded={open === bucket.key}
              onToggle={() => setOpen(open === bucket.key ? null : bucket.key)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
