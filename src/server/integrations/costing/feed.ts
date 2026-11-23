import type { ConnectionPool } from 'mssql';

/**
 * Read-only feed for the Costing Portal: vehicle availability (with the
 * registration year from the fleet listing) and the customer directory.
 *
 * The mappers only trim, normalise empties to null and tidy the plate. They
 * never truncate: the portal rejects a feed with an out-of-bounds value, so
 * oversize source data must surface rather than be silently cut.
 */

const SOURCE_TABS = ['CLOSE_RENTAL', 'AVAILABLE', 'LOUST', 'LONG_TERM'] as const;
export type CostingSourceTab = (typeof SOURCE_TABS)[number];

export interface CostingFeedVehicle {
  plate: string;
  sourceTab: CostingSourceTab;
  category: string | null;
  status: string | null;
  makeModel: string | null;
  regYear: number | null;
  regDate: string | null;
  colour: string | null;
  mileage: string | null;
  contractEndDate: string | null;
  dateReadyToReturn: string | null;
  parking: string | null;
}

export interface CostingFeedCustomer {
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  salesman: string | null;
}

export interface CostingFeed {
  generatedAt: string;
  vehicles: CostingFeedVehicle[];
  customers: CostingFeedCustomer[];
}

export interface VehicleRow {
  vehicle_no: string | null;
  source_tab: string | null;
  category: string | null;
  status: string | null;
  va_make_model: string | null;
  fl_model: string | null;
  reg_year: unknown;
  reg_date: string | null;
  colour: string | null;
  mileage: string | null;
  contract_end_date: string | null;
  date_ready_to_return: string | null;
  parking: string | null;
}

export interface CustomerRow {
  customer_code: string | null;
  customer_name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  salesman: string | null;
}

const MIN_REG_YEAR = 1980;
const MAX_REG_YEAR = 2100;

const VEHICLES_SQL = `
  SELECT va.vehicle_no, va.source_tab, va.category, va.status,
         va.make_model AS va_make_model, fl.model AS fl_model, fl.reg_year, fl.reg_date,
         va.colour, va.mileage, va.contract_end_date, va.date_ready_to_return, va.parking
  FROM fc_vehicle_availability va
  LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = va.vehicle_no
  ORDER BY va.vehicle_no, va.source_tab`;

const CUSTOMERS_SQL = `
  SELECT customer_code, customer_name, address,
         COALESCE(NULLIF(LTRIM(RTRIM(phone)), ''), company_phone) AS phone,
         email, salesman
  FROM fc_customers
  ORDER BY customer_code`;

/** Trimmed text, or null for null/undefined/blank. */
function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed === '' ? null : trimmed;
}

function inRange(year: number): number | null {
  return Number.isInteger(year) && year >= MIN_REG_YEAR && year <= MAX_REG_YEAR ? year : null;
}

/** A 4-digit year (also `2019.0` or the number 2023) in 1980..2100, else null. */
export function toRegYear(raw: unknown): number | null {
  if (typeof raw === 'number') return inRange(raw);
  const value = text(raw);
  if (value === null) return null;
  const match = /^(\d{4})(?:\.0+)?$/.exec(value);
  return match ? inRange(Number(match[1])) : null;
}

function isSourceTab(value: string | null): value is CostingSourceTab {
  return value !== null && (SOURCE_TABS as readonly string[]).includes(value);
}

export function mapVehicleRow(row: VehicleRow): CostingFeedVehicle | null {
  const plate = text(row.vehicle_no)?.toUpperCase();
  const sourceTab = text(row.source_tab);
  if (!plate || !isSourceTab(sourceTab)) return null;
  return {
    plate,
    sourceTab,
    category: text(row.category),
    status: text(row.status),
    makeModel: text(row.fl_model) ?? text(row.va_make_model),
    regYear: toRegYear(row.reg_year),
    regDate: text(row.reg_date),
    colour: text(row.colour),
    mileage: text(row.mileage),
    contractEndDate: text(row.contract_end_date),
    dateReadyToReturn: text(row.date_ready_to_return),
    parking: text(row.parking),
  };
}

export function mapCustomerRow(row: CustomerRow): CostingFeedCustomer | null {
  const code = text(row.customer_code);
  const name = text(row.customer_name);
  if (!code || !name) return null;
  return {
    code,
    name,
    address: text(row.address),
    phone: text(row.phone),
    email: text(row.email),
    salesman: text(row.salesman),
  };
}

function compact<T>(items: readonly (T | null)[]): T[] {
  return items.filter((item): item is T => item !== null);
}

export async function loadCostingFeed(pool: ConnectionPool, now: Date): Promise<CostingFeed> {
  const [vehicleResult, customerResult] = await Promise.all([
    pool.request().query<VehicleRow>(VEHICLES_SQL),
    pool.request().query<CustomerRow>(CUSTOMERS_SQL),
  ]);
  return {
    generatedAt: now.toISOString(),
    vehicles: compact(vehicleResult.recordset.map(mapVehicleRow)),
    customers: compact(customerResult.recordset.map(mapCustomerRow)),
  };
}
