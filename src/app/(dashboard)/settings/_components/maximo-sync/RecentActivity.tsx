'use client';

import type { MaximoSyncSummary } from '@/server/maximo/summary';
import { formatRelative } from '../../_lib/formatRelative';
import { ACTION_LABEL, ACTIONS_WITH_REASON, MISSING, NO_PLATE } from './labels';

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
            {['When', 'Vehicle', 'What happened', 'Work order'].map((h) => (
              <th key={h} scope="col" className="label-th px-3 py-2.5">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {recent.map((r) => (
            <tr key={r.id} className="border-b border-neutral-100 last:border-0 align-top">
              <td className="px-3 py-2 whitespace-nowrap">
                <time dateTime={r.at} title={r.at}>{formatRelative(r.at)}</time>
              </td>
              <td className="px-3 py-2 font-medium text-[var(--color-charcoal)]" title={r.workshopJobId}>{r.plate ?? NO_PLATE}</td>
              <td className="px-3 py-2">
                {ACTION_LABEL[r.action]}
                {r.detail && ACTIONS_WITH_REASON.includes(r.action) && (
                  <span className="block text-xs text-neutral-600 break-words">{r.detail}</span>
                )}
              </td>
              <td className="px-3 py-2">{r.wonum ?? MISSING}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
