/**
 * WHERE-clause builder for GET /api/fleet (and its facets / export). Every
 * user value is a bound parameter; the only literals are constants below.
 */
import { makeVehicleTypeNormalizer } from '@/lib/format/vehicleType';
import { CCE_PLACEHOLDERS } from '@/components/fleet/cceDisplay';
import { DUE_LEVELS, DUE_OR_OVERDUE, NO_SERVICING_STATUS } from '@/components/fleet/tabs/servicingStatus';

/** `cceIs` value for rows with no real CCE (NULL or a spreadsheet placeholder). */
export const UNASSIGNED_CCE = '__none__';

export interface FilterParam {
  name: string;
  size: number;
  value: string;
}

export interface ListingFilter {
  conditions: string[];
  params: FilterParam[];
}

const sqlText = (s: string) => `'${s.replace(/'/g, "''")}'`;
/** Unicode literal — the placeholders include dashes outside the code page. */
const sqlNText = (s: string) => `N${sqlText(s)}`;
const DUE_SQL = `servicing_overdue IN (${DUE_LEVELS.map(sqlText).join(', ')})`;
const UNASSIGNED_SQL = `(cce_customer IS NULL OR UPPER(LTRIM(RTRIM(cce_customer))) IN (${CCE_PLACEHOLDERS.map(sqlNText).join(', ')}))`;

/** Raw `vehicle_type` spellings whose normalised label is `label` (case-insensitive). */
export function rawTypesFor(label: string, distinct: readonly (string | null)[]): { values: string[]; includeNull: boolean } {
  const normalise = makeVehicleTypeNormalizer(distinct);
  const want = label.trim().toUpperCase();
  const values = distinct.filter((raw): raw is string => raw != null && normalise(raw).toUpperCase() === want);
  const includeNull = normalise(null).toUpperCase() === want;
  if (values.length === 0 && !includeNull) return { values: [label.trim()], includeNull };
  return { values, includeNull };
}

function typeFilter(label: string, distinct: readonly (string | null)[], out: ListingFilter): void {
  const { values, includeNull } = rawTypesFor(label, distinct);
  const names = values.map((value, i) => {
    out.params.push({ name: `pVtype${i}`, size: 50, value });
    return `@pVtype${i}`;
  });
  const parts = [names.length ? `vehicle_type IN (${names.join(', ')})` : '', includeNull ? 'vehicle_type IS NULL' : ''].filter(Boolean);
  out.conditions.push(`(${parts.join(' OR ')})`);
}

function servicingFilter(svc: string, overdue: string, out: ListingFilter): void {
  if (svc === NO_SERVICING_STATUS) out.conditions.push("(servicing_overdue IS NULL OR LTRIM(RTRIM(servicing_overdue)) = '')");
  else if (svc === DUE_OR_OVERDUE || (!svc && overdue === 'servicing')) out.conditions.push(DUE_SQL);
  else if (svc) {
    out.params.push({ name: 'pSvc', size: 50, value: svc });
    out.conditions.push('servicing_overdue = @pSvc');
  }
}

function cceFilter(cce: string, cceIs: string, out: ListingFilter): void {
  if (cceIs === UNASSIGNED_CCE) out.conditions.push(UNASSIGNED_SQL);
  else if (cceIs) {
    out.params.push({ name: 'pCceIs', size: 255, value: cceIs });
    out.conditions.push('cce_customer = @pCceIs');
  }
  if (cce) {
    out.params.push({ name: 'pCce', size: 100, value: `%${cce}%` });
    out.conditions.push('cce_customer LIKE @pCce');
  }
}

/** Scope only (IDLE tab vs assigned vehicles) — shared by the list and its facets. */
export function scopeFilter(sp: URLSearchParams, out: ListingFilter = { conditions: [], params: [] }): ListingFilter {
  const customer = sp.get('customer')?.trim() ?? '';
  const excludeCustomer = sp.get('excludeCustomer')?.trim() ?? '';
  if (customer) {
    out.params.push({ name: 'pCustomer', size: 200, value: customer });
    out.conditions.push('customer_name = @pCustomer');
  }
  if (excludeCustomer) {
    out.params.push({ name: 'pExclCustomer', size: 200, value: excludeCustomer });
    out.conditions.push('(customer_name IS NULL OR customer_name <> @pExclCustomer)');
  }
  return out;
}

/**
 * Conditions for the list. `distinctTypes` = every raw `vehicle_type` (only
 * needed when `type` is set) so a normalised label matches all its spellings.
 */
export function buildListingFilter(sp: URLSearchParams, distinctTypes: readonly (string | null)[]): ListingFilter {
  const out: ListingFilter = { conditions: [], params: [] };
  const search = sp.get('q')?.trim() ?? '';
  if (search) {
    out.params.push({ name: 'pSearch', size: 100, value: `%${search}%` });
    out.conditions.push('(vehicle_no LIKE @pSearch OR model LIKE @pSearch OR customer_name LIKE @pSearch OR cce_customer LIKE @pSearch)');
  }
  const type = sp.get('type')?.trim() ?? '';
  if (type) typeFilter(type, distinctTypes, out);
  cceFilter(sp.get('cce') ?? '', sp.get('cceIs')?.trim() ?? '', out);
  scopeFilter(sp, out);
  servicingFilter(sp.get('svc')?.trim() ?? '', sp.get('overdue') ?? '', out);
  return out;
}
