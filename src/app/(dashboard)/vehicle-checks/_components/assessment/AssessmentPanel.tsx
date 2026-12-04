interface AssessmentPanelProps {
  title: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}

/** Rule-split section inside the assessment drawer (same look as the check drawer's sections). */
export default function AssessmentPanel({ title, children, aside }: AssessmentPanelProps) {
  return (
    <section className="flex flex-col gap-3 border-b border-[var(--color-warm-border)] py-4 last:border-b-0" aria-label={title}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="section-title">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}
