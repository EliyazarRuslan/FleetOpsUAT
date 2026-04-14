import { db } from './db';

/** Incentive rates per job type (SGD) */
const RATES: Record<string, number> = {
  OPEN_RENTAL: 8,
  CLOSE_RENTAL: 8,
  REPLACEMENT_DELIVERY: 10,
  WORKSHOP_SEND: 6,
  COLLECTION: 6,
  DELIVERY: 6,
  EXCHANGE: 10,
  BREAKDOWN_RESPONSE: 15,
  RECOVERY: 20,
  SERVICING: 5,
  LTA_INSPECTION: 5,
  WASH: 3,
  DETAILING: 5,
  QC_INSPECTION: 4,
  AD_HOC: 5,
  TEST_DRIVE: 5,
};

/** Auto-create incentive when a job is completed by a named PIC */
export async function createIncentiveForJob(
  jobId: string,
  driverName: string,
  jobType: string,
): Promise<void> {
  const amount = RATES[jobType] ?? 5;

  await db.incentive.create({
    data: {
      driverName,
      jobId,
      jobType,
      amount,
      status: 'PENDING',
      notes: `Auto-generated on job completion`,
    },
  });
}
