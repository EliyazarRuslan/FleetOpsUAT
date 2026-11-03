import { todaySg } from '@/lib/sgTime';
import type {
  ClaimState,
  CreateRecoveryPayload,
  FormState,
  ReplacementDecision,
  ScopePair,
} from '../_components/types';

/** SGT wall clock as "HH:mm" — formatter built once at module scope. */
const SG_CLOCK_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hour12: false,
});

export const EMPTY_CLAIM = (): ClaimState => ({
  detailDate: todaySg(),
  startTime: SG_CLOCK_FMT.format(new Date()),
  numberOfDetail: '1',
  totalTripAllowance: '2',
  claim12: false,
  claim25: false,
  claim32: false,
  claim40: false,
  overtimeStart: '',
  overtimeEnd: '',
  overtimeReason: '',
});

/** Payload fields that simply carry a trimmed form value and drop out of the
 *  request when empty. */
const OPTIONAL_FIELDS = [
  'vehicleModel',
  'replacementVehicle',
  'replacementVehicleModel',
  'company',
  'customerName',
  'customerPhone',
  'location',
  'workshop',
  'jobPic',
  'remarks',
] as const satisfies readonly (keyof FormState & keyof CreateRecoveryPayload)[];

function optionalPayload(form: FormState): Partial<CreateRecoveryPayload> {
  const out: Record<string, string> = {};
  for (const key of OPTIONAL_FIELDS) {
    const value = form[key].trim();
    if (value) out[key] = value;
  }
  return out;
}

/** Claim/OT values pre-fill the Recovery Form via the job's mobile draft —
 *  the incentive claim itself is raised when the report is submitted. */
function claimDraft(claim: ClaimState): Record<string, string | boolean> {
  return {
    numberOfDetail: claim.numberOfDetail,
    totalTripAllowance: claim.totalTripAllowance,
    claim12: claim.claim12,
    claim25: claim.claim25,
    claim32: claim.claim32,
    claim40: claim.claim40,
    ...(claim.overtimeStart ? { overtimeStart: claim.overtimeStart } : {}),
    ...(claim.overtimeEnd ? { overtimeEnd: claim.overtimeEnd } : {}),
    ...(claim.overtimeReason.trim() ? { overtimeReason: claim.overtimeReason.trim() } : {}),
  };
}

export interface CreateInput {
  form: FormState;
  joinedScope: string;
  cleanPairs: ScopePair[];
  claim: ClaimState;
  replacement: ReplacementDecision;
  assignee: string;
}

/** POST /api/mobile/recoveries body — same fields as before the redesign. */
export function buildCreatePayload(i: CreateInput): CreateRecoveryPayload {
  return {
    vehicleNumber: i.form.vehicleNumber.trim(),
    scope: i.joinedScope,
    workshopScopes: i.cleanPairs,
    detailDate: i.claim.detailDate || undefined,
    startTime: i.claim.startTime || undefined,
    draft: claimDraft(i.claim),
    replacementDecision: i.replacement,
    ...optionalPayload(i.form),
    ...(i.assignee ? { assignToMobileUserId: i.assignee } : {}),
  };
}
