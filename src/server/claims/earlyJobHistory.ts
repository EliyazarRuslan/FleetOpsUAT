// Job History lines for Early Job state changes. Best-effort: a failed write
// is logged, never thrown — the state change itself already committed.
import { recordJobAction, type JobActionKind } from '@/server/detailing/jobActions';
import { EARLY_JOB_AMOUNT, EARLY_JOB_CUTOFF, type EarlyJobLog } from '@/lib/claims/earlyStart';

const KIND: Record<EarlyJobLog, JobActionKind> = {
  TAGGED: 'EARLY_JOB_TAGGED',
  UNTAGGED: 'EARLY_JOB_UNTAGGED',
  ON_TIME: 'EARLY_JOB_DEPARTED',
  LATE: 'EARLY_JOB_LATE',
  RESTORED: 'EARLY_JOB_RESTORED',
};

const REASON: Record<EarlyJobLog, string> = {
  TAGGED: `Tagged Early Job ($${EARLY_JOB_AMOUNT})`,
  UNTAGGED: 'Early Job untagged',
  ON_TIME: `Departed before ${EARLY_JOB_CUTOFF} — Early Job $${EARLY_JOB_AMOUNT} kept`,
  LATE: `Early Job $${EARLY_JOB_AMOUNT} held — late`,
  RESTORED: `Early Job $${EARLY_JOB_AMOUNT} restored`,
};

export function logEarlyJobHistory(e: {
  jobId: string;
  log: EarlyJobLog;
  detail: string | null;
  actorEmail: string | null;
  actorName: string | null;
}): void {
  recordJobAction({
    jobId: e.jobId,
    action: KIND[e.log],
    reason: REASON[e.log],
    detail: e.detail,
    actorEmail: e.actorEmail,
    actorName: e.actorName,
  }).catch((err) => console.error('[early-job] history write failed:', err));
}
