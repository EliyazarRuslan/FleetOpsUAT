/** A completed job's charges → the Maximo invoice request (pure).
 *
 *  One invoice per job. Every charge line goes under the job's one fee type —
 *  Transfer, Disposal or Chauffeur — as its own line; a Discount is a negative
 *  line. A cancelled job is billed as a single cancellation line. Anything that
 *  stops the invoice is returned as a blocker with a plain message. */
import {
  cancellationCents, CHARGE_TYPE_LABEL, formatSgd, lineCents,
  type CancellationPercent, type ChargeLine, type ChargeType,
} from '@/lib/limousineCharges';
import type { ServiceType } from '@/lib/limousineTrip';
import {
  MX_COST_CENTRE, MX_CUSTOMER_RE, MX_FEE_TYPE, MX_HEADER_DESCRIPTION_MAX, MX_LINE_DESCRIPTION_MAX, MX_MAX_LINES, MX_REF_RE,
  type InvoiceJobKind, type MxFeeType, type MxInvoiceLine, type MxInvoiceRequest,
} from './types';

export interface InvoiceJobFacts {
  kind: InvoiceJobKind;
  jobCode: string | null;
  /** Limousine jobs only. */
  serviceType: ServiceType | null;
  /** YYYY-MM-DD — pickup (Limousine) or job date (Chauffeur). */
  jobDate: string;
  completed: boolean;
  /** The Maximo customer number saved on the job's account. */
  mxCustomer: string | null;
  /** null = not cancelled; else the % of the charges still billed. */
  cancellation: CancellationPercent | null;
  lines: readonly ChargeLine[];
}

export type DraftBlockerCode =
  | 'NOT_COMPLETED' | 'NO_JOB_CODE' | 'NO_SERVICE_TYPE' | 'NO_MX_CUSTOMER'
  | 'NO_CHARGES' | 'BAD_AMOUNT' | 'TOO_MANY_LINES' | 'CANCELLED_NO_CHARGE' | 'TOTAL_NOT_POSITIVE';

export interface DraftBlocker { code: DraftBlockerCode; message: string }

export interface InvoiceDraft {
  /** null while anything blocks the invoice. */
  request: MxInvoiceRequest | null;
  feeType: MxFeeType | null;
  costCentre: string;
  /** Pre-GST total in cents. */
  totalCents: number;
  /** The lines as they would be sent (also shown while blocked). */
  lines: MxInvoiceLine[];
  blockers: DraftBlocker[];
}

const SERVICE_LABEL: Record<InvoiceJobKind, string> = { LIMOUSINE: 'LIMOUSINE', CHAUFFEUR: 'CHAUFFEUR' };

function feeTypeOf(facts: InvoiceJobFacts): MxFeeType | null {
  if (facts.kind === 'CHAUFFEUR') return MX_FEE_TYPE.CHAUFFEUR;
  if (facts.serviceType === 'TRANSFER') return MX_FEE_TYPE.TRANSFER;
  if (facts.serviceType === 'DISPOSAL') return MX_FEE_TYPE.DISPOSAL;
  return null;
}

/** "2026-12-12" → "12/12/2026" */
function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : isoDate;
}

/** One line of text: line breaks become "; ". */
const oneLine = (text: string): string => text.split(/\r?\n/).map((part) => part.trim()).filter(Boolean).join('; ');

function lineDescription(line: ChargeLine): string {
  const text = oneLine(line.description);
  const label = CHARGE_TYPE_LABEL[line.chargeType as ChargeType] ?? 'Charge';
  const full = line.chargeType === 'OTHER' && text ? text : text ? `${label} - ${text}` : label;
  return full.slice(0, MX_LINE_DESCRIPTION_MAX);
}

function headerDescription(facts: InvoiceJobFacts, ref: string): string {
  const what = facts.cancellation === null ? 'CHARGES' : 'CANCELLATION CHARGES';
  return `BEING ${what} FOR ${SERVICE_LABEL[facts.kind]} SERVICE - JOB ${ref} ON ${formatDate(facts.jobDate)}`.slice(0, MX_HEADER_DESCRIPTION_MAX);
}

const toAmount = (cents: number): number => cents / 100;

/** The charge lines as Maximo lines (zero lines dropped); null when an amount is not valid. */
function chargeLines(facts: InvoiceJobFacts, feeType: MxFeeType): { lines: MxInvoiceLine[]; totalCents: number } | null {
  const priced = facts.lines.map((line) => ({ line, cents: lineCents(line) }));
  if (priced.some((p) => p.cents === null)) return null;
  const totalCents = priced.reduce((sum, p) => sum + (p.cents ?? 0), 0);
  if (facts.cancellation !== null) {
    const billed = cancellationCents(totalCents, facts.cancellation);
    const description = `Cancellation charge - ${facts.cancellation}% of ${formatSgd(totalCents)}`;
    return { totalCents: billed, lines: billed === 0 ? [] : [{ type: feeType, description, amount: toAmount(billed) }] };
  }
  const lines = priced
    .filter((p) => p.cents !== 0)
    .map((p) => ({ type: feeType, description: lineDescription(p.line), amount: toAmount(p.cents ?? 0) }));
  return { totalCents, lines };
}

function amountBlockers(facts: InvoiceJobFacts, priced: { lines: MxInvoiceLine[]; totalCents: number } | null): DraftBlocker[] {
  if (facts.lines.length === 0) return [{ code: 'NO_CHARGES', message: 'The job has no saved charges — add them in Edit Charges first.' }];
  if (priced === null) return [{ code: 'BAD_AMOUNT', message: 'A charge line has an amount that is not valid — correct it in Edit Charges.' }];
  if (facts.cancellation === 0) return [{ code: 'CANCELLED_NO_CHARGE', message: 'The job was cancelled with 0% charged — there is nothing to invoice.' }];
  if (priced.totalCents <= 0) return [{ code: 'TOTAL_NOT_POSITIVE', message: 'The charges total is not above zero — there is nothing to invoice.' }];
  if (priced.lines.length > MX_MAX_LINES) return [{ code: 'TOO_MANY_LINES', message: `Maximo takes at most ${MX_MAX_LINES} lines per invoice.` }];
  return [];
}

export function buildInvoiceDraft(facts: InvoiceJobFacts): InvoiceDraft {
  const feeType = feeTypeOf(facts);
  const ref = facts.jobCode && MX_REF_RE.test(facts.jobCode) ? facts.jobCode : null;
  const customer = (facts.mxCustomer ?? '').trim().toUpperCase();
  const priced = feeType ? chargeLines(facts, feeType) : null;

  const blockers: DraftBlocker[] = [
    ...(facts.completed ? [] : [{ code: 'NOT_COMPLETED' as const, message: 'Only a Completed job can be invoiced.' }]),
    ...(ref ? [] : [{ code: 'NO_JOB_CODE' as const, message: 'The job has no usable Job ID (letters and digits, at most 10) to use as the Maximo reference.' }]),
    ...(feeType ? [] : [{ code: 'NO_SERVICE_TYPE' as const, message: 'The job has no service type (Transfer or Disposal) — set it in Edit Details.' }]),
    ...(MX_CUSTOMER_RE.test(customer) ? [] : [{ code: 'NO_MX_CUSTOMER' as const, message: 'The account has no Maximo customer number — add it under Accounts.' }]),
    ...(feeType ? amountBlockers(facts, priced) : []),
  ];

  const lines = priced?.lines ?? [];
  const request: MxInvoiceRequest | null = blockers.length === 0 && ref && feeType
    ? { externalRef: ref, customer, costCentre: MX_COST_CENTRE[facts.kind], description: headerDescription(facts, ref), lines }
    : null;
  return { request, feeType, costCentre: MX_COST_CENTRE[facts.kind], totalCents: priced?.totalCents ?? 0, lines, blockers };
}
