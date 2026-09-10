import { getReadPool, sql } from '@/lib/db';
import {
  MAINTENANCE_CATEGORIES,
  type MaintenancePlan,
  type MileageReading,
  type MaintenanceDetail,
  type MaintenanceVehicle,
} from '@/lib/maintenance/types';
import { assessPlan, nextDueDate, singaporeToday } from '@/lib/maintenance/rules';
import type { ListQuery } from '@/lib/maintenance/validation';
import { MaintenanceError } from './errors';
import { selectMaintenance } from './queries';
import { importedPlanFields } from './imported';
export type SqlConnection = sql.ConnectionPool | sql.Transaction;
export function request(connection: SqlConnection) {
  return connection instanceof sql.Transaction
    ? new sql.Request(connection)
    : new sql.Request(connection);
}
export function emptyPlan(category: MaintenancePlan['category']): MaintenancePlan {
  return {
    category,
    revision: 0,
    intervalMonths: null,
    intervalKm: null,
    lastDate: null,
    lastKm: null,
    nextDate: null,
    nextKm: null,
    warningDays: 30,
    warningKm: 1000,
    scheduledDate: null,
    workshop: null,
    source: 'Unconfigured',
  };
}
export interface ReadState {
  vehicles: MaintenanceVehicle[];
  readings: (MileageReading & { vehicleId: string })[];
  history: MaintenanceDetail['history'];
}
export async function readState(
  connection: SqlConnection,
  vehicleId: string | null = null,
  q = '',
  today = singaporeToday()
): Promise<ReadState> {
  const result = await request(connection)
    .input('vehicleId', sql.NVarChar(100), vehicleId)
    .input('q', sql.NVarChar(100), q)
    .input('today', sql.VarChar(10), today)
    .query(selectMaintenance);
  const sets = result.recordsets as sql.IRecordSet<Record<string, unknown>>[];
  const readings = sets[3] as unknown as ReadState['readings'];
  const saved = new Map<string, MaintenancePlan>();
  for (const p of sets[1])
    saved.set(`${p.vehicleId}:${p.category}`, {
      ...JSON.parse(String(p.planJson)),
      revision: p.revision,
    } as MaintenancePlan);
  const imported = new Map(sets[2].map((row) => [String(row.vehicleId), row]));
  const latest = new Map<string, MileageReading>();
  for (const r of readings)
    if (!latest.has(r.vehicleId))
      latest.set(r.vehicleId, { km: r.km, date: r.date, source: r.source });
  const vehicles = sets[0].map((row) => {
    const id = String(row.id),
      mileage = latest.get(id) ?? null;
    const plans = MAINTENANCE_CATEGORIES.map((category) => {
      let plan = saved.get(`${id}:${category}`);
      if (!plan) {
        plan = emptyPlan(category);
        const fallback = category === 'SERVICING' ? imported.get(id) : undefined;
        if (fallback) {
          plan = { ...plan, ...importedPlanFields(fallback, today) };
        }
      }
      plan = {
        ...plan,
        nextDate:
          plan.nextDate ??
          (plan.lastDate && plan.intervalMonths
            ? nextDueDate(plan.lastDate, plan.intervalMonths)
            : null),
        nextKm:
          plan.nextKm ??
          (plan.lastKm !== null && plan.intervalKm !== null ? plan.lastKm + plan.intervalKm : null),
      };
      return { ...plan, assessment: assessPlan(plan, mileage, today) };
    });
    return {
      id,
      vehicleNumber: String(row.vehicleNumber),
      model: String(row.model),
      cceOwner: row.cceOwner == null ? null : String(row.cceOwner),
      mileage,
      plans,
    };
  });
  return { vehicles, readings, history: sets[4] as unknown as MaintenanceDetail['history'] };
}
export async function getMaintenanceDetail(vehicleId: string): Promise<MaintenanceDetail> {
  const state = await readState(await getReadPool(), vehicleId);
  if (!state.vehicles[0]) throw new MaintenanceError('Vehicle not found.', 404);
  return { ...state.vehicles[0], history: state.history };
}
export async function listMaintenance(query: ListQuery) {
  const state = await readState(await getReadPool(), null, query.q);
  const matching = state.vehicles.filter((vehicle) =>
    vehicle.plans.some(
      (plan) =>
        (!query.category || plan.category === query.category) &&
        (!query.status || plan.assessment.status === query.status)
    )
  );
  return {
    data: matching.slice((query.page - 1) * 50, query.page * 50),
    meta: { total: matching.length, page: query.page, pageSize: 50 },
  };
}
