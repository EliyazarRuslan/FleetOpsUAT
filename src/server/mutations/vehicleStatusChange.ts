import { db } from '@/server/db';
import { canTransition } from '@/server/status/transitions';
import { pushStatusChanged } from '@/server/events';

export interface StatusChangeParams {
  vehicleId: string;
  newCode: string;
  source?: string;
  actorUserId: number;
  dateOut?: Date | null;
  dateReadyToReturn?: Date | null;
  workshopName?: string | null;
  replacementForVehicleId?: string | null;
  notes?: string | null;
  jobId?: string | null;
  breakdownCaseId?: string | null;
  assignmentId?: string | null;
}

export interface StatusChangeResult {
  previousCode: string | null;
  newCode: string;
  statusId: string;
}

/**
 * Change a vehicle's current status.
 *
 * 1. Validates transition (unless previousCode is null / first status)
 * 2. Marks all current statuses as not current
 * 3. Creates new status row with isCurrent = true
 * 4. Logs to vehicle_events
 *
 * Throws if transition is invalid.
 */
export async function changeVehicleStatus(params: StatusChangeParams): Promise<StatusChangeResult> {
  const {
    vehicleId,
    newCode,
    source = 'MANUAL',
    actorUserId,
    dateOut,
    dateReadyToReturn,
    workshopName,
    replacementForVehicleId,
    notes,
    jobId,
    breakdownCaseId,
    assignmentId,
  } = params;

  // Lock the stable parent row even when no current status exists. Every
  // transition then validates the state committed by the previous writer.
  const { created: newStatus, previousCode } = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM vehicles WITH (UPDLOCK, HOLDLOCK) WHERE id = ${vehicleId}`;
    const currentStatus = await tx.vehicleStatus.findFirst({
      where: { vehicleId, isCurrent: true },
      select: { code: true },
    });
    const previousCode = currentStatus?.code ?? null;
    if (previousCode && !canTransition(previousCode, newCode)) {
      throw new Error(`Invalid transition: ${previousCode} → ${newCode}`);
    }

    // Expire all current statuses
    await tx.vehicleStatus.updateMany({
      where: { vehicleId, isCurrent: true },
      data: { isCurrent: false, expiresAt: new Date() },
    });

    // Create new current status
    const created = await tx.vehicleStatus.create({
      data: {
        vehicleId,
        code: newCode,
        source,
        isCurrent: true,
        dateOut: dateOut ?? (newCode !== 'AVAILABLE' ? new Date() : null),
        dateReadyToReturn,
        workshopName,
        replacementForVehicleId,
        notes,
        jobId,
        breakdownCaseId,
        assignmentId,
      },
    });

    // Log event
    await tx.vehicleEvent.create({
      data: {
        vehicleId,
        actorUserId,
        eventType: 'STATUS_CHANGED',
        eventSummary: previousCode
          ? `Status changed: ${previousCode} → ${newCode}`
          : `Initial status set: ${newCode}`,
        eventPayload: JSON.stringify({
          from: previousCode,
          to: newCode,
          workshopName,
          notes,
        }),
      },
    });

    return { created, previousCode };
  });

  // Push real-time event
  pushStatusChanged({ vehicleId, from: previousCode, to: newCode });

  return {
    previousCode,
    newCode,
    statusId: newStatus.id,
  };
}
