'use client';

import SegmentedTabs, { type SegmentOption } from '@/components/mobile/kit/SegmentedTabs';
import type { AssignmentTab } from '../useAssignmentsList';

const TABS: readonly SegmentOption<AssignmentTab>[] = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
];

/** Active / Completed segmented control. */
export default function AssignmentTabs({
  tab,
  onChange,
}: {
  tab: AssignmentTab;
  onChange: (tab: AssignmentTab) => void;
}) {
  return (
    <div className="px-4 pt-3">
      <SegmentedTabs options={TABS} value={tab} onChange={onChange} label="Assignment status" />
    </div>
  );
}
