// Approver context card (spec §16, plan Task 4.3): everything a CCE / manager
// needs to decide a vendor quote on one screen — vehicle, customer, vendor
// track record, the job's spend vs the manager threshold, CCR photos and the
// diff against the previous revision. Staff-only (markup + margin included).
//
// One read-pool round-trip: a single batch returning several result sets,
// every query bounded (by quotation id, or the vendor's 90-day window with the
// medians computed in SQL via PERCENTILE_CONT) — no N+1.
import { getReadPool, sql } from '@/lib/db';
import { diffRevisions, parseRevisionSnapshot, type RevisionDiff } from '@/lib/vendorPortal/revisionDiff';
import { approvalProcessFor, DEFAULT_MANAGER_THRESHOLD_SGD, type ApprovalProcessKey } from '@/lib/vendorPortal/routing';
import { buildStaffPricing, toStaffItemDto, toVendorTotals, type StaffPricingDto } from '@/lib/vendorPortal/staffDto';
import { round2 } from '@/lib/vendorPortal/totals';
import { photosOf } from './repository.detail';
import { intOrNull, iso, num, strOrNull, type Row } from './sqlRows';

export const STATS_WINDOW_DAYS = 90;

export interface VendorStats90d {
  quotes: number;
  /** approved / (approved + rejected), 0..1 (3 dp); null when nothing was decided. */
  approvalRate: number | null;
  medianHoursToSubmit: number | null;
  medianHoursToReadyReturn: number | null;
}

export interface ThresholdMeter {
  kind: 'ORIGINAL' | 'SUPPLEMENTARY';
  /** This vendor's other APPROVED quotes on the job. */
  approvedSubtotalOnJob: number;
  thisSubtotal: number;
  /** What routing compares: this subtotal (ORIGINAL) or approved + this (SUPPLEMENTARY). */
  basis: number;
  threshold: number;
  processKey: ApprovalProcessKey;
  approver: 'CCE' | 'Manager';
}

export interface ApproverContext {
  quotation: {
    id: number;
    ref: string;
    kind: 'ORIGINAL' | 'SUPPLEMENTARY';
    status: string;
    revision: number;
    submittedAt: string | null;
    pricing: StaffPricingDto;
  };
  vehicle: { plate: string | null; model: string | null };
  customerName: string | null;
  vendor: { id: string; name: string | null; stats90d: VendorStats90d } | null;
  threshold: ThresholdMeter;
  photos: string[];
  diff: (RevisionDiff & { fromRevision: number; toRevision: number }) | null;
  /** Vendor quote with at least one line still lacking a markup factor (false without pricing access). */
  markupNeedsAttention: boolean;
  /** Caller may see and set customer pricing; when false markup, customer prices and margin are null. */
  canSetMarkup: boolean;
}

/** Strip markup, customer prices and margin for callers without the pricing permission. */
export function withoutCustomerPricing(pricing: StaffPricingDto): StaffPricingDto {
  return {
    items: pricing.items.map((i) => ({ ...i, markupFactor: null, customerUnitPrice: null, customerTotal: null })),
    vendorTotals: pricing.vendorTotals,
    customerTotals: null,
    margin: null,
  };
}

// Result sets, in order: header, items, last two priced snapshots, other
// approved subtotal on the job, vendor counts, median hours to submit, median
// hours to ready-return. Variables come from the header row; every value is a
// parameter. Revisions whose snapshot carries lines: SUBMIT / AMEND /
// SUPPLEMENTARY (WITHDRAW / READY_RETURN snapshots hold notes only).
export const CONTEXT_SQL = `
  SET NOCOUNT ON;
  DECLARE @vendorId NVARCHAR(100), @jobId NVARCHAR(100);
  DECLARE @since DATETIME2 = DATEADD(DAY, -@days, GETDATE());
  SELECT @vendorId = q.vendor_id, @jobId = q.workshop_job_id FROM quotations q WHERE q.id = @id;

  SELECT q.id, q.quotation_ref, q.kind, q.status, q.revision, q.subtotal, q.tax_amount, q.total_amount,
         q.vendor_id, q.submitted_at,
         COALESCE(NULLIF(LTRIM(RTRIM(q.vehicle_regno)), ''), v.vehicle_number, dj.vehicle_number) AS vehicle_number,
         COALESCE(v.model, dj.vehicle_model) AS vehicle_model,
         COALESCE(NULLIF(LTRIM(RTRIM(q.customer_name)), ''), dj.company) AS customer_name,
         vd.name AS vendor_name, dj.workshop_scopes, dj.photo_urls
  FROM quotations q
  LEFT JOIN workshop_jobs wj ON wj.id = q.workshop_job_id
  LEFT JOIN vehicles v ON v.id = wj.vehicle_id
  LEFT JOIN fc_detailing_jobs dj ON dj.id = wj.job_id
  LEFT JOIN fc_vendors vd ON vd.id = q.vendor_id
  WHERE q.id = @id;

  SELECT id, item_type, description, quantity, unit_price, total_price,
         markup_factor, customer_unit_price, customer_total, sort_order
  FROM quotation_items
  WHERE quotation_id = @id
  ORDER BY sort_order ASC, id ASC;

  SELECT TOP 2 revision, snapshot_json
  FROM quotation_revisions
  WHERE quotation_id = @id AND action IN ('SUBMIT', 'AMEND', 'SUPPLEMENTARY')
  ORDER BY revision DESC, id DESC;

  SELECT ISNULL(SUM(o.subtotal), 0) AS approved_other
  FROM quotations o
  WHERE @jobId IS NOT NULL AND @vendorId IS NOT NULL
    AND o.workshop_job_id = @jobId AND o.vendor_id = @vendorId AND o.status = 'APPROVED' AND o.id <> @id;

  SELECT COUNT(*) AS quotes,
         ISNULL(SUM(CASE WHEN s.status = 'APPROVED' THEN 1 ELSE 0 END), 0) AS approved,
         ISNULL(SUM(CASE WHEN s.status = 'REJECTED' THEN 1 ELSE 0 END), 0) AS rejected
  FROM quotations s
  WHERE @vendorId IS NOT NULL AND s.vendor_id = @vendorId AND s.submitted_at >= @since;

  SELECT TOP 1 PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY t.hours) OVER () AS median_hours
  FROM (
    SELECT DATEDIFF(MINUTE, q.released_at, MIN(r.created_at)) / 60.0 AS hours
    FROM quotations q
    INNER JOIN quotation_revisions r ON r.quotation_id = q.id AND r.action = 'SUBMIT'
    WHERE @vendorId IS NOT NULL AND q.vendor_id = @vendorId AND q.released_at IS NOT NULL
    GROUP BY q.id, q.released_at
    HAVING MIN(r.created_at) >= @since AND MIN(r.created_at) >= q.released_at
  ) t;

  SELECT TOP 1 PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY t.hours) OVER () AS median_hours
  FROM (
    SELECT DATEDIFF(MINUTE, q.authorised_at, MIN(r.created_at)) / 60.0 AS hours
    FROM quotations q
    INNER JOIN quotation_revisions r ON r.quotation_id = q.id AND r.action = 'READY_RETURN'
    WHERE @vendorId IS NOT NULL AND q.vendor_id = @vendorId AND q.authorised_at IS NOT NULL
    GROUP BY q.id, q.authorised_at
    HAVING MIN(r.created_at) >= @since AND MIN(r.created_at) >= q.authorised_at
  ) t;
`;

const round1OrNull = (v: unknown): number | null => {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
};

const kindOf = (v: unknown): 'ORIGINAL' | 'SUPPLEMENTARY' =>
  String(v ?? '').toUpperCase() === 'SUPPLEMENTARY' ? 'SUPPLEMENTARY' : 'ORIGINAL';

export function statsOf(counts: Row | undefined, submit: Row | undefined, ready: Row | undefined): VendorStats90d {
  const approved = num(counts?.approved);
  const decided = approved + num(counts?.rejected);
  return {
    quotes: num(counts?.quotes),
    approvalRate: decided === 0 ? null : Math.round((approved / decided) * 1000) / 1000,
    medianHoursToSubmit: round1OrNull(submit?.median_hours),
    medianHoursToReadyReturn: round1OrNull(ready?.median_hours),
  };
}

export function thresholdMeter(
  kind: 'ORIGINAL' | 'SUPPLEMENTARY', thisSubtotal: number, approvedSubtotalOnJob: number,
  threshold = DEFAULT_MANAGER_THRESHOLD_SGD,
): ThresholdMeter {
  const processKey = approvalProcessFor({ subtotal: thisSubtotal, approvedSubtotalOnJob, kind, threshold });
  return {
    kind,
    approvedSubtotalOnJob: round2(approvedSubtotalOnJob),
    thisSubtotal: round2(thisSubtotal),
    basis: round2(kind === 'SUPPLEMENTARY' ? approvedSubtotalOnJob + thisSubtotal : thisSubtotal),
    threshold,
    processKey,
    approver: processKey === 'GB_QUOTA_MGR' ? 'Manager' : 'CCE',
  };
}

/** Latest two priced snapshots (newest first) → diff, or null for a first revision / unreadable data. */
export function latestDiff(snapshots: readonly Row[]): ApproverContext['diff'] {
  if (snapshots.length < 2) return null;
  const [latest, previous] = snapshots;
  const next = parseRevisionSnapshot(latest.snapshot_json);
  const prev = parseRevisionSnapshot(previous.snapshot_json);
  const toRevision = intOrNull(latest.revision);
  const fromRevision = intOrNull(previous.revision);
  if (!next || !prev || toRevision == null || fromRevision == null) return null;
  return { ...diffRevisions(prev, next), fromRevision, toRevision };
}

export function buildApproverContext(
  sets: readonly (readonly Row[])[],
  opts: { canSetMarkup: boolean } = { canSetMarkup: true },
): ApproverContext | null {
  const [header, items = [], snapshots = [], approvedOther = [], counts = [], submit = [], ready = []] = sets;
  const q = header?.[0];
  if (!q) return null;
  const kind = kindOf(q.kind);
  const vendorTotals = toVendorTotals(q);
  const vendorId = strOrNull(q.vendor_id);
  const fullPricing = buildStaffPricing(items.map(toStaffItemDto), vendorTotals);
  const pricing = opts.canSetMarkup ? fullPricing : withoutCustomerPricing(fullPricing);
  return {
    quotation: {
      id: num(q.id),
      ref: String(q.quotation_ref ?? ''),
      kind,
      status: String(q.status ?? '').toUpperCase(),
      revision: num(q.revision),
      submittedAt: iso(q.submitted_at),
      pricing,
    },
    vehicle: { plate: strOrNull(q.vehicle_number)?.trim() ?? null, model: strOrNull(q.vehicle_model)?.trim() ?? null },
    customerName: strOrNull(q.customer_name)?.trim() ?? null,
    vendor: vendorId
      ? { id: vendorId, name: strOrNull(q.vendor_name), stats90d: statsOf(counts[0], submit[0], ready[0]) }
      : null,
    threshold: thresholdMeter(kind, vendorTotals.subtotal, num(approvedOther[0]?.approved_other)),
    photos: photosOf(q),
    diff: latestDiff(snapshots),
    markupNeedsAttention: opts.canSetMarkup && vendorId != null && fullPricing.items.some((i) => i.markupFactor == null),
    canSetMarkup: opts.canSetMarkup,
  };
}

export async function getApproverContext(
  quotationId: number,
  opts: { canSetMarkup: boolean },
): Promise<ApproverContext | null> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('id', sql.Int, quotationId)
    .input('days', sql.Int, STATS_WINDOW_DAYS)
    .query(CONTEXT_SQL);
  const sets = (result.recordsets as unknown as Row[][] | undefined) ?? [];
  return buildApproverContext(sets, opts);
}
