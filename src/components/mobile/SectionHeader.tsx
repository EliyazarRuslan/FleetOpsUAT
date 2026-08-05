/**
 * Static section header for mobile forms — the eyebrow recipe shared with
 * CollapsibleSection, for sections that never collapse.
 */
export default function SectionHeader({ title }: { title: string }) {
  return (
    <div className="mb-3 mt-6 first:mt-0">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-[var(--color-primary-dark)]">
        {title}
      </p>
      <div className="mt-1 h-px bg-[var(--color-warm-border)]" />
    </div>
  );
}
