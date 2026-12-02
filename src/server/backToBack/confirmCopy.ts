// History and remark wording for a Back-To-Back confirm. Plain copy, short
// sentences; plates and names are data, never markup. R = customer car handed
// back, A = replacement staying with the customer, B = car collected instead.
import type { JobActionEntry } from '@/server/detailing/jobActions';

/** fc_detailing_job_actions column widths. */
const REASON_MAX = 500;
const DETAIL_MAX = 400;

/** fc_back_to_back.company width. */
const COMPANY_MAX = 200;

/** Who A stays with: the job's company, else the customer name, else the customer code. */
export function resolveBackToBackCompany(
  jobCompany: string | null | undefined,
  eligibilityCompany: string | null | undefined,
  customerCode: string | null | undefined,
): string {
  const pick = [jobCompany, eligibilityCompany, customerCode].map((v) => (v ?? '').trim()).find(Boolean);
  return (pick || 'Unknown customer').slice(0, COMPANY_MAX);
}

const refOf = (ref: string | null, fallback: string): string => (ref ? `${fallback} (${ref})` : fallback);

/** B job's remark: where it came from and what is still owed. */
export function backToBackSourceRemark(p: { R: string; A: string; company: string; sourceRef: string | null }): string {
  return `Back-To-Back from ${refOf(p.sourceRef, p.R)}. Replacement ${p.A} stays with ${p.company} until rescheduled.`;
}

export interface BackToBackHistoryInput {
  R: string;
  A: string;
  B: string;
  company: string;
  reasonLine: string;
  remark: string | null;
  sourceJobId: string;
  sourceRef: string | null;
  bJobId: string;
  bJobDate: string;
}

type HistoryRow = Omit<JobActionEntry, 'actorEmail' | 'actorName'> & { action: 'BACK_TO_BACK' | 'JOB_CREATED' };

const clip = (s: string, max: number): string => (s.length > max ? s.slice(0, max) : s);

/** R's Back-To-Back line, then B's creation and Back-To-Back lines — in write order. */
export function backToBackHistory(p: BackToBackHistoryInput): HistoryRow[] {
  const why = [p.reasonLine, p.remark?.trim() || null].filter(Boolean).join(' · ');
  return [
    {
      jobId: p.sourceJobId,
      action: 'BACK_TO_BACK',
      reason: clip(`Back-To-Back: ${p.R} handed back, ${p.B} collected instead`, REASON_MAX),
      detail: clip(`Replacement ${p.A} stays with ${p.company} · ${why}`, DETAIL_MAX),
    },
    {
      jobId: p.bJobId,
      action: 'JOB_CREATED',
      reason: 'Job created by Back-To-Back',
      detail: clip(`WAITLIST · ${p.bJobDate}`, DETAIL_MAX),
    },
    {
      jobId: p.bJobId,
      action: 'BACK_TO_BACK',
      reason: clip(`Back-To-Back: ${p.B} collected instead of replacement ${p.A}`, REASON_MAX),
      detail: clip(`From ${refOf(p.sourceRef, p.R)} · ${why}`, DETAIL_MAX),
    },
  ];
}
