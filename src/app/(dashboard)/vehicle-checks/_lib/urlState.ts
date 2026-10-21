// Vehicle checks filters live in the URL (?plate&agreement&from&to&role&
// newDamage&page&id) so a search — or one check — can be pasted to a colleague.
import { CONDITION_ROLES, type ConditionRole } from '@/lib/vehicleCondition/types';

export interface ChecksFilters {
  plate: string;
  agreement: string;
  /** YYYY-MM-DD, Singapore calendar day. */
  from: string;
  to: string;
  role: ConditionRole | '';
  newDamage: boolean;
  page: number;
}

export const EMPTY_FILTERS: ChecksFilters = { plate: '', agreement: '', from: '', to: '', role: '', newDamage: false, page: 1 };

type ParamReader = { get(name: string): string | null };

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Plates are searched upper-case with no spaces (the server normalises the same way). */
export function normalizePlateInput(raw: string): string {
  return raw.toUpperCase().replace(/\s+/g, '').slice(0, 20);
}

export function filtersFromParams(params: ParamReader): ChecksFilters {
  const date = (k: string) => {
    const v = (params.get(k) ?? '').trim();
    return YMD.test(v) ? v : '';
  };
  const role = params.get('role') ?? '';
  const page = Number(params.get('page'));
  return {
    plate: normalizePlateInput(params.get('plate') ?? ''),
    agreement: (params.get('agreement') ?? '').trim().slice(0, 50),
    from: date('from'),
    to: date('to'),
    role: (CONDITION_ROLES as readonly string[]).includes(role) ? (role as ConditionRole) : '',
    newDamage: params.get('newDamage') === '1',
    page: Number.isInteger(page) && page >= 1 ? page : 1,
  };
}

/** Selected check id (?id=), only when it looks like a condition id. */
export function selectedIdFromParams(params: ParamReader): string | null {
  const id = (params.get('id') ?? '').trim();
  return UUID.test(id) ? id : null;
}

/** Filters → query string, dropping defaults so URLs stay short. Shared by page URL and API. */
export function filtersToParams(f: ChecksFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.plate) p.set('plate', f.plate);
  if (f.agreement) p.set('agreement', f.agreement);
  if (f.from) p.set('from', f.from);
  if (f.to) p.set('to', f.to);
  if (f.role) p.set('role', f.role);
  if (f.newDamage) p.set('newDamage', '1');
  if (f.page > 1) p.set('page', String(f.page));
  return p;
}

export function pageHref(f: ChecksFilters, id: string | null): string {
  const p = filtersToParams(f);
  if (id) p.set('id', id);
  const qs = p.toString();
  return qs ? `/vehicle-checks?${qs}` : '/vehicle-checks';
}
