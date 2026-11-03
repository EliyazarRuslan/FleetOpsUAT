'use client';

/**
 * Lookup presets for `Combobox` — one hook per master list, each backed by an
 * existing GET endpoint. People lists come from endpoints that already drop
 * service / test accounts server-side (see src/server/people/serviceAccounts.ts);
 * that module is server-only and is not imported here.
 *
 *   const [q, setQ] = useState('');
 *   const plates = usePlateOptions(q);
 *   <Combobox {...plates} onQueryChange={setQ} noun="plates" … />
 */

import { useQuery } from '@tanstack/react-query';
import { useDebounced } from '@/hooks/useDebounced';
import type { ComboboxOption } from './comboboxModel';

export interface LookupResult {
  options: ComboboxOption[];
  loading: boolean;
  loadError: boolean;
  /** Message for the empty list before the user has typed enough. */
  prompt?: string;
}

interface Envelope<T> {
  success: boolean;
  data?: T[];
}

const FIVE_MIN = 5 * 60_000;

async function getList<T>(url: string): Promise<T[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Lookup failed (HTTP ${res.status})`);
  const json = (await res.json()) as Envelope<T>;
  return json.success ? json.data ?? [] : [];
}

function toResult(q: { data?: ComboboxOption[]; isLoading: boolean; isError: boolean }, prompt?: string): LookupResult {
  return { options: q.data ?? [], loading: q.isLoading, loadError: q.isError, prompt };
}

/** Distinct, trimmed, non-empty labels as options (value = label). */
export function namesToOptions(names: readonly (string | null | undefined)[]): ComboboxOption[] {
  const seen = new Set<string>();
  return names.flatMap((raw) => {
    const name = raw?.trim();
    if (!name || seen.has(name.toLowerCase())) return [];
    seen.add(name.toLowerCase());
    return [{ value: name, label: name }];
  });
}

const PLATE_MIN_CHARS = 2;

/** Fleet plates (fc_fleet_listing) via GET /api/detailing/vehicle-suggest — search-as-you-type, 2+ chars. */
export function usePlateOptions(query: string): LookupResult {
  const q = useDebounced(query.trim().toUpperCase(), 250);
  const enabled = q.length >= PLATE_MIN_CHARS;
  const { data, isLoading, isError } = useQuery({
    queryKey: ['lookup', 'plates', q],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const rows = await getList<{ plate: string; model: string | null; customer: string | null }>(
        `/api/detailing/vehicle-suggest?q=${encodeURIComponent(q)}`,
      );
      return rows.map((r) => ({ value: r.plate, label: r.plate, hint: [r.model, r.customer].filter(Boolean).join(' · ') }));
    },
  });
  return toResult({ data, isLoading: enabled && isLoading, isError }, enabled ? undefined : 'Type 2 or more characters of the plate');
}

/** Customers (fc_customers) via GET /api/customers?q= — search-as-you-type. Value is the customer name. */
export function useCustomerOptions(query: string): LookupResult {
  const q = useDebounced(query.trim(), 250);
  const res = useQuery({
    queryKey: ['lookup', 'customers', q],
    staleTime: 60_000,
    queryFn: async () => {
      const rows = await getList<{ code: string | null; name: string | null }>(
        `/api/customers?limit=20${q ? `&q=${encodeURIComponent(q)}` : ''}`,
      );
      return rows.flatMap((r) => (r.name ? [{ value: r.name, label: r.name, hint: r.code ?? undefined }] : []));
    },
  });
  return toResult(res);
}

/** Active workshops (Settings → Workshops) via GET /api/settings/workshops?active=1. */
export function useWorkshopOptions(): LookupResult {
  const res = useQuery({
    queryKey: ['workshops', 'active', 'options'],
    staleTime: FIVE_MIN,
    queryFn: async () => namesToOptions((await getList<{ label: string }>('/api/settings/workshops?active=1')).map((w) => w.label)),
  });
  return toResult(res);
}

/** Job types (Settings → Job Types) for a category via GET /api/settings/job-types. */
export function useJobTypeOptions(category: 'DETAILING' | 'RECOVERY' = 'DETAILING'): LookupResult {
  const res = useQuery({
    queryKey: ['job-types', category, 'options'],
    staleTime: FIVE_MIN,
    queryFn: async () => namesToOptions((await getList<{ label: string }>(`/api/settings/job-types?category=${category}`)).map((t) => t.label)),
  });
  return toResult(res);
}

interface CceRow { fullName: string | null; cce: string | null }

/**
 * CCE options. Fleet listing, accident and breakdown records store the CCE
 * CODE (e.g. ALICEHUNGYN), so the code is the value; the name is the label.
 * Rows without a code can't be stored and are skipped.
 */
export function cceToOptions(rows: readonly CceRow[]): ComboboxOption[] {
  const seen = new Set<string>();
  return rows.flatMap((r) => {
    const code = r.cce?.trim();
    if (!code || seen.has(code)) return [];
    seen.add(code);
    return [{ value: code, label: r.fullName?.trim() || code, hint: code }];
  });
}

/** Active CCEs (Settings → CCE users) via GET /api/settings/cce-users. Value is the CCE code; label is the name. */
export function useCceOptions(): LookupResult {
  const res = useQuery({
    queryKey: ['cce-users', 'options'],
    staleTime: FIVE_MIN,
    queryFn: async () => cceToOptions(await getList<CceRow>('/api/settings/cce-users')),
  });
  return toResult(res);
}

/** Active salespersons (Settings → Salespersons) via GET /api/salespersons?activeOnly=1 (role-gated: others see a load error). */
export function useSalespersonOptions(): LookupResult {
  const res = useQuery({
    queryKey: ['salespersons', 'active', 'options'],
    staleTime: FIVE_MIN,
    queryFn: async () => namesToOptions((await getList<{ name: string }>('/api/salespersons?activeOnly=1')).map((s) => s.name)),
  });
  return toResult(res);
}

/**
 * Fallback vehicle type codes, used until (or if) the data-built list below
 * can't load — e.g. a role without Fleet Listing access.
 */
export const VEHICLE_TYPE_OPTIONS: readonly ComboboxOption[] = [
  { value: 'PV', label: 'PV', hint: 'Passenger vehicle' },
  { value: 'CV', label: 'CV', hint: 'Commercial vehicle' },
  { value: 'BV', label: 'BV' },
];

/**
 * Vehicle types as the fleet actually records them: the distinct
 * fc_fleet_listing.vehicle_type values, normalised by @/lib/format/vehicleType
 * (GET /api/fleet/facets). "Unknown" (blanks / spreadsheet errors) is not
 * offered. Known codes keep their hint.
 */
export function vehicleTypesToOptions(types: readonly { value: string; count?: number }[]): ComboboxOption[] {
  const hints = new Map(VEHICLE_TYPE_OPTIONS.map((o) => [o.value, o.hint]));
  return namesToOptions(types.map((t) => t.value).filter((v) => v !== 'Unknown')).map((o) => ({ ...o, hint: hints.get(o.value) }));
}

/** Fleet vehicle types built from the data, falling back to PV / CV / BV. */
export function useVehicleTypeOptions(): LookupResult {
  const res = useQuery({
    queryKey: ['fleet-facets', 'vehicle-types'],
    staleTime: FIVE_MIN,
    queryFn: async () => {
      const res = await fetch('/api/fleet/facets');
      if (!res.ok) throw new Error(`Lookup failed (HTTP ${res.status})`);
      const json = (await res.json()) as { data?: { types?: { value: string; count?: number }[] } };
      return vehicleTypesToOptions(json.data?.types ?? []);
    },
  });
  const options = res.data && res.data.length > 0 ? res.data : [...VEHICLE_TYPE_OPTIONS];
  return { options, loading: res.isLoading, loadError: false };
}
