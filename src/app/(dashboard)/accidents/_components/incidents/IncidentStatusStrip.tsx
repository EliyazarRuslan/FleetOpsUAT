'use client';

import StatStrip from '@/components/ui/stat/StatStrip';
import type { IncidentListResponse } from '@/lib/accidents/incidentList';
import { ACCIDENT_STATUSES, STATUS_LABELS } from '@/lib/accidents/vocabulary';

interface Props {
  counts: IncidentListResponse['counts'] | undefined;
  loading: boolean;
  status: string;
  onStatus: (status: string | null) => void;
}

/** Cases per status across the register; a tile toggles the status filter. */
export default function IncidentStatusStrip({ counts, loading, status, onStatus }: Props) {
  const items = ACCIDENT_STATUSES.map((s) => ({
    key: s,
    label: STATUS_LABELS[s],
    value: counts?.[s] ?? 0,
    selected: status === s,
    onClick: () => onStatus(status === s ? null : s),
  }));
  return <StatStrip items={items} loading={loading} />;
}
