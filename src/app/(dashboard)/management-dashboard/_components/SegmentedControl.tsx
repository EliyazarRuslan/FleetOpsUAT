'use client';

interface Props<T extends string> {
  options: readonly { key: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  /** Names the group for assistive tech. */
  ariaLabel: string;
  disabled?: boolean;
  /** Tooltip explaining why the group is inert. */
  disabledTitle?: string;
}

/**
 * Pill-in-a-tray toggle used for both the grain (Day / Week / Month) and the
 * category (All / Detailing / Recovery) filters, so they can't drift apart.
 */
export default function SegmentedControl<T extends string>({
  options, value, onChange, ariaLabel, disabled = false, disabledTitle,
}: Props<T>) {
  return (
    <div
      className="flex w-fit gap-1 rounded-lg bg-neutral-100 p-1"
      data-pill
      role="group"
      aria-label={ariaLabel}
      title={disabled ? disabledTitle : undefined}
    >
      {options.map((option) => {
        const active = option.key === value;
        return (
          <button
            key={option.key}
            data-pill
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onChange(option.key)}
            className={`interactive dashboard-touch shrink-0 rounded-sm px-3 py-1 text-xs font-semibold disabled:cursor-not-allowed disabled:text-disabled-fg ${
              active ? 'bg-surface-raised text-ink shadow-sm' : 'text-neutral-500 hover:bg-surface-raised/60 hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
