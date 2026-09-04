'use client';

interface Props {
  eyebrow: string;
  title: string;
  action?: React.ReactNode;
}

/**
 * Gold eyebrow over a bold title — the band divider between clusters on every
 * Management Dashboard tab. Eyebrow uses the accessible gold token so small
 * gold text clears contrast on the cream wash.
 */
export default function DashSectionHeader({ eyebrow, title, action }: Props) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <p className="label-eyebrow text-[var(--color-primary-accessible)]">{eyebrow}</p>
        <h2 className="mt-0.5 text-lg font-bold text-charcoal">{title}</h2>
      </div>
      {action}
    </div>
  );
}
