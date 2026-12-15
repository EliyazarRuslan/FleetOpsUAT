import { agreementStatusLabel } from '@/lib/agreementStatus';
import type { Ownership } from '@/components/mobile/kit/VehicleIdentity';
import type { VehicleRef } from '@/components/mobile/kit/VehicleRefs';
import type { EarlyJobState } from '@/lib/claims/earlyStart';
import { displayClockTime } from '@/lib/mobile/format';
import { VISIT_STATUS, resolveVisitState, type StatusWord } from '@/lib/mobile/statusLanguage';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import { detailingCardWorkflow, type Workflow } from '@/lib/mobile/workflows';
import type { FormState } from '../_components/types';

/**
 * Visit identity for the detailing / Recovery Form header — plate-led, with
 * the visit's own workflow and one status word. Pure: reads page state only.
 */

export interface VisitIdentityInput {
  form: Pick<
    FormState,
    'agreementNo' | 'agreementStatus' | 'vehicleNumber' | 'vehicleModel' | 'addressOfDetail' | 'purposeOfDetail' | 'detailNo' | 'obuNumber' | 'company' | 'jobPic' | 'timeSlot'
  >;
  jobStatus: string | null;
  workshopPairs: MobileWorkshopPair[];
  currentVisitPair: MobileWorkshopPair | null;
  leg: { recovery: boolean; openRental: boolean; openClose: boolean; closeRental: boolean; readyReturn: boolean };
  milestones: {
    visitStarted: boolean | null;
    visitCollected: boolean | null;
    visitReturned: boolean | null;
    visitDelivered: boolean | null;
  };
  attendedBy: string | null;
  meFullName: string | null | undefined;
  notStarted: boolean;
  /** This caller's part is finished (scope completed / filed). */
  visitDone: boolean;
  /** Early Job state of this visit (useEarlyJobDepart view); absent = no Depart lane. */
  earlyJob?: EarlyJobState | null;
}

export interface VisitIdentity {
  plate: string;
  model: string | null;
  jobType: string;
  /** Scheduled slot as HH:MM, for the header's meta line. */
  time: string | null;
  jobRef: string | null;
  company: string | null;
  agreement: string | null;
  task: string | null;
  location: string | null;
  ownership: Ownership | null;
  signal: StatusWord;
  /** "Early job" pill beside the status word; null when the visit is not a tagged Early Job. */
  earlyJob: StatusWord | null;
  workflow: Workflow | null;
  refs: VehicleRef[];
}

/** The header's Early Job pill: success while the $25 stands, warning once it is held. */
export function earlyJobBadge(state: EarlyJobState | null | undefined): StatusWord | null {
  if (!state || state === 'UNTAGGED') return null;
  if (state === 'LATE') {
    return { label: 'Early job held', tone: 'warning', detail: 'Departed after the cutoff — held for Traffic.' };
  }
  return { label: 'Early job', tone: 'success', detail: 'This visit is a scheduled Early Job.' };
}

function jobTypeLabel(leg: VisitIdentityInput['leg']): string {
  if (leg.recovery) return 'Recovery';
  if (leg.openClose) return 'Open-close rental';
  if (leg.openRental) return 'Open rental';
  if (leg.closeRental) return 'Close rental';
  if (leg.readyReturn) return 'Ready to return';
  return 'Detailing';
}

function taskLine(i: VisitIdentityInput): string | null {
  const pair = i.currentVisitPair;
  if (pair) return [pair.workshop, pair.scope].filter(Boolean).join(' · ') || null;
  return i.form.purposeOfDetail.filter(Boolean).join(', ') || null;
}

function ownershipOf(attendedBy: string | null, me: string | null | undefined): Ownership | null {
  if (!attendedBy) return null;
  const mine = (me ?? '').trim().toLowerCase() === attendedBy.trim().toLowerCase();
  return { kind: mine ? 'mine' : 'other', label: `Attended by ${attendedBy}` };
}

export function deriveVisitIdentity(i: VisitIdentityInput): VisitIdentity {
  const state = resolveVisitState({
    jobStatus: i.jobStatus,
    started: !i.notStarted && !i.visitDone,
    completed: i.visitDone,
  });
  return {
    plate: i.form.vehicleNumber || '—',
    model: i.form.vehicleModel || null,
    jobType: jobTypeLabel(i.leg),
    time: displayClockTime(i.form.timeSlot),
    jobRef: i.form.detailNo || null,
    company: i.form.company || null,
    agreement: i.form.agreementNo
      ? ['Agreement ' + i.form.agreementNo, agreementStatusLabel(i.form.agreementStatus)].filter(Boolean).join(' · ')
      : null,
    task: taskLine(i),
    location: i.form.addressOfDetail || null,
    ownership: ownershipOf(i.attendedBy, i.meFullName),
    signal: VISIT_STATUS[state],
    earlyJob: earlyJobBadge(i.earlyJob),
    workflow: detailingCardWorkflow(
      { status: i.jobStatus, workshopPairs: i.workshopPairs, ...i.milestones },
      { recoveryVisit: i.leg.recovery },
    ),
    // Job no. and company sit on the header's own lines.
    refs: [
      { label: 'Job PIC', value: i.form.jobPic },
      { label: 'OBU no.', value: i.form.obuNumber, code: true },
    ],
  };
}
