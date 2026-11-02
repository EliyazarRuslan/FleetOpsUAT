'use client';

export interface SectionDef {
  id: string;
  label: string;
  count?: number;
}

interface SectionTabsProps {
  sections: SectionDef[];
  activeSection: string;
  onSelect: (id: string) => void;
}

/** Desktop section tabs. */
export default function SectionTabs({ sections, activeSection, onSelect }: SectionTabsProps) {
  return (
    <div className="hidden md:flex gap-1 overflow-x-auto pb-1 -mx-1 px-1">
      {sections.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onSelect(s.id)}
          className={`flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-bold whitespace-nowrap transition-colors touch-manipulation ${
            activeSection === s.id
              ? 'bg-primary text-[var(--color-on-primary)]'
              : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
          }`}
        >
          {s.label}
          {s.count !== undefined && (
            <span
              className={`inline-flex items-center justify-center size-5 rounded-full text-xs ${
                activeSection === s.id ? 'bg-white/20 text-white' : 'bg-neutral-200 text-neutral-600'
              }`}
            >
              {s.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
