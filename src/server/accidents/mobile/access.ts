// Mobile ownership of SAS statements. A statement is reachable by its creator,
// and — for one started from a detailing job — by a CCR still assigned to that
// job (same rule as the job's other mobile routes). Standalone and recovery
// statements are creator-only. Access is time-boxed: it ends when the case is
// CLOSED, and CREATOR_ACCESS_DAYS after the statement was signed (or voided) —
// a draft stays reachable until then. Everything else reads as 404, never 403,
// so a guessed id leaks nothing.
//
// Refs: a server id (`c<time36><hex>`) or `cr-<uuid>`, the client report id a
// statement started offline is known by until its create has synced.
import { getReadPool } from '@/lib/db';
import { callerJobAccess, type JobAccess } from '@/server/mobile/jobAssignment';
import type { JobAccessCaller } from '@/server/mobile/jobAccessRule';
import { AccidentError } from '../errors';
import type { ReportOrigin } from '../reportCodec';
import { findReportIdByClientId, getReport, type ReportView } from '../reports';
import { caseHeader } from './reads';

const SERVER_ID = /^c[a-z0-9]{8,60}$/;
const CLIENT_REF = /^cr-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export type ReportRef = { kind: 'id'; value: string } | { kind: 'client'; value: string };

export function parseReportRef(ref: string): ReportRef | null {
  if (SERVER_ID.test(ref)) return { kind: 'id', value: ref };
  const client = CLIENT_REF.exec(ref);
  return client ? { kind: 'client', value: client[1] } : null;
}

/** `cr-<uuid>` — what a client calls a statement it has not heard back about yet. */
export const clientRef = (clientReportId: string): string => `cr-${clientReportId}`;

export function mobileMayAccess(
  report: { createdBy: string | null; origin: ReportOrigin | undefined },
  mobileUserId: string,
  jobAccess: JobAccess | null,
): boolean {
  if (report.createdBy && report.createdBy === mobileUserId) return true;
  return report.origin?.kind === 'JOB' && jobAccess === 'OK';
}

/** Days a signed / void statement stays on the phone after it was signed (then: the office). */
export const CREATOR_ACCESS_DAYS = 30;
const DAY_MS = 86_400_000;

export function mobileAccessOpen(
  report: { status: string; signedAt: Date | null; voidedAt: Date | null }, caseStatus: string | null | undefined, now = new Date(),
): boolean {
  if (caseStatus === 'CLOSED') return false;
  if (report.status === 'DRAFT') return true;
  const since = report.signedAt ?? report.voidedAt;
  return since !== null && now.getTime() - new Date(since).getTime() <= CREATOR_ACCESS_DAYS * DAY_MS;
}

const notFound = () => new AccidentError('NOT_FOUND', 'Accident statement not found');

async function resolveId(ref: ReportRef, caller: JobAccessCaller): Promise<string | null> {
  return ref.kind === 'id' ? ref.value : findReportIdByClientId(caller.id, ref.value);
}

/** The statement behind `ref` if the caller may reach it; NOT_FOUND otherwise. */
export async function loadMobileReport(rawRef: string, caller: JobAccessCaller): Promise<ReportView> {
  const ref = parseReportRef(rawRef);
  const id = ref ? await resolveId(ref, caller) : null;
  if (!id) throw notFound();
  const view = await getReport(id);
  const origin = view.form.origin;
  const createdBy = view.createdByMobileUserId;
  const needsJob = createdBy !== caller.id && origin?.kind === 'JOB';
  const jobAccess = needsJob ? await callerJobAccess(await getReadPool(), origin.id, caller) : null;
  if (!mobileMayAccess({ createdBy, origin }, caller.id, jobAccess)) throw notFound();
  const { status: caseStatus } = await caseHeader(view.caseId);
  if (!mobileAccessOpen(view, caseStatus)) throw notFound();
  return view;
}
