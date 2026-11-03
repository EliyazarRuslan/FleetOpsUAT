import { regNoListLabel, splitRegNos } from './regNos';

/**
 * First registration number plus "+N"; the full list is in the native
 * tooltip and in screen-reader text.
 */
export default function RegNosCell({ raw }: { raw: string | null }) {
  const summary = splitRegNos(raw);
  if (!summary.first) return <span className="text-neutral-400">—</span>;
  const label = regNoListLabel(summary);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums" title={summary.all.join(', ')}>
      <span aria-hidden="true">{summary.first}</span>
      {summary.extra > 0 && (
        <span aria-hidden="true" className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs font-medium text-neutral-600">
          +{summary.extra}
        </span>
      )}
      <span className="sr-only">{label}</span>
    </span>
  );
}
