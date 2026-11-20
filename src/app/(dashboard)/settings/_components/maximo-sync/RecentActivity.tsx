'use client';

import type { MaximoSyncSummary } from '@/server/maximo/summary';
import { formatRelative } from '../../_lib/formatRelative';
import { ACTION_LABEL, MISSING } from './labels';

/** The log has no row id in the summary, so the key is the event's own fields plus its place. */
const rowKey = (r: MaximoSyncSummary['recent'][number], index: number) =>
  `${r.at}|${r.workshopJobId}|${r.action}|${index}`;

export default function RecentActivity({ recent }: { recent: MaximoSyncSummary['recent'] }) {
  if (recent.length === 0) {
    return <p className="card p-4 text-sm text-neutral-600">No activity yet.</p>;
  }
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[32rem] text-left text-sm">
        <caption className="sr-only">Recent Maximo sync activity</caption>
        <thead>
          <tr className="border-b border-[var(--color-warm-border)]">
            {['When', 'Job', 'What happened', 'Work order'].map((h) => (
              <th key={h} scope="col" className="label-th px-3 py-2.5">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {recent.map((r, i) => (
            <tr key={rowKey(r, i)} className="border-b border-neutral-100 last:border-0">
              <td className="px-3 py-2 whitespace-nowrap">
                <time dateTime={r.at} title={r.at}>{formatRelative(r.at)}</time>
              </td>
              <td className="px-3 py-2 break-all">{r.workshopJobId}</td>
              <td className="px-3 py-2">{ACTION_LABEL[r.action]}</td>
              <td className="px-3 py-2">{r.wonum ?? MISSING}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
