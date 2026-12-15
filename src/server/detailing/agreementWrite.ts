import type { Request } from 'mssql';
import { z } from 'zod';
import { getReadPool, sql } from '@/lib/db';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import type { AgreementFields } from '@/lib/agreementStatus';
import { lookupAgreementByPlate, lookupAgreementStatuses } from '@/server/maximo/agreementLookup';

export const agreementInput = z.string().transform(v => v.replace(/\s/g, ''))
  .pipe(z.string().max(50).regex(/^[a-zA-Z0-9/_-]*$/).toUpperCase()).nullish().transform(v => v || '');
export const agreementBody = z.object({
  agreementNo: agreementInput, agreementSource: z.never().optional(),
  agreementStatus: z.never().optional(), agreementCheckedAt: z.never().optional(),
});

export interface AgreementRow {
  id: string;
  vehicle_number: string | null;
  agreement_no: string | null;
  agreement_source: AgreementFields['agreementSource'];
  agreement_status: string | null;
  agreement_checked_at: Date | null;
}
type Decision = { no: string | null; status: string | null; source: AgreementFields['agreementSource']; checked: boolean };
const empty: Decision = { no: null, source: null, status: null, checked: false };

export function agreementFields(row: Record<string, unknown>): AgreementFields {
  return {
    agreementNo: row.agreement_no as string ?? null,
    agreementStatus: row.agreement_status as string ?? null,
    agreementSource: row.agreement_source as AgreementFields['agreementSource'] ?? null,
    agreementCheckedAt: row.agreement_checked_at ? new Date(row.agreement_checked_at as Date).toISOString() : null,
  };
}

export async function decideAgreement(plate: string, no: string): Promise<Decision> {
  const fallback: Decision = no ? { ...empty, no, source: 'MANUAL' } : empty;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  async function resolve(): Promise<Decision> {
    const match = await lookupAgreementByPlate(plate);
    if (expired || match.kind === 'unavailable') return fallback;
    if (match.kind === 'found' && (match.agreementNo === no || (!no && match.live))) {
      return { no: match.agreementNo, source: 'MAXIMO', status: match.status, checked: true };
    }
    if (!no) return { ...empty, checked: true };
    const statuses = await lookupAgreementStatuses([no]);
    return { ...fallback, status: statuses.get(no) ?? null, checked: true };
  }
  try {
    return await Promise.race([resolve(), new Promise<Decision>(done => {
      timer = setTimeout(() => { expired = true; done(fallback); }, 1500);
    })]);
  } catch (error) {
    console.error('[agreement] could not verify agreement:', error instanceof Error ? error.message : String((error as { reason?: string })?.reason ?? error));
    return fallback;
  } finally { clearTimeout(timer); }
}

export async function patchAgreement(row: AgreementRow, fields: Record<string, unknown>) {
  const oldPlate = row.vehicle_number ?? '';
  const plate = 'vehicleNumber' in fields ? String(fields.vehicleNumber ?? '') : oldPlate;
  const moved = normalizeVehiclePlate(plate) !== normalizeVehiclePlate(oldPlate);
  if ('agreementNo' in fields) {
    const no = agreementInput.parse(fields.agreementNo);
    // A cleared number stays cleared: MANUAL with no number tells the Maximo sync to leave it blank.
    if (!no) return row.agreement_no ? { ...empty, source: 'MANUAL' as const } : null;
    if (no !== row.agreement_no) return decideAgreement(plate, no);
  }
  if (moved && (!row.agreement_no || row.agreement_source === 'MAXIMO')) return decideAgreement(plate, '');
  return null;
}

export function bindAgreement(req: Request, value: Decision, copiedAt?: string) {
  req.input('agreementNo', sql.NVarChar(50), value.no);
  req.input('agreementStatus', sql.VarChar(24), value.status);
  req.input('agreementSource', sql.VarChar(16), value.source);
  if (copiedAt) req.input('copiedAt', sql.DateTime2, new Date(copiedAt));
  return {
    agreement_no: '@agreementNo', agreement_status: '@agreementStatus', agreement_source: '@agreementSource',
    agreement_checked_at: copiedAt ? '@copiedAt' : value.checked ? 'GETDATE()' : 'NULL',
  };
}

export async function prepareAgreementPatch(req: Request, id: string, fields: Record<string, string>) {
  if (!('agreementNo' in fields || 'vehicleNumber' in fields)) return null;
  const read = await getReadPool();
  const { recordset: [row] } = await read.request().input('id', sql.VarChar(100), id).query<AgreementRow>(`
    SELECT id, vehicle_number, agreement_no, agreement_source, agreement_status, agreement_checked_at
    FROM fc_detailing_jobs WHERE id = @id`);
  if (!row) return null;
  const value = await patchAgreement(row, fields);
  req.input('oldPlate', sql.NVarChar(50), row.vehicle_number);
  req.input('oldNo', sql.NVarChar(50), row.agreement_no);
  req.input('oldSource', sql.VarChar(16), row.agreement_source);
  const newNo = value ? value.no : row.agreement_no;
  const otherFields = Object.fromEntries(Object.entries(fields).filter(([key]) => key !== 'agreementNo'));
  return {
    auditFields: newNo === row.agreement_no ? otherFields : { ...otherFields, agreementNo: newNo ?? '' },
    guard: ` AND ISNULL(vehicle_number,'') = ISNULL(@oldPlate,'')
      AND ISNULL(agreement_no,'') = ISNULL(@oldNo,'') AND ISNULL(agreement_source,'') = ISNULL(@oldSource,'')`,
    clauses: value ? Object.entries(bindAgreement(req, value)).map(([col, expr]) => `${col} = ${expr}`) : [],
    oldNo: row.agreement_no, newNo,
  };
}
