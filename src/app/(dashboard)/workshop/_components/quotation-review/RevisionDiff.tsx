import type { DiffChange, DiffLine } from '@/lib/vendorPortal/revisionDiff';
import { money } from './reviewModel';
import type { ApproverContext } from './reviewTypes';

const FIELD_LABEL: Record<DiffChange['field'], string> = {
  quantity: 'Qty', unitPrice: 'Unit price', itemType: 'Type', description: 'Description',
};

const fmt = (c: DiffChange, v: number | string) => (c.field === 'unitPrice' && typeof v === 'number' ? money(v) : String(v));

/** What changed since the previous revision — approvers review the delta, not the whole quote. */
export default function RevisionDiff({ diff }: { diff: NonNullable<ApproverContext['diff']> }) {
  const delta = Math.abs(diff.subtotalDelta) < 0.005 ? 0 : diff.subtotalDelta;
  return (
    <section aria-labelledby="diff-heading" className="card space-y-3 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="diff-heading" className="text-base font-semibold text-ink">
          Changes r{diff.fromRevision} → r{diff.toRevision}
        </h3>
        <p className={`text-sm font-semibold tabular-nums ${delta > 0 ? 'text-[var(--status-danger-fg)]' : delta < 0 ? 'text-[var(--status-success-fg)]' : 'text-neutral-600'}`}>
          Subtotal {delta > 0 ? '+' : delta < 0 ? '−' : '±'}{money(Math.abs(delta))}
        </p>
      </div>
      <ul className="divide-y divide-[var(--color-warm-border)] text-sm">
        {diff.added.map((l) => <LineEntry key={`a-${l.itemType}-${l.description}`} kind="added" line={l} />)}
        {diff.removed.map((l) => <LineEntry key={`r-${l.itemType}-${l.description}`} kind="removed" line={l} />)}
        {diff.changed.map((c) => <ChangeEntry key={`c-${c.itemType}-${c.description}-${c.field}`} change={c} />)}
      </ul>
    </section>
  );
}

function LineEntry({ kind, line }: { kind: 'added' | 'removed'; line: DiffLine }) {
  const added = kind === 'added';
  return (
    <li className="flex items-baseline justify-between gap-3 py-2">
      <span className={added ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-danger-fg)] line-through'}>
        <span className="mr-2 font-semibold no-underline" aria-hidden>{added ? '+' : '−'}</span>
        <span className="sr-only">{added ? 'Added: ' : 'Removed: '}</span>
        {line.description}
      </span>
      <span className={`shrink-0 tabular-nums ${added ? 'text-[var(--status-success-fg)]' : 'text-[var(--status-danger-fg)] line-through'}`}>
        {line.quantity} × {money(line.unitPrice)}
      </span>
    </li>
  );
}

function ChangeEntry({ change }: { change: DiffChange }) {
  const numeric = typeof change.from === 'number' && typeof change.to === 'number';
  const up = numeric && (change.to as number) > (change.from as number);
  const tone = !numeric ? 'text-ink' : up ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]';
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-3 py-2">
      <span className="text-ink">
        {change.description} <span className="text-neutral-500">· {FIELD_LABEL[change.field]}</span>
      </span>
      <span className={`tabular-nums ${tone}`}>
        <span className="text-neutral-500 line-through">{fmt(change, change.from)}</span> → {fmt(change, change.to)}
        {numeric && <span aria-label={up ? 'up' : 'down'}> {up ? '↑' : '↓'}</span>}
      </span>
    </li>
  );
}
