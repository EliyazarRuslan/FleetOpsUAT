/**
 * A scripted close-rental check-in for the damage assessment store tests
 * (registers fakeDb handlers): locked CHECK_IN 'close' condition c-in with its
 * CHECK_OUT baseline c-out, marks, photos, the voucher, fleet model, customer
 * and the rate card.
 */
import { DEFAULT_RATES } from '@/lib/damageBilling/defaultRates';
import { onSql } from './fakeDb';

export const COND_IN = '11111111-1111-4111-8111-111111111111';
export const COND_OUT = '22222222-2222-4222-8222-222222222222';
export const ASSESSMENT_ID = '33333333-3333-4333-8333-333333333333';

type Row = Record<string, unknown>;

export const condRow = (over: Row = {}): Row => ({
  id: COND_IN, voucher_id: 42, section_key: 'close', role: 'CHECK_IN', vehicle_number: 'SGX1234A',
  chassis_no: null, agreement_no: 'AG-1', job_id: null, visit_seq: null, diagram_type: 'CAR',
  odometer_km: 10_500, energy: 'FUEL', fuel_eighths: 5, battery_pct: null, cleanliness: null, remarks: '',
  gps_status: 'OK', gps_lat: null, gps_lng: null, gps_accuracy_m: null, inspector_mobile_user_id: null,
  inspector_name: 'CCR', captured_at: new Date('2026-10-25T10:00:00Z'), baseline_condition_id: COND_OUT,
  locked_at: new Date('2026-10-25T10:30:00Z'), created_at: null, updated_at: null, ...over,
});

export const baselineRow = (over: Row = {}): Row => condRow({
  id: COND_OUT, section_key: 'open', role: 'CHECK_OUT', odometer_km: 10_000, fuel_eighths: 8, baseline_condition_id: null, ...over,
});

export const markRow = (id: string, over: Row = {}): Row => ({
  id, condition_id: COND_IN, view: 'LEFT', x: 0.5, y: 0.5, zone: 'Front door (L)', damage_type: 'SCRATCH',
  severity: 'MINOR', note: '', status: 'NEW', baseline_mark_id: null, created_at: null, ...over,
});

export interface ScenarioOptions {
  cond?: Row | null;
  baseline?: Row | null;
  marks?: Row[];
  photos?: Row[];
  formData?: Record<string, unknown>;
  voucherType?: string;
  model?: string | null;
  customer?: Row | null;
  rates?: readonly Row[];
  /** Another voucher row (e.g. the Open a one-leg Close links to), served by its id. */
  linkedVoucher?: { id: number; type: string; formData: Record<string, unknown>; status?: string };
}

export const DB_RATES: Row[] = DEFAULT_RATES.map((r) => ({
  code: r.code, category: r.category, price_table: r.priceTable, label: r.label, unit: r.unit, rate: r.rate,
  band_min: r.bandMin ?? null, band_max: r.bandMax ?? null, active: 1, sort: r.sort,
}));

export function scenario(o: ScenarioOptions = {}): void {
  const cond = o.cond === undefined ? condRow() : o.cond;
  const baseline = o.baseline === undefined ? baselineRow() : o.baseline;
  onSql(/FROM fc_vehicle_conditions c WHERE c\.id = @id/, (inputs) => {
    if (inputs.id === COND_OUT) return baseline ? [baseline] : [];
    return cond && inputs.id === cond.id ? [cond] : [];
  });
  onSql(/FROM fc_vehicle_condition_marks m\s+WHERE m\.condition_id = @condition_id/, (inputs) =>
    inputs.condition_id === COND_IN ? (o.marks ?? []) : []);
  onSql(/FROM fc_vehicle_condition_photos p WHERE p\.condition_id/, (inputs) =>
    inputs.condition_id === COND_IN ? (o.photos ?? []) : []);
  const own = {
    id: 42, voucher_type: o.voucherType ?? 'rental-st-passenger', status: 'SIGNED', company: 'ACME PTE LTD',
    form_data: JSON.stringify(o.formData ?? {}),
  };
  const linked = o.linkedVoucher;
  onSql(/FROM fc_vehicle_voucher_forms WHERE id = @id/, (inputs) => {
    if (linked && inputs.id === linked.id) {
      return [{
        id: linked.id, voucher_type: linked.type, status: linked.status ?? 'SIGNED', company: 'ACME PTE LTD',
        form_data: JSON.stringify(linked.formData),
      }];
    }
    return inputs.id === own.id ? [own] : [];
  });
  onSql(/FROM fc_fleet_listing/, o.model === null ? [] : [{ model: o.model ?? 'TOYOTA COROLLA ALTIS' }]);
  onSql(/FROM fc_agreements a LEFT JOIN fc_customers/, o.customer === null ? [] : [o.customer ?? { customer_code: 'C001', customer_name: 'Acme Pte Ltd' }]);
  onSql(/FROM fc_damage_rates ORDER BY/, [...(o.rates ?? DB_RATES)]);
}
