// Pure builder for the work-order FleetOps sends to Maximo. Client-safe: no server imports, env or clock.
import { HeldError } from './errors';
import type { ApprovedQuotation, JobSnapshot, MaximoAsset, WorkOrderIntent } from './types';

export const DESCRIPTION_MAX = 100;

const SEP = ' · ';
const ELLIPSIS = '…';
const PLAIN_DECIMAL = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

/** Decimal text → `$1,234.50`, worked on the text so no float is involved. Non-decimal text is printed as-is after `$`. */
export function formatMoney(value: string): string {
  const match = PLAIN_DECIMAL.exec(value);
  if (!match) return `$${value}`;
  const [, sign, whole, fraction = ''] = match;
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${grouped}.${fraction.padEnd(2, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

// Numeric parts only: month names come from MONTHS so ICU locale data (e.g. "Sept") can never leak in.
const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore',
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
});

function formatApprovedDate(at: Date | null): string {
  if (!at) return '—';
  const parts = Object.fromEntries(dateFormatter.formatToParts(at).map((p) => [p.type, p.value]));
  return `${Number(parts.day)} ${MONTHS[Number(parts.month) - 1]} ${parts.year}`;
}

function cut(text: string): string {
  return text.length > DESCRIPTION_MAX ? `${text.slice(0, DESCRIPTION_MAX - 1)}${ELLIPSIS}` : text;
}

function quotationLine(q: ApprovedQuotation): string {
  const kind = q.kind === 'ORIGINAL' ? 'Original' : 'Supplementary';
  return [
    q.ref,
    kind,
    `vendor cost ${formatMoney(q.subtotal)} + GST ${formatMoney(q.tax)} = ${formatMoney(q.total)}`,
    `approved ${formatApprovedDate(q.approvedAt)}`,
  ].join(SEP);
}

export function buildIntent(job: JobSnapshot, asset: MaximoAsset): WorkOrderIntent {
  const plate = job.plate?.trim() ?? '';
  if (!plate) throw new HeldError('PLATE_MISSING');
  if (job.approved.length === 0 || job.subtotal === null || job.total === null) {
    throw new HeldError('NO_APPROVED_QUOTATION');
  }

  const vendorName = job.vendorName ?? job.workshopName;
  const description = cut(['FleetOps ' + job.repairType.replaceAll('_', ' '), plate, vendorName].join(SEP));
  const longDescription = [
    `FleetOps workshop job ${job.workshopJobId}`,
    ...job.approved.map(quotationLine),
    `Approved total: vendor cost ${formatMoney(job.subtotal)}${SEP}with GST ${formatMoney(job.total)}`,
  ].join('\n');

  return {
    externalRefId: job.workshopJobId,
    siteid: asset.siteid,
    assetnum: asset.assetnum,
    plate,
    description,
    longDescription,
    worktype: job.repairType === 'SERVICING' ? 'PM' : 'CM',
    vendorCost: job.subtotal,
    total: job.total,
    agreement: asset.agreement,
    customer: asset.customer,
    mileageIn: job.mileageIn,
    vendorName,
  };
}
