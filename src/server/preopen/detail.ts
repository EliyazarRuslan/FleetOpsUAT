// The /pre-open drawer's view of one check (spec 2026-11-02 §5–§6). Read on
// the pool the caller passes (the write pool, so the rowVersion is fresh after
// a write). Stage 1 condition evidence comes through here, behind the pre-open
// view gate, not through /api/vehicle-checks (whose module the QC Lead may not
// hold); it reuses getVehicleCheckDetail, so no new condition query. The QC
// PDF URL never leaves the server: the view says `pdfReady` and staff fetch
// the file through GET /api/pre-open/[id]/pdf. The submitter's internal mobile
// user id (submittedBy) is dropped too, as on the event trail: the name stays.
import { sql } from '@/lib/db';
import { qcSignState, type QcSignState } from '@/lib/preopen/lifecycle';
import { suggestedPreopenStatus, type PreopenStatusChoice } from '@/lib/preopen/vehicleStatus';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { VoucherField, VoucherFieldValue, VoucherFormData } from '@/lib/vehicleVouchers/types';
import { getVehicleCheckDetail, type StaffPhoto, type VehicleCheckDetail } from '@/server/vehicleCondition/staffDetail';
import { parseFormData } from '@/server/vehicleVoucherForms/voucherRows';
import { rows } from '@/server/vendorPortal/sqlRows';
import { PreopenError } from './errors';
import { listPreopenEvents, type PreopenEvent } from './events';
import { readActions, readHeader, type PreopenActionRow, type PreopenCheckHeader } from './rows';
import { hasPreopenQcSchema } from './schema';
import type { Exec } from './txn';

type Pool = { request: () => sql.Request };

export interface Stage1Field {
  key: string;
  label: string;
  value: string | null;
  /** The inline detail blank of a select-with-detail field ("Which lights"). */
  detail: string | null;
}

export interface Stage1Section {
  key: string;
  title: string;
  fields: Stage1Field[];
}

/** The trail as shown to staff: the mobile user's internal id is dropped (the name stays). */
export type PreopenEventView = Omit<PreopenEvent, 'actorMobileUserId'>;

export interface PreopenCheckDetail extends Omit<PreopenCheckHeader, 'qcPdfUrl' | 'submittedBy'> {
  pdfReady: boolean;
  actions: PreopenActionRow[];
  events: PreopenEventView[];
  /** Stage 1 answers rendered through the template: labels and values only (read-only, E4). */
  formSections: Stage1Section[];
  /** The bodywork condition (diagram, marks, photos); null when the check has none. */
  stage1: VehicleCheckDetail | null;
  /** Action-item photos: condition photos of kind OTHER with angle ITEM-<n>. */
  itemPhotos: StaffPhoto[];
  qcSignState: QcSignState;
  suggestedStatus: PreopenStatusChoice | null;
}

const ITEM_ANGLE = /^ITEM-\d+$/;

function display(value: VoucherFieldValue | undefined): string | null {
  if (value == null) return null;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const text = String(value).trim();
  return text === '' ? null : text;
}

function renderField(sectionKey: string, field: VoucherField, data: VoucherFormData): Stage1Field {
  const key = voucherFieldValueKey(sectionKey, field.key);
  return {
    key: field.key,
    label: field.label,
    value: display(data[key]),
    detail: field.kind === 'selectDetail' ? display(data[`${key}.detail`]) : null,
  };
}

/** Pure: the Stage 1 form data rendered through PREOPEN_TEMPLATE. */
export function renderStage1Form(data: VoucherFormData): Stage1Section[] {
  return PREOPEN_TEMPLATE.sections.map((s) => ({
    key: s.key,
    title: s.title,
    fields: s.fields.map((f) => renderField(s.key, f, data)),
  }));
}

async function readFormData(exec: Exec, voucherId: number): Promise<VoucherFormData> {
  const r = rows(await exec().input('id', sql.Int, voucherId).query(
    'SELECT form_data FROM fc_vehicle_voucher_forms WHERE id = @id',
  ))[0];
  return parseFormData(r?.form_data);
}

const toEventView = (e: PreopenEvent): PreopenEventView => ({
  id: e.id, checkId: e.checkId, plate: e.plate, kind: e.kind, from: e.from, to: e.to, note: e.note,
  actorUserId: e.actorUserId, actorName: e.actorName, at: e.at,
});

export async function getCheckDetail(pool: Pool, id: string): Promise<PreopenCheckDetail> {
  if (!(await hasPreopenQcSchema(pool))) throw new PreopenError('NOT_READY', 'Pre-open QC is not set up on this database yet');
  const exec: Exec = () => pool.request();
  const header = await readHeader(exec, id);
  if (!header) throw new PreopenError('NOT_FOUND', 'Pre-open check not found');
  const [actions, formData, events, stage1] = await Promise.all([
    readActions(exec, id),
    readFormData(exec, header.voucherId),
    listPreopenEvents(id),
    header.conditionId ? getVehicleCheckDetail(header.conditionId) : Promise.resolve(null),
  ]);
  const { qcPdfUrl, ...withoutPdf } = header;
  // The submitter's mobile user id is internal; the name is shown instead.
  const rest = Object.fromEntries(
    Object.entries(withoutPdf).filter(([k]) => k !== 'submittedBy'),
  ) as Omit<PreopenCheckHeader, 'qcPdfUrl' | 'submittedBy'>;
  return {
    ...rest,
    pdfReady: qcPdfUrl !== null,
    actions,
    events: events.map(toEventView),
    formSections: renderStage1Form(formData),
    stage1,
    itemPhotos: (stage1?.photos ?? []).filter((p) => p.kind === 'OTHER' && ITEM_ANGLE.test(p.angle ?? '')),
    qcSignState: qcSignState(header.status, actions),
    suggestedStatus: suggestedPreopenStatus(header.status),
  };
}
