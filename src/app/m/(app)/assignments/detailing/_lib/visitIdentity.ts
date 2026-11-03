import type { Ownership } from '@/components/mobile/kit/VehicleIdentity';
import type { VehicleRef } from '@/components/mobile/kit/VehicleRefs';
import { VISIT_STATUS, resolveVisitState, type StatusWord } from '@/lib/mobile/statusLanguage';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import { detailingCardWorkflow, type Workflow } from '@/lib/mobile/workflows';
import type { FormState } from '../_components/types';

/**
 * Visit identity for the detailing / Recovery Form header — plate-led, with
 * the visit's own workflow and one status word. Pure: reads page state only.
 */

export interface VisitIdentityInput {
  form: Pick<FormState, 'vehicleNumber' | 'vehicleModel' | 'addressOfDetail' | 'purposeOfDetail' | 'detailNo' | 'obuNumber' | 'company' | 'jobPic'>;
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
}

export interface VisitIdentity {
  plate: string;
  model: string | null;
  jobType: string;
  task: string | null;
  location: string | null;
  ownership: Ownership | null;
  signal: StatusWord;
  workflow: Workflow | null;
  refs: VehicleRef[];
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
    task: taskLine(i),
    location: i.form.addressOfDetail || null,
    ownership: ownershipOf(i.attendedBy, i.meFullName),
    signal: VISIT_STATUS[state],
    workflow: detailingCardWorkflow(
      { status: i.jobStatus, workshopPairs: i.workshopPairs, ...i.milestones },
      { recoveryVisit: i.leg.recovery },
    ),
    refs: [
      { label: 'Job no.', value: i.form.detailNo, code: true },
      { label: 'Job PIC', value: i.form.jobPic },
      { label: 'Company', value: i.form.company },
      { label: 'OBU no.', value: i.form.obuNumber, code: true },
    ],
  };
}
