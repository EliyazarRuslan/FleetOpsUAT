interface AssessmentPanelProps {
  title: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}

/** Card section inside the assessment drawer (same shell as the check drawer's sections). */
export default function AssessmentPanel({ title, children, aside }: AssessmentPanelProps) {
  return (
    <section className="card flex flex-col gap-3 p-5" aria-label={title}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="section-title">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}
