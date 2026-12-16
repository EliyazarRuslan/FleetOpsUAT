'use client';

/**
 * Sentence-case sortable column header button (12px via `label-th` on the
 * parent `<th>`). The arrow shows the active direction and hints on hover.
 */
export default function SortHeaderButton({
  label,
  active,
  descending,
  onClick,
}: {
  label: string;
  active: boolean;
  descending: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group inline-flex items-center gap-1 whitespace-nowrap transition-colors hover:text-ink ${active ? 'text-ink' : ''}`}
      title={`Sort by ${label.toLowerCase()}`}
    >
      <span className="text-left">{label}</span>
      <span
        aria-hidden
        // polish-allow:disabled-fade Only the sort arrow appears on hover.
        className={`text-xs leading-none transition-opacity ${active ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'}`}
      >
        {active && descending ? '▼' : '▲'}
      </span>
    </button>
  );
}
