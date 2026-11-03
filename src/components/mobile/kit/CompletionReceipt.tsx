import { useId } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import type { ReceiptView } from '@/lib/mobile/receipt';
import EvidenceWord from './EvidenceWord';

interface CompletionReceiptProps {
  /** What was submitted, e.g. "Recovery Form". */
  title: string;
  view: ReceiptView;
  /** `prefers-reduced-motion: reduce` — no entrance animation when true. */
  reducedMotion: boolean;
  onDismiss: () => void;
}

/**
 * The compact receipt a form leaves after its submit. The headline is the
 * record's honest state (Submitted / Saved on this phone — waiting to send /
 * Not sent); the lines say what the office has and what is still on the
 * phone. Presentation only — see `@/lib/mobile/receipt` for the rules.
 */
export default function CompletionReceipt({ title, view, reducedMotion, onDismiss }: CompletionReceiptProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      role="status"
      aria-live="polite"
      data-testid="completion-receipt"
      className={cn('card mx-4 mt-3 flex flex-col gap-3 p-4', !reducedMotion && 'animate-scale-in')}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 text-mobile-label font-semibold uppercase tracking-label text-neutral-500">{title}</p>
          <h2 id={headingId} className="m-0 mt-1">
            <EvidenceWord word={view.headline} className="text-mobile-support" />
          </h2>
          {view.note && <p className="m-0 mt-1.5 text-mobile-support text-neutral-700">{view.note}</p>}
        </div>
      </div>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        {view.lines.map((line) => (
          <div key={line.key} className="contents">
            <dt className="pt-0.5 text-mobile-label font-semibold text-neutral-500">{line.label}</dt>
            <dd className="m-0 flex flex-wrap items-center gap-1.5 break-words text-mobile-support text-charcoal">
              {line.word && <EvidenceWord word={line.word} />}
              <span>{line.value}</span>
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        {view.actions.map((a) => (
          <Link
            key={a.href}
            href={a.href}
            onClick={onDismiss}
            className="interactive inline-flex min-h-12 items-center rounded-full border border-[var(--color-warm-border)] px-4 text-mobile-support font-semibold text-charcoal"
          >
            {a.label}
          </Link>
        ))}
        <button
          type="button"
          onClick={onDismiss}
          className="interactive ml-auto inline-flex min-h-12 items-center rounded-full bg-charcoal px-5 text-mobile-support font-semibold text-white"
        >
          Done
        </button>
      </div>
    </section>
  );
}
