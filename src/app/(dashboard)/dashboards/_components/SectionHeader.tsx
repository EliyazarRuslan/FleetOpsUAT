'use client';

interface SectionHeaderProps {
  eyebrow: string;
  title: string;
  action?: React.ReactNode;
}

/**
 * Gold eyebrow over a bold title — the band divider shared by every dashboard.
 * Eyebrow styling matches reports/ChartCard: `.label-eyebrow` on the accessible
 * gold token, so small gold text clears contrast on the cream wash.
 */
export default function SectionHeader({ eyebrow, title, action }: SectionHeaderProps) {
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
