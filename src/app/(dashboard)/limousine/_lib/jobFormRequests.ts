import { centsToAmount, type FareResult } from '@/lib/limousineRates';
import { formatJobCard, noAdditionalItems, transferDropoffDate } from '@/lib/limousineTrip';
import { uploadEachKeepingFailures, uploadJobDocument } from './documents';
import { fetchCheckedJson, fetchEnvelope, jsonInit, type ApiEnvelope } from './limoFetch';
import type { NewJobAccount, NewJobResult } from './newJob';

type ReadyJob = Extract<NewJobResult, { ok: true }>;
type PricedSubcon = NewJobAccount['subcon'];

const jobUrl = (id: string) => `/api/bookings/${id}`;

export interface ChargeLine { chargeType: string; description: string; amount: string }

/** Priced lines as stored (a Discount line is negative cents, stored as a positive amount); null = not priced. */
export function chargeLinesOf(result: FareResult | null): ChargeLine[] | null {
  return result?.ok
    ? result.lines.map((l) => ({ chargeType: l.chargeType, description: l.description, amount: centsToAmount(Math.abs(l.cents)) }))
    : null;
}

/** The job card of a job just saved from the form, or null without a code or pickup time. */
export function editedJobCard(job: ReadyJob, jobCode: string | null): string | null {
  const f = job.fare;
  if (!jobCode || !f.pickupTime) return null;
  const dropoffTime = typeof job.body.dropoffTime === 'string' ? job.body.dropoffTime : null;
  const transferDropoff = dropoffTime ? transferDropoffDate(f.pickupDate, f.pickupTime, dropoffTime) : null;
  return formatJobCard({
    vehicleType: f.vehicleType, serviceType: f.serviceType, pickupDate: f.pickupDate, pickupTime: f.pickupTime,
    dropoffDate: f.serviceType === 'DISPOSAL' ? f.dropoffDate : transferDropoff,
    dropoffTime, pickups: f.pickups, dropoffs: f.dropoffs,
    guestName: String(job.body.guestName ?? ''), guestPhone: String(job.body.guestPhone ?? ''), notes: String(job.body.notes ?? ''),
    malaysiaDestination: f.malaysiaDestination ?? undefined, items: f.items ?? noAdditionalItems, peakEvent: Boolean(f.peakEvent), jobCode,
  });
}

/** Keep the subcon cost in step with the job: re-priced while Farm-Out, cleared otherwise. Failures are logged, not thrown. */
async function syncSubconCost(jobId: string, farmOut: boolean, subcon: PricedSubcon, cost: FareResult | null) {
  const url = `${jobUrl(jobId)}/subcon-cost`;
  try {
    if (!farmOut) {
      await fetchCheckedJson(url, 'Unable to save subcon cost', jsonInit('DELETE'));
    } else if (subcon?.id && cost?.ok) {
      const lines = cost.lines.map((l) => ({ chargeType: l.chargeType, description: l.description, amount: centsToAmount(l.cents) }));
      await fetchCheckedJson(url, 'Unable to save subcon cost', jsonInit('PUT', { subconId: subcon.id, subconName: subcon.name, lines }));
    }
  } catch (error) {
    console.error('[limousine edit job] subcon cost update failed:', error);
  }
}

/** Edit Details → Save changes (`complete`: Status → Completed picked). Customer charges are left as saved — Edit Charges flags them and offers Recalculate. */
export async function saveEditedJob(
  editing: { id: string; jobCode: string | null },
  job: NewJobResult,
  subcon: { farmOut: boolean; subcon: PricedSubcon; cost: FareResult | null },
  complete = false,
): Promise<{ jobCard: string | null; completed: boolean }> {
  if (!job.ok) throw new Error(job.errors[0]);
  const body = complete ? { ...job.body, complete: true } : job.body;
  const saved = await fetchCheckedJson<ApiEnvelope<{ jobCode?: string | null; completed?: boolean }>>(jobUrl(editing.id), 'Unable to update job', jsonInit('PUT', body));
  if (saved.success === false) throw new Error(saved.error || 'Unable to update job');
  await syncSubconCost(editing.id, subcon.farmOut, subcon.subcon, subcon.cost);
  return { jobCard: editedJobCard(job, saved.data?.jobCode ?? editing.jobCode), completed: Boolean(saved.data?.completed) };
}

/** PUT a priced part of a new job; a failure becomes a warning (the job exists already). */
async function putPart(url: string, body: unknown, what: string, warnings: string[]) {
  try {
    await fetchEnvelope(url, `Unable to save ${what}`, jsonInit('PUT', body));
  } catch (error) {
    console.error(`[limousine new job] saving ${what} failed:`, error);
    warnings.push(`${what} not saved (${error instanceof Error ? error.message : 'error'})`);
  }
}

export interface NewJobCreate {
  job: NewJobResult;
  claimingCredit: boolean;
  charges: FareResult | null;
  farmOut: boolean;
  subcon: PricedSubcon;
  subconCost: FareResult | null;
  files: File[];
}

/** Create job: the booking, then its charges, subcon cost and attachments (each failure a warning, so the job isn't created twice). */
export async function createLimousineJob(input: NewJobCreate): Promise<{ jobCode: string | null; warnings: string[] }> {
  const { job } = input;
  if (!job.ok) throw new Error(job.errors[0]);
  const body = input.claimingCredit ? { ...job.body, claimMasterCredit: true } : job.body;
  const created = await fetchCheckedJson<ApiEnvelope<{ id: string; jobCode: string | null }>>('/api/bookings', 'Unable to create job', jsonInit('POST', body));
  if (!created.data) throw new Error(created.error || 'Unable to create job');
  const { id, jobCode } = created.data;
  const warnings: string[] = [];
  const chargeLines = chargeLinesOf(input.charges);
  if (chargeLines) await putPart(`${jobUrl(id)}/charges`, { lines: chargeLines }, 'charges', warnings);
  else warnings.push('charges not priced — set them in Edit Charges');
  const subcon = input.subcon;
  if (input.farmOut && subcon?.id) {
    const costLines = chargeLinesOf(input.subconCost);
    if (costLines) await putPart(`${jobUrl(id)}/subcon-cost`, { subconId: subcon.id, subconName: subcon.name, lines: costLines }, 'subcon cost', warnings);
    else warnings.push('subcon cost not priced');
  }
  const failedFiles = await uploadEachKeepingFailures(input.files, (file) => uploadJobDocument(id, file), '[limousine new job] attachment upload failed:');
  if (failedFiles.length) warnings.push(`${failedFiles.join(', ')} not attached — attach again in Edit Details`);
  return { jobCode, warnings };
}

export async function deleteBooking(id: string): Promise<void> {
  await fetchCheckedJson(jobUrl(id), 'Unable to delete job', jsonInit('DELETE'));
}

/** The server clears the stored Job type. */
export async function unassignBooking(id: string): Promise<void> {
  await fetchCheckedJson(`${jobUrl(id)}/unassign`, 'Unable to unassign job', jsonInit('POST'));
}

/** A list read whose HTTP error shows `message` (not the server's text). */
export async function fetchList<T>(url: string, message: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(message);
  return response.json() as Promise<T>;
}
