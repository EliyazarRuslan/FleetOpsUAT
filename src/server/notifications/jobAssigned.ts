import { getReadPool, sql } from '@/lib/db';
import { detailingFormRoute, recoveryDetailRoute } from '@/lib/mobile/routes';
import { SG_TIME_ZONE } from '@/lib/sgTime';
import {
  normalizeWorkshopScopes,
  withPairSeqs,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { notifyMobileUser, type NotifyResult } from './notify';
import type { NewNotification } from './store';

export type AssignedCaseType = 'DETAILING' | 'BREAKDOWN' | 'ACCIDENT';

export interface JobAssignedArgs {
  mobileUserId: string;
  caseType: AssignedCaseType;
  caseId: string;
  /** The workshop visit the CCR was put on, when known (planner runner link). */
  pairSeq?: number | null;
}

export interface JobFacts {
  plate: string | null;
  model: string | null;
  /** Job date (SGT wall time). */
  date: Date | null;
  time: string | null;
  /** "Scope @ Workshop" of the assigned visit, when known. */
  visit: string | null;
}

function shortDate(d: Date): string {
  // "Wed 2 Dec" (ICU puts a comma after the weekday).
  return d.toLocaleDateString('en-SG', { timeZone: SG_TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
}

/** Title-case a fleet model ("TOYOTA CAMRY 2.0" → "Toyota Camry 2.0"). */
function niceModel(model: string): string {
  return model.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\s+/g, ' ').trim();
}

/** The alert text for one assignment. Pure — unit tested. */
export function describeAssignment(caseType: AssignedCaseType, caseId: string, facts: JobFacts, pairSeq?: number | null): NewNotification {
  const isRecovery = caseType !== 'DETAILING';
  const plate = facts.plate?.trim().toUpperCase() || null;
  const title = `${isRecovery ? 'New recovery' : 'New job'}${plate ? ` · ${plate}` : ''}`;
  const when = [facts.date ? shortDate(facts.date) : null, facts.time?.trim() || null].filter(Boolean).join(', ');
  const body = [
    facts.model ? niceModel(facts.model) : null,
    facts.visit,
    when || null,
  ].filter(Boolean).join(' · ') || 'Tap to open it.';
  return {
    kind: 'JOB_ASSIGNED',
    title,
    body,
    url: isRecovery ? recoveryDetailRoute(caseId) : detailingFormRoute(caseId),
    dedupeKey: `${caseType}:${caseId}:${pairSeq ?? ''}`.slice(0, 200),
  };
}

async function loadDetailingFacts(jobId: string, pairSeq?: number | null): Promise<JobFacts | null> {
  const pool = await getReadPool();
  const res = await pool.request().input('id', sql.NVarChar(100), jobId).query<{
    vehicle_number: string | null; vehicle_model: string | null; job_date: Date | null;
    job_time: string | null; time_slot: string | null; workshop_scopes: string | null;
  }>(`SELECT vehicle_number, vehicle_model, job_date, job_time, time_slot, workshop_scopes
      FROM fc_detailing_jobs WHERE id = @id`);
  const j = res.recordset[0];
  if (!j) return null;
  let visit: string | null = null;
  if (pairSeq != null) {
    const pair = withPairSeqs(normalizeWorkshopScopes(j.workshop_scopes)).find((p) => p.seq === pairSeq);
    const parts = [pair?.scope?.trim(), pair?.workshop?.trim()].filter(Boolean);
    visit = parts.length ? parts.join(' @ ') : null;
  }
  return {
    plate: j.vehicle_number,
    model: j.vehicle_model,
    date: j.job_date,
    time: j.job_time || j.time_slot,
    visit,
  };
}

async function loadBreakdownFacts(caseId: string): Promise<JobFacts | null> {
  const pool = await getReadPool();
  const res = await pool.request().input('id', sql.NVarChar(100), caseId).query<{
    vehicle_number: string | null; model: string | null; location: string | null;
  }>(`SELECT v.vehicle_number, v.model, bc.location
      FROM breakdown_cases bc LEFT JOIN vehicles v ON v.id = bc.vehicle_id
      WHERE bc.id = @id`);
  const r = res.recordset[0];
  if (!r) return null;
  return { plate: r.vehicle_number, model: r.model, date: null, time: null, visit: r.location?.trim() || null };
}

/** Ring the assignee's bell (and phone) for a job just put on them. */
export async function notifyJobAssigned(args: JobAssignedArgs): Promise<NotifyResult> {
  const facts = args.caseType === 'DETAILING'
    ? await loadDetailingFacts(args.caseId, args.pairSeq)
    : await loadBreakdownFacts(args.caseId);
  const empty: JobFacts = { plate: null, model: null, date: null, time: null, visit: null };
  return notifyMobileUser(args.mobileUserId, describeAssignment(args.caseType, args.caseId, facts ?? empty, args.pairSeq));
}

/**
 * Fire-and-forget form for the assignment routes: the assignment itself has
 * already been saved, so a failed alert is logged, never surfaced.
 */
export function queueJobAssignedAlert(args: JobAssignedArgs): void {
  void notifyJobAssigned(args).catch((err) => console.error('[notify] job assigned alert failed:', err));
}
