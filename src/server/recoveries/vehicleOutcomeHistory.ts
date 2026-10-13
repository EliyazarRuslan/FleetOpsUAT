import { recordJobAction } from '@/server/detailing/jobActions';
import { OUTCOME_COPY, outcomeAction, type VehicleOutcomeCode } from '@/lib/recoveries/vehicleOutcome';

export interface VehicleOutcomeEntry {
  jobId: string;
  outcome: VehicleOutcomeCode;
  workshopName?: string | null;
  towVendor?: string | null;
  actorEmail: string;
  actorName: string;
}

/** The workshop for WORKSHOP, the vendor for OUTSOURCED, nothing for fixed on site. */
function destinationOf(e: VehicleOutcomeEntry): string | null {
  const raw = e.outcome === 'WORKSHOP' ? e.workshopName : e.outcome === 'OUTSOURCED' ? e.towVendor : null;
  return raw?.trim() || null;
}

/**
 * The SRT's Recovery Form answer as a job History line — the record Recovery
 * Completed reads its Vehicle Outcome from. Called after the submit commits,
 * so a rolled-back submit never leaves an outcome behind. Throws; the caller
 * treats it as best-effort.
 */
export async function recordVehicleOutcome(e: VehicleOutcomeEntry): Promise<void> {
  await recordJobAction({
    jobId: e.jobId,
    action: outcomeAction(e.outcome),
    reason: `Vehicle outcome: ${OUTCOME_COPY[e.outcome].title}`,
    detail: destinationOf(e),
    actorEmail: e.actorEmail,
    actorName: e.actorName,
  });
}
