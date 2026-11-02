'use client';

function PageButton({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="interactive rounded-lg border border-[var(--color-warm-border)] bg-surface-raised px-3 py-1 text-xs text-ink hover:bg-[var(--color-muted-bg)] disabled:opacity-40"
    >
      {children}
    </button>
  );
}

interface AuditPagerProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPage: (page: number) => void;
}

/** Prev / Next pager with an "x–y of N" range label. Hidden for a single page. */
export default function AuditPager({ page, pageSize, total, totalPages, onPage }: AuditPagerProps) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-neutral-500">
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total.toLocaleString()}
      </p>
      <div className="flex items-center gap-2">
        <PageButton onClick={() => onPage(page - 1)} disabled={page === 1}>
          Prev
        </PageButton>
        <span className="text-xs text-neutral-500">{page}/{totalPages}</span>
        <PageButton
          onClick={() => onPage(page + 1)}
          disabled={page >= totalPages}
        >
          Next
        </PageButton>
      </div>
    </div>
  );
}
