/** Card shell with a titled header band — GB CRM detail-page anatomy. */
export default function DetailCard({
  title,
  badge,
  actions,
  children,
  bodyClassName = 'p-6',
}: {
  title: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  bodyClassName?: string;
}) {
  return (
    <section className="card overflow-hidden p-0">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--color-warm-border)] px-6 py-4">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base font-semibold text-charcoal">{title}</h2>
          {badge}
        </div>
        {actions}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}
