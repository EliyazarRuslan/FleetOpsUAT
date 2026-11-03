import type { PasswordRule } from '../_lib/passwordRules';

/** Ruled checklist — each rule a ledger line with a tick or an open box. */
export default function PasswordChecklist({ rules }: { rules: PasswordRule[] }) {
  const met = rules.filter((r) => r.met).length;
  return (
    <div className="rounded-md border border-warm-border bg-muted-bg">
      <p className="flex items-center justify-between border-b border-warm-border px-4 py-2 text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
        <span>Password rules</span>
        <span className="font-mono tabular-nums">
          {met}/{rules.length}
        </span>
      </p>
      <ul aria-live="polite" className="divide-y divide-dashed divide-warm-border px-4">
        {rules.map((rule) => (
          <li
            key={rule.id}
            data-met={rule.met}
            className="flex min-h-10 items-center gap-3 text-mobile-support text-neutral-600 transition-colors duration-150 data-[met=true]:text-charcoal"
          >
            <RuleMark met={rule.met} />
            <span>
              <span className="sr-only">{rule.met ? 'Done: ' : 'Not yet: '}</span>
              {rule.label}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RuleMark({ met }: { met: boolean }) {
  if (!met) {
    return (
      <span aria-hidden className="flex size-4 shrink-0 items-center justify-center rounded-sm border border-neutral-500 text-neutral-500">
        <svg viewBox="0 0 16 16" className="size-2.5" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      </span>
    );
  }
  return (
    <span aria-hidden className="flex size-4 shrink-0 items-center justify-center rounded-sm bg-success text-surface-raised">
      <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 8.5l3 3 6-7" />
      </svg>
    </span>
  );
}
