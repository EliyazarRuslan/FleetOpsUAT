import { createHash, randomUUID } from 'node:crypto';
import { getPool, sql } from '@/lib/db';
import { nextDueDate, singaporeToday } from '@/lib/maintenance/rules';
import { mutationSchema, type MaintenanceMutation } from '@/lib/maintenance/validation';
import type { MaintenancePlan } from '@/lib/maintenance/types';
import { MaintenanceError } from './errors';
import { assertMileageChronology, assertRetry } from './consistency';
import { readState, request } from './repository';

function payloadHash(mutation: MaintenanceMutation) {
  return createHash('sha256').update(JSON.stringify(mutation)).digest('hex');
}
async function lock(transaction: sql.Transaction, resource: string) {
  const result = await request(transaction).input('resource', sql.NVarChar(255), resource).query(`
 DECLARE @result int;
 EXEC @result=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000;
 SELECT @result result;`);
  if (result.recordset[0].result < 0)
    throw new MaintenanceError('Another maintenance update is in progress. Please retry.');
}
async function addReading(
  transaction: sql.Transaction,
  vehicleId: string,
  actorId: number,
  date: string,
  km: number,
  source: string
) {
  await request(transaction)
    .input('id', sql.UniqueIdentifier, randomUUID())
    .input('vehicleId', sql.NVarChar(100), vehicleId)
    .input('actorId', sql.Int, actorId)
    .input('date', sql.VarChar(10), date)
    .input('km', sql.Int, km)
    .input('source', sql.NVarChar(80), source)
    .query(`INSERT INTO fc_maintenance_readings(id,vehicle_id,reading_date,km,source,actor_id)
   VALUES(@id,@vehicleId,CONVERT(date,@date,23),@km,@source,@actorId)`);
}
async function savePlan(
  transaction: sql.Transaction,
  vehicleId: string,
  plan: MaintenancePlan,
  expectedRevision: number
) {
  const result = await request(transaction)
    .input('vehicleId', sql.NVarChar(100), vehicleId)
    .input('category', sql.VarChar(16), plan.category)
    .input('revision', sql.Int, plan.revision)
    .input('expectedRevision', sql.Int, expectedRevision)
    .input('json', sql.NVarChar(sql.MAX), JSON.stringify(plan)).query(`
  IF @expectedRevision=0
   INSERT INTO fc_maintenance_plans(vehicle_id,category,revision,plan_json) VALUES(@vehicleId,@category,@revision,@json);
  ELSE
   UPDATE fc_maintenance_plans SET revision=@revision,plan_json=@json,updated_at=SYSDATETIME()
   WHERE vehicle_id=@vehicleId AND category=@category AND revision=@expectedRevision;
  SELECT @@ROWCOUNT changed;`);
  if (result.recordset[0].changed !== 1)
    throw new MaintenanceError('The maintenance plan changed. Reload and try again.');
}
/** All authoritative reads and writes use the write connection in one serializable transaction.
 * App locks serialize this module's writers; serializable source reads also protect
 * against concurrent legacy odometer changes while validating a new reading.
 */
export async function mutateMaintenance(
  vehicleId: string,
  actorId: number,
  input: MaintenanceMutation
): Promise<void> {
  const mutation = mutationSchema.parse(input),
    hash = payloadHash(mutation);
  const transaction = new sql.Transaction(await getPool());
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try {
    await lock(transaction, `maintenance-request:${mutation.requestId}`);
    const retry = await request(transaction).input(
      'requestId',
      sql.UniqueIdentifier,
      mutation.requestId
    ).query(`
   SELECT actor_id actorId,vehicle_id vehicleId,payload_hash hash FROM fc_maintenance_requests WHERE request_id=@requestId`);
    if (retry.recordset[0]) {
      assertRetry(retry.recordset[0], actorId, vehicleId, hash);
      await transaction.commit();
      return;
    }
    // Action-time rules run after retry lookup so a successful appointment can
    // be safely retried after midnight without advancing the plan again.
    if (mutation.action === 'schedule' && mutation.date && mutation.date < singaporeToday()) {
      throw new MaintenanceError('Appointment cannot be in the past.', 400);
    }
    await lock(transaction, `maintenance-vehicle:${vehicleId}`);
    const exists = await request(transaction)
      .input('id', sql.NVarChar(100), vehicleId)
      .query('SELECT id FROM vehicles WITH (UPDLOCK,HOLDLOCK) WHERE id=@id');
    if (!exists.recordset[0]) throw new MaintenanceError('Vehicle not found.', 404);
    const state = await readState(transaction, vehicleId, '', singaporeToday());
    const vehicle = state.vehicles[0];
    if (mutation.action === 'mileage') {
      assertMileageChronology(state.readings, mutation.date, mutation.km);
      await addReading(
        transaction,
        vehicleId,
        actorId,
        mutation.date,
        mutation.km,
        'CCE mileage entry'
      );
    } else {
      const assessed = vehicle.plans.find((plan) => plan.category === mutation.category)!;
      const { assessment: _assessment, ...current } = assessed;
      void _assessment;
      if (current.revision !== mutation.revision)
        throw new MaintenanceError('The maintenance plan changed. Reload and try again.');
      let plan: MaintenancePlan = {
        ...current,
        revision: current.revision + 1,
        source: 'FleetOps',
      };
      if (mutation.action === 'configure') {
        const {
          intervalMonths,
          intervalKm,
          lastDate,
          lastKm,
          nextDate,
          nextKm,
          warningDays,
          warningKm,
        } = mutation;
        const lastCompletion = state.history.find((item) => item.category === mutation.category);
        if (
          lastCompletion &&
          (!lastDate ||
            lastDate < lastCompletion.date ||
            lastKm === null ||
            lastKm < lastCompletion.km)
        )
          throw new MaintenanceError(
            'A plan baseline cannot precede its recorded maintenance history.'
          );
        if (
          lastDate &&
          lastKm !== null &&
          (lastDate !== current.lastDate || lastKm !== current.lastKm)
        ) {
          assertMileageChronology(state.readings, lastDate, lastKm);
          await addReading(
            transaction,
            vehicleId,
            actorId,
            lastDate,
            lastKm,
            'Maintenance baseline'
          );
        }
        plan = {
          ...plan,
          intervalMonths,
          intervalKm,
          lastDate,
          lastKm,
          warningDays,
          warningKm,
          nextDate:
            nextDate ?? (intervalMonths && lastDate ? nextDueDate(lastDate, intervalMonths) : null),
          nextKm: nextKm ?? (intervalKm !== null && lastKm !== null ? lastKm + intervalKm : null),
        };
      } else if (mutation.action === 'schedule') {
        if (
          current.intervalMonths === null &&
          current.intervalKm === null &&
          current.nextDate === null &&
          current.nextKm === null
        )
          throw new MaintenanceError('Configure a maintenance plan before scheduling work.', 422);
        plan = {
          ...plan,
          scheduledDate: mutation.date,
          workshop: mutation.date ? mutation.workshop || null : null,
        };
      } else {
        if (current.intervalMonths === null && current.intervalKm === null)
          throw new MaintenanceError(
            'Configure a maintenance interval before recording completion.',
            422
          );
        if (current.lastDate && mutation.date < current.lastDate)
          throw new MaintenanceError('Completion cannot precede the previous maintenance date.');
        if (current.lastKm !== null && mutation.km < current.lastKm)
          throw new MaintenanceError(
            'Completion mileage cannot precede the previous maintenance mileage.'
          );
        assertMileageChronology(state.readings, mutation.date, mutation.km);
        await addReading(
          transaction,
          vehicleId,
          actorId,
          mutation.date,
          mutation.km,
          'Maintenance completion'
        );
        await request(transaction)
          .input('id', sql.UniqueIdentifier, randomUUID())
          .input('vehicleId', sql.NVarChar(100), vehicleId)
          .input('actorId', sql.Int, actorId)
          .input('date', sql.VarChar(10), mutation.date)
          .input('km', sql.Int, mutation.km)
          .input('category', sql.VarChar(16), mutation.category)
          .input('outcome', sql.VarChar(16), mutation.outcome)
          .input('notes', sql.NVarChar(2000), mutation.notes).query(`
      INSERT INTO fc_maintenance_history(id,vehicle_id,category,completion_date,km,outcome,notes,actor_id)
      VALUES(@id,@vehicleId,@category,CONVERT(date,@date,23),@km,@outcome,@notes,@actorId)`);
        plan = {
          ...plan,
          lastDate: mutation.date,
          lastKm: mutation.km,
          scheduledDate: null,
          workshop: null,
          nextDate: current.intervalMonths
            ? nextDueDate(mutation.date, current.intervalMonths)
            : null,
          nextKm: current.intervalKm !== null ? mutation.km + current.intervalKm : null,
        };
      }
      await savePlan(transaction, vehicleId, plan, mutation.revision);
    }
    await request(transaction)
      .input('requestId', sql.UniqueIdentifier, mutation.requestId)
      .input('vehicleId', sql.NVarChar(100), vehicleId)
      .input('actorId', sql.Int, actorId)
      .input('hash', sql.Char(64), hash)
      .input('json', sql.NVarChar(sql.MAX), JSON.stringify(mutation))
      .query(`INSERT INTO fc_maintenance_requests(request_id,vehicle_id,actor_id,payload_hash,payload_json)
    VALUES(@requestId,@vehicleId,@actorId,@hash,@json)`);
    await transaction.commit();
  } catch (error) {
    await transaction.rollback().catch((rollbackError) => {
      console.error('Preventive maintenance rollback failed', rollbackError);
    });
    throw error;
  }
}
