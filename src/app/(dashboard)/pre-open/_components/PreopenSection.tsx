interface PreopenSectionProps {
  title: string;
  children: React.ReactNode;
  aside?: React.ReactNode;
}

/** Card section inside the pre-open drawer (same shell as the check and assessment drawers). */
export default function PreopenSection({ title, children, aside }: PreopenSectionProps) {
  return (
    <section className="card flex flex-col gap-3 p-4 sm:p-5" aria-label={title}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="section-title">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}
