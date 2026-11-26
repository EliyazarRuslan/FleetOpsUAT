'use client';

import { sectionAnchorId, type SectionStage } from './voucherLegs';
import type { SectionProgress } from './formHelpers';
import type { VoucherSection } from '@/lib/vehicleVouchers/types';

const STAGE_TAG: Record<SectionStage, { text: string; cls: string } | null> = {
  active: { text: 'This visit', cls: 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' },
  upcoming: { text: 'Next visit', cls: 'bg-neutral-100 text-neutral-500' },
  done: { text: 'Signed', cls: 'bg-[var(--color-success)] text-white' },
  plain: null,
};

/** "N to go" while required answers are blank, "Complete" once they are in; the signature count for a block with none. */
function StageCounter({ section, progress }: { section: VoucherSection; progress: SectionProgress }) {
  const n = section.signatures.length;
  const text = progress.total === 0
    ? `${n} signature${n === 1 ? '' : 's'}`
    : progress.complete ? 'Complete' : `${progress.total - progress.filled} to go`;
  return <span className="block font-mono text-mobile-label tabular-nums text-neutral-500">{text}</span>;
}

/** Small ring that fills with the section's progress. */
function ProgressRing({ progress, index }: { progress: SectionProgress; index: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const pct = progress.total === 0 ? 0 : progress.filled / progress.total;
  const complete = progress.total > 0 && progress.complete;
  return (
    <span className="relative flex size-10 shrink-0 items-center justify-center">
      <svg className="absolute inset-0 -rotate-90" viewBox="0 0 36 36" aria-hidden>
        <circle cx="18" cy="18" r={r} fill="none" stroke="var(--color-warm-border)" strokeWidth="2.5" />
        <circle
          cx="18" cy="18" r={r} fill="none"
          stroke={complete ? 'var(--color-success)' : 'var(--color-primary)'}
          strokeWidth="2.5" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
          className="transition-[stroke-dashoffset] duration-500 ease-out"
        />
      </svg>
      <span className={`font-mono text-sm font-bold ${complete ? 'text-[var(--color-success)]' : 'text-[var(--color-charcoal)]'}`}>
        {complete ? '✓' : index}
      </span>
    </span>
  );
}

interface SectionHeadProps {
  section: VoucherSection;
  index: number;
  progress: SectionProgress;
  stage: SectionStage;
  open: boolean;
  onToggle: () => void;
  /** Shown instead of the stage tag — a return stage the job has not reached ("Opens after RTR"). */
  closedLine?: string;
}

const CLOSED_TAG_CLS = 'bg-neutral-100 text-neutral-500';

/** The block's title row — ring, title, stage tag, filled count, fold chevron. */
export default function SectionHead({ section, index, progress, stage, open, onToggle, closedLine }: SectionHeadProps) {
  const tag = closedLine ? { text: closedLine, cls: CLOSED_TAG_CLS } : STAGE_TAG[stage];
  const titleId = `${sectionAnchorId(section.key)}-title`;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="interactive flex min-h-[64px] w-full items-center gap-3 py-3 pl-5 pr-4 text-left"
    >
      <ProgressRing progress={progress} index={index} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <h3 id={titleId} className="break-words font-display text-base font-semibold tracking-tight text-[var(--color-charcoal)]">
            {section.title}
          </h3>
          {tag && (
            <span className={`shrink-0 rounded-sm px-2 py-0.5 text-mobile-label font-bold uppercase tracking-label ${tag.cls}`}>{tag.text}</span>
          )}
        </span>
        {section.subtitle && <span className="block text-mobile-support text-neutral-600">{section.subtitle}</span>}
        <StageCounter section={section} progress={progress} />
      </span>
      <svg
        aria-hidden
        className={`size-4 shrink-0 text-neutral-600 transition-transform ${open ? 'rotate-180' : ''}`}
        fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
      </svg>
    </button>
  );
}

