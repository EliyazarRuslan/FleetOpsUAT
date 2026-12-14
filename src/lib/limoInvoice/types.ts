/** Limousine / Chauffeur job → Maximo invoice: the shared vocabulary.
 *  FleetOps sends one request per job to the Maximo script GB_FLEETOPS_LIMOBILL,
 *  which creates the Miscellaneous Billing sales order and the bill batch
 *  (invoice CXI…, left at REVIEWED). GBCR only. */

export const INVOICE_JOB_KINDS = ['LIMOUSINE', 'CHAUFFEUR'] as const;
export type InvoiceJobKind = (typeof INVOICE_JOB_KINDS)[number];

/** QUEUED: waiting for the sender. SENT: Maximo returned an invoice number.
 *  FAILED: Maximo refused it (or retries ran out) — fix the cause, then retry. */
export const INVOICE_STATUSES = ['QUEUED', 'SENT', 'FAILED'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** The three fee types the Maximo script accepts. */
export const MX_FEE_TYPE = {
  TRANSFER: 'MISC - TRANSFER SERVICE',
  DISPOSAL: 'MISC - DISPOSAL SERVICE',
  CHAUFFEUR: 'MISC - CHAUFFEUR CHARGES',
} as const;
export type MxFeeType = (typeof MX_FEE_TYPE)[keyof typeof MX_FEE_TYPE];

/** Maximo cost centre per job kind. */
export const MX_COST_CENTRE: Record<InvoiceJobKind, string> = { LIMOUSINE: '015', CHAUFFEUR: '012' };

/** Limits the Maximo script enforces (kept in step with GB_FLEETOPS_LIMOBILL). */
export const MX_REF_RE = /^[A-Za-z0-9_-]{1,10}$/;
export const MX_CUSTOMER_RE = /^[A-Z0-9_~-]{3,30}$/;
export const MX_INVOICE_NO_RE = /^CXI\d{8}$/;
export const MX_MAX_LINES = 50;
export const MX_HEADER_DESCRIPTION_MAX = 100;
export const MX_LINE_DESCRIPTION_MAX = 500;

/** After a try that may have left Maximo still working on the call (a timeout,
 *  a lost connection), no repeat goes out sooner than this: the script answers
 *  a repeat with the same invoice only once the first run has finished. */
export const MX_SETTLE_SECONDS = 300;

export interface MxInvoiceLine {
  type: MxFeeType;
  description: string;
  /** SGD, 2 decimals; a discount is negative. */
  amount: number;
}

/** The request body the Maximo script reads. */
export interface MxInvoiceRequest {
  externalRef: string;
  customer: string;
  costCentre: string;
  description: string;
  lines: MxInvoiceLine[];
}

/** What Maximo returned for a created (or already existing) invoice. */
export interface MxInvoiceResult {
  created: boolean;
  salesOrder: string;
  agreement: string | null;
  invoice: string;
  invoiceStatus: string;
  preTax: number;
  gstPercent: number | null;
  gst: number;
  total: number;
  amountMatches: boolean;
}

/** An invoice as the screens read it. Amounts are "123.45" strings. */
export interface InvoiceSummary {
  kind: InvoiceJobKind;
  jobId: string;
  jobCode: string;
  status: InvoiceStatus;
  mxCustomer: string;
  expectedPreTax: string;
  invoiceNo: string | null;
  salesOrder: string | null;
  invoiceStatus: string | null;
  preTax: string | null;
  gst: string | null;
  total: string | null;
  amountMatches: boolean | null;
  attempts: number;
  lastError: string | null;
  requestedAt: string;
  sentAt: string | null;
  /** Made in mock mode: a test row, nothing was sent to Maximo. */
  test: boolean;
  /** Seconds until the next automatic try, for an invoice waiting after a failed one; else null. */
  retryInSeconds: number | null;
  /** For an invoice waiting on a retry: seconds until "Send now" is allowed (0 = now); else null. */
  sendNowInSeconds: number | null;
}
