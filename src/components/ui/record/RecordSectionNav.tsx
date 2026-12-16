'use client';

export interface RecordSectionNavProps {
  /** Ids from `sectionAnchorId`; sections must be rendered with `anchor`. */
  sections: { id: string; label: string }[];
  /** Render nothing below this many sections. Default 6. */
  minSections?: number;
}

/**
 * In-page section chips for long record pages. Mount only when BOTH the
 * record has ≥ 6 sections AND it is a standalone page or full-height dialog
 * with its own scroll container (~2 viewports at 1024 px). Inline row
 * expansions and quick dialogs do not qualify. Plain anchors, no scroll-spy,
 * never pinned to the viewport by itself.
 */
export default function RecordSectionNav({ sections, minSections = 6 }: RecordSectionNavProps) {
  if (sections.length < minSections) return null;
  return (
    <nav aria-label="Sections" className="min-w-0">
      <ul className="flex flex-wrap gap-2">
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              className="dashboard-touch interactive inline-flex items-center rounded-sm border border-neutral-200 bg-surface-raised px-3 py-1 text-xs font-semibold text-neutral-600 hover:border-ink hover:text-ink"
            >
              {section.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
