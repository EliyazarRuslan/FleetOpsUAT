import { CAPTURE_STATUS } from '@/lib/mobile/statusLanguage';
import { captureRowCount, captureRows, type CaptureCategory } from '@/lib/mobile/capture';
import EvidenceWord from './EvidenceWord';

/**
 * The capture checklist: every photo category in order with its state, and
 * a jump to each. A count never stands in for "done" — a required category
 * with nothing in it reads "Required — missing".
 */
export default function CaptureChecklist({ categories }: { categories: readonly CaptureCategory[] }) {
  const rows = captureRows(categories);
  if (rows.length < 2) return null;
  return (
    <nav aria-label="Photo checklist" className="mb-3">
      <ul className="m-0 flex list-none flex-col divide-y divide-[var(--color-warm-border)] rounded-lg border border-[var(--color-warm-border)] p-0">
        {rows.map((row) => (
          <li key={row.anchorId}>
            <a
              href={`#${row.anchorId}`}
              className="interactive flex min-h-12 items-center justify-between gap-3 px-3 text-mobile-support text-charcoal"
            >
              <span className="font-semibold">{row.label}</span>
              <EvidenceWord word={CAPTURE_STATUS[row.state]} count={captureRowCount(row)} />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
