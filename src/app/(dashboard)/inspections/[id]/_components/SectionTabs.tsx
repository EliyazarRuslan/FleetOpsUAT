'use client';

import Tabs from '@/components/ui/tabs';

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

/** Desktop section tabs (the shared tab strip). */
export default function SectionTabs({ sections, activeSection, onSelect }: SectionTabsProps) {
  return (
    <div className="flat-band inspection-tabs-band hidden md:block">
      <Tabs
        items={sections.map((s) => ({ id: s.id, label: s.label, count: s.count }))}
        value={activeSection}
        onChange={onSelect}
        ariaLabel="Inspection sections"
      />
    </div>
  );
}
