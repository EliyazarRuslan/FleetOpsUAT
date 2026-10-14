import type { VehicleRef } from '@/components/mobile/kit/VehicleRefs';
import { VISIT_STATUS, WORK_STATUS, type StatusWord } from '@/lib/mobile/statusLanguage';
import type { BreakdownCard } from '@/lib/mobile/types';
import { breakdownWorkflow, type Workflow } from '@/lib/mobile/workflows';
import type { BreakdownFormState } from '@/components/mobile/breakdown/types';

export interface BreakdownIdentity {
  plate: string;
  model: string | null;
  jobType: string;
  task: string | null;
  location: string | null;
  phone: string;
  signal: StatusWord;
  workflow: Workflow;
  refs: VehicleRef[];
}

/**
 * Header identity for the breakdown report — the form's own values first
 * (what the SRT confirmed), the card's as fallback. "Submitted" only once the
 * report is filed (locked); before that the visit is in progress / not started.
 */
export function breakdownIdentity(
  state: BreakdownFormState,
  card: BreakdownCard | null,
  f: { checkedIn: boolean; locked: boolean },
): BreakdownIdentity {
  const accident = (state.jobType || card?.category) === 'ACCIDENT';
  return {
    plate: state.vehicleNumber || card?.vehicleNumber || '—',
    model: state.model || card?.vehicleModel || null,
    jobType: accident ? 'Accident' : 'Breakdown',
    task: card?.summary || state.breakdownDetails || null,
    location: state.location || card?.location || null,
    phone: state.callerPhone || card?.customerPhone || '',
    signal: f.locked ? WORK_STATUS.submitted : VISIT_STATUS[f.checkedIn ? 'in-progress' : 'not-started'],
    workflow: breakdownWorkflow({ checkedIn: f.checkedIn || f.locked, submitted: f.locked }),
    refs: [
      { label: 'Job no.', value: card?.jobRef, code: true },
      { label: 'Caller', value: state.callerName || card?.customerName },
    ],
  };
}
