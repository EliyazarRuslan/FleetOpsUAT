import type { GuideStep } from '../_lib/guides';

/** The exact button a step asks for, drawn like a soft app button. */
export function TapChip({ label }: { label: string }) {
  return (
    <span className="guide-chip mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-mobile-control border px-3 text-mobile-support font-semibold">
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.042 21.672 13.684 16.6m0 0-2.51 2.225.569-9.47 5.227 7.917-3.286-.672ZM12 2.25V4.5m5.834.166-1.591 1.591M20.25 10.5H18M7.757 14.743l-1.59 1.59M6 10.5H3.75m4.007-4.243-1.59-1.59" />
      </svg>
      <span><span className="sr-only">Tap </span>{label}</span>
    </span>
  );
}

/**
 * Numbered steps on a rail: big number bubbles joined by a line, so the
 * order reads at a glance. `start` continues numbering across sections.
 */
export default function StepList({ steps, start = 1 }: { steps: readonly GuideStep[]; start?: number }) {
  return (
    <ol className="guide-rail flex flex-col">
      {steps.map((step, i) => (
        <li key={step.title} className="guide-step relative flex gap-3 pb-5 last:pb-0">
          <span className="guide-num relative z-10 grid size-9 shrink-0 place-items-center rounded-full text-mobile-support font-bold" aria-hidden>
            {start + i}
          </span>
          <div className="min-w-0 pt-1">
            <p className="text-mobile-body font-semibold text-charcoal">
              <span className="sr-only">Step {start + i}: </span>
              {step.title}
            </p>
            <p className="text-mobile-support text-neutral-700">{step.text}</p>
            {step.tap && <TapChip label={step.tap} />}
            {step.tip && <p className="mt-1.5 text-mobile-label text-neutral-500">{step.tip}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
