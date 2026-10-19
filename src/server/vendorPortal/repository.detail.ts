// Vendor-scoped job detail + live timeline (spec §9, §16). The job row is read
// with `wj.vendor_id = @vendorId`; every follow-up query re-applies the vendor
// filter on its own (defence in depth — never rely on the first query alone).
import { getReadPool, sql } from '@/lib/db';
import { toVendorQuotationDto, type VendorQuotationDto } from '@/lib/vendorPortal/dto';
import { parsePhotoUrls } from '@/server/detailingPhotos';
import { isSafePhotoUrl } from '@/server/vehicleHistory/util';
import {
  isReturnVehicleScope,
  normalizeWorkshopScopes,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { redactContactInfo, redactNullable } from '@/lib/vendorPortal/redact';
import { iso, strOrNull } from './repository.jobs';

export type VendorTimelineKind =
  | 'RELEASED'
  | 'SUBMITTED'
  | 'AMENDED'
  | 'WITHDRAWN'
  | 'APPROVED'
  | 'REJECTED'
  | 'AUTHORISED'
  | 'READY_RETURN'
  | 'SUPPLEMENTARY';

export interface VendorTimelineEntry {
  at: string;
  kind: VendorTimelineKind;
  actor: string | null;
  note: string | null;
  revision: number | null;
}

export interface VendorJobDetail {
  workshopJobId: string;
  vehicleNumber: string;
  vehicleModel: string | null;
  jobRef: string | null;
  jobStatus: string;
  ccrScope: string | null;
  ccrRemarks: string | null;
  photoUrls: string[];
  quotations: VendorQuotationDto[];
  approvedSubtotal: number;
  timeline: VendorTimelineEntry[];
}

type Row = Record<string, unknown>;

/** Tie-break for equal timestamps (the projector stamps APPROVED and
 *  AUTHORISED in the same transaction). */
const KIND_ORDER: readonly VendorTimelineKind[] = [
  'RELEASED', 'SUBMITTED', 'AMENDED', 'WITHDRAWN', 'REJECTED', 'APPROVED', 'AUTHORISED', 'SUPPLEMENTARY', 'READY_RETURN',
];

const REVISION_KIND: Readonly<Record<string, VendorTimelineKind>> = {
  SUBMIT: 'SUBMITTED',
  AMEND: 'AMENDED',
  WITHDRAW: 'WITHDRAWN',
  READY_RETURN: 'READY_RETURN',
  SUPPLEMENTARY: 'SUPPLEMENTARY',
};
const WORKFLOW_KIND: Readonly<Record<string, VendorTimelineKind>> = {
  APPROVE: 'APPROVED',
  REJECT: 'REJECTED',
};

/** Staff identities reach the vendor as a display name only — never an email. */
const safeActor = (v: unknown): string | null => {
  const s = strOrNull(v);
  return s && !s.includes('@') ? s.trim() : null;
};
const safeNote = redactNullable;

const JOB_SQL = `
  SELECT wj.id, wj.status AS job_status, wj.completed_at,
         COALESCE(v.vehicle_number, dj.vehicle_number) AS vehicle_number, v.model AS vehicle_model,
         rt.job_ref, dj.job_scope, dj.remarks, dj.workshop_scopes, dj.photo_urls
  FROM workshop_jobs wj
  LEFT JOIN vehicles v ON v.id = wj.vehicle_id
  LEFT JOIN fc_detailing_jobs dj ON dj.id = wj.job_id
  OUTER APPLY (
    SELECT TOP 1 t.job_ref FROM fc_runner_tokens t
    WHERE t.job_id = wj.job_id AND t.job_ref IS NOT NULL
    ORDER BY t.created_at DESC
  ) rt
  WHERE wj.id = @jobId AND wj.vendor_id = @vendorId
`;

const QUOTATIONS_SQL = `
  SELECT q.id, q.quotation_ref, q.kind, q.status, q.revision, q.subtotal, q.tax_amount,
         q.total_amount, q.rejection_reason, q.submitted_at, q.authorised_at,
         q.estimated_ready_at, q.released_at
  FROM quotations q
  INNER JOIN workshop_jobs wj ON wj.id = q.workshop_job_id
  WHERE q.workshop_job_id = @jobId AND q.vendor_id = @vendorId AND wj.vendor_id = @vendorId
  ORDER BY q.id ASC
`;

const ITEMS_SQL = `
  SELECT qi.quotation_id, qi.item_type, qi.description, qi.quantity,
         qi.unit_price, qi.total_price, qi.sort_order
  FROM quotation_items qi
  INNER JOIN quotations q ON q.id = qi.quotation_id
  WHERE q.workshop_job_id = @jobId AND q.vendor_id = @vendorId
  ORDER BY qi.sort_order ASC, qi.id ASC
`;

// Only this vendor's own users' actions: a quote re-pointed to a new vendor
// never shows the previous vendor's history.
const REVISIONS_SQL = `
  SELECT r.quotation_id, r.revision, r.action, r.created_at, vu.display_name
  FROM quotation_revisions r
  INNER JOIN quotations q ON q.id = r.quotation_id
  INNER JOIN fc_vendor_users vu ON vu.id = r.vendor_user_id AND vu.vendor_id = @vendorId
  WHERE q.workshop_job_id = @jobId AND q.vendor_id = @vendorId
`;

// Only the decision per instance: its REJECT, or the APPROVE that completed it
// (the instance is 'approved' and this is its last APPROVE) — intermediate
// approval steps are collapsed. START/CANCEL/ESCALATE/REASSIGN/DELEGATE are
// internal. Staff actor is users.full_name only — the email is never selected.
const WORKFLOW_SQL = `
  SELECT a.action, a.comment, a.created_at, u.full_name AS actor_name
  FROM fc_workflow_actions a
  INNER JOIN fc_workflow_instances i ON i.id = a.instance_id
  INNER JOIN quotations q
    ON i.object_type = 'QUOTATION' AND i.object_id = CAST(q.id AS NVARCHAR(100))
  LEFT JOIN users u ON u.id = a.actor_user_id
  WHERE q.workshop_job_id = @jobId AND q.vendor_id = @vendorId
    AND (
      a.action = 'REJECT'
      OR (a.action = 'APPROVE' AND i.status = 'approved' AND a.id = (
        SELECT MAX(f.id) FROM fc_workflow_actions f WHERE f.instance_id = i.id AND f.action = 'APPROVE'
      ))
    )
`;

/** The CCR's scope for the workshop: the visit pairs' scopes (minus the
 *  collect-back leg), else the job's own scope text. */
function ccrScopeOf(row: Row): string | null {
  const scopes = normalizeWorkshopScopes(row.workshop_scopes as string | null)
    .filter((p) => !isReturnVehicleScope(p.scope))
    .map((p) => (p.scope ?? '').trim())
    .filter(Boolean);
  const unique = [...new Set(scopes)];
  return unique.length > 0 ? redactContactInfo(unique.join('\n')) : redactNullable(row.job_scope);
}

/** Read-only CCR photos: our upload paths only (`isSafePhotoUrl`), and no
 *  PDFs — the attachment list also carries customer voucher PDFs. */
function photosOf(row: Row): string[] {
  const pairs = normalizeWorkshopScopes(row.workshop_scopes as string | null);
  const all = [...parsePhotoUrls(row.photo_urls), ...pairs.flatMap((p) => p.photos ?? [])];
  return [...new Set(all.filter((u) => isSafePhotoUrl(u) && !/\.pdf$/i.test(u)))];
}

export function buildTimeline(args: {
  quotations: Row[];
  revisions: Row[];
  workflow: Row[];
  jobCompletedAt: unknown;
}): VendorTimelineEntry[] {
  const out: VendorTimelineEntry[] = [];
  const push = (at: unknown, e: Omit<VendorTimelineEntry, 'at'>) => {
    const when = iso(at);
    if (when) out.push({ at: when, ...e });
  };
  for (const q of args.quotations) {
    push(q.released_at, { kind: 'RELEASED', actor: null, note: null, revision: null });
    push(q.authorised_at, { kind: 'AUTHORISED', actor: null, note: null, revision: null });
  }
  for (const r of args.revisions) {
    const kind = REVISION_KIND[String(r.action)];
    if (!kind) continue;
    const rev = Number(r.revision);
    push(r.created_at, {
      kind, actor: safeActor(r.display_name), note: null, revision: Number.isFinite(rev) ? rev : null,
    });
  }
  for (const a of args.workflow) {
    const kind = WORKFLOW_KIND[String(a.action)];
    if (!kind) continue;
    push(a.created_at, {
      kind, actor: safeActor(a.actor_name), note: kind === 'REJECTED' ? safeNote(a.comment) : null, revision: null,
    });
  }
  if (!out.some((e) => e.kind === 'READY_RETURN')) {
    push(args.jobCompletedAt, { kind: 'READY_RETURN', actor: null, note: null, revision: null });
  }
  return out.sort((x, y) => x.at.localeCompare(y.at) || KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind));
}

export async function getVendorJob(vendorId: string, workshopJobId: string): Promise<VendorJobDetail | null> {
  const pool = await getReadPool();
  const scoped = () =>
    pool
      .request()
      .input('vendorId', sql.NVarChar(100), vendorId)
      .input('jobId', sql.NVarChar(100), workshopJobId);

  const job = ((await scoped().query(JOB_SQL)).recordset as Row[] | undefined)?.[0];
  if (!job) return null;

  const [quotes, items, revisions, workflow] = await Promise.all([
    scoped().query(QUOTATIONS_SQL),
    scoped().query(ITEMS_SQL),
    scoped().query(REVISIONS_SQL),
    scoped().query(WORKFLOW_SQL),
  ]);
  const quoteRows = (quotes.recordset as Row[]) ?? [];
  const itemsByQuote = new Map<number, Row[]>();
  for (const it of (items.recordset as Row[]) ?? []) {
    const k = Number(it.quotation_id);
    itemsByQuote.set(k, [...(itemsByQuote.get(k) ?? []), it]);
  }
  const quotations = quoteRows.map((q) => toVendorQuotationDto(q, itemsByQuote.get(Number(q.id)) ?? []));
  const approvedSubtotal =
    Math.round(
      quotations.filter((q) => q.status === 'APPROVED').reduce((s, q) => s + q.subtotal, 0) * 100,
    ) / 100;

  return {
    workshopJobId: String(job.id),
    vehicleNumber: String(job.vehicle_number ?? ''),
    vehicleModel: strOrNull(job.vehicle_model),
    jobRef: strOrNull(job.job_ref),
    jobStatus: String(job.job_status ?? ''),
    ccrScope: ccrScopeOf(job),
    ccrRemarks: redactNullable(job.remarks),
    photoUrls: photosOf(job),
    quotations,
    approvedSubtotal,
    timeline: buildTimeline({
      quotations: quoteRows,
      revisions: (revisions.recordset as Row[]) ?? [],
      workflow: (workflow.recordset as Row[]) ?? [],
      jobCompletedAt: job.completed_at,
    }),
  };
}
