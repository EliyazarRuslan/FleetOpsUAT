import type { ConnectionPool } from 'mssql';
import { parseSheetDate } from '@/lib/format/sheetDate';

/**
 * Read-only feed for the Costing Portal: vehicle availability (with the
 * registration year taken from a registration DATE) and the customer directory.
 *
 * `regYear` is the calendar year of the availability list's ORD date
 * (`fc_vehicle_availability.ord_date`), or of `fc_fleet_listing.reg_date` when
 * the ORD date is unreadable. When both are readable and name different years
 * it is null. Never the `reg_year` column: the Maximo importer and sheet
 * uploads fill that column with the manufacture year.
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
  /** Year of the ORD date, else of the registration date; null when neither is readable or they disagree. */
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
  ord_date: string | null;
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
         va.make_model AS va_make_model, fl.model AS fl_model, va.ord_date, fl.reg_date,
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

const sgYearFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Singapore', year: 'numeric' });

/**
 * Calendar year (1980 .. current Singapore year) of a readable registration
 * date, else null. Uses FleetOps' strict day-first sheet parser: "03/04/2023"
 * is 3 April 2023 (Singapore writes day first); impossible dates (31/02),
 * bare years, serials, free text and two dates in one cell give null.
 * Never guesses: text without a 4-digit year gets no century inferred, a
 * Date object is not read (its year is ambiguous at a year boundary), and a
 * future year is rejected (a car cannot be registered in the future).
 */
export function toRegYear(raw: unknown, now: Date): number | null {
  if (typeof raw !== 'string' || !/\d{4}/.test(raw)) return null;
  const parts = parseSheetDate(raw);
  if (!parts) return null;
  const year = inRange(parts.y);
  return year !== null && year <= Number(sgYearFormat.format(now)) ? year : null;
}

/** Year of the ORD date, else of the registration date; null when both are readable and disagree. */
export function registrationYear(ordDate: unknown, regDate: unknown, now: Date): number | null {
  const ord = toRegYear(ordDate, now);
  const reg = toRegYear(regDate, now);
  if (ord !== null && reg !== null && ord !== reg) return null;
  return ord ?? reg;
}

const UNKNOWN_MODEL = 'unknown';

/** Text, with the importer's placeholder "Unknown" treated as absent. */
function modelText(value: unknown): string | null {
  const t = text(value);
  return t === null || t.toLowerCase() === UNKNOWN_MODEL ? null : t;
}

function isSourceTab(value: string | null): value is CostingSourceTab {
  return value !== null && (SOURCE_TABS as readonly string[]).includes(value);
}

export function mapVehicleRow(row: VehicleRow, now: Date): CostingFeedVehicle | null {
  const plate = text(row.vehicle_no)?.toUpperCase();
  const sourceTab = text(row.source_tab);
  if (!plate || !isSourceTab(sourceTab)) return null;
  return {
    plate,
    sourceTab,
    category: text(row.category),
    status: text(row.status),
    makeModel: modelText(row.fl_model) ?? modelText(row.va_make_model),
    regYear: registrationYear(row.ord_date, row.reg_date, now),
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
    vehicles: compact(vehicleResult.recordset.map((row) => mapVehicleRow(row, now))),
    customers: compact(customerResult.recordset.map(mapCustomerRow)),
  };
}
