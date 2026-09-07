/**
 * Data access for customer claims (Module F — Claims / Billing / Incentives).
 *
 * A claim is a request for reimbursement / charge-back raised by a mobile
 * runner (or the web) for ERP, parking, petrol or damages. Claims start
 * SUBMITTED, are reviewed (APPROVED / REJECTED), and an approved claim can be
 * promoted into a billable `fc_customer_charges` row (BILLED).
 *
 * Tables (see scripts/migrate-customer-claims.ts):
 *   - fc_customer_claims        one row per claim
 *   - fc_customer_claim_photos  attachments (may arrive before the claim id
 *                               exists, linked via client_claim_id)
 *
 * MONEY CONVENTION: DECIMAL(12,2) SGD numbers (e.g. 12.34 = S$12.34), never
 * integer cents.
 *
 * All SQL is parameterized; updates are guarded by status so transitions are
 * one-way. `promoteClaimToCharge` runs charge-insert + claim-update atomically
 * in a transaction.
 */
import { randomBytes } from 'crypto';
import { getPool, getReadPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import { insertCharge } from '@/server/customerCharges';

/** Standard envelope for callers that want a typed result wrapper. */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export type ClaimCategory = 'ERP' | 'PARKING' | 'PETROL' | 'DAMAGES';
export type ClaimStatus = 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'BILLED';
export type ClaimSource = 'MOBILE' | 'WEB';

export interface ClaimPhotoDto {
  id: number;
  url: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
}

export interface CustomerClaimDto {
  id: string;
  claimRef: string;
  category: ClaimCategory;
  amount: number;
  description: string | null;
  status: ClaimStatus;
  mobileUserId: string | null;
  claimantName: string | null;
  claimantEmail: string | null;
  vehicleId: string | null;
  jobId: string | null;
  breakdownId: string | null;
  recoveryId: number | null;
  customerCode: string | null;
  customerName: string | null;
  clientClaimId: string | null;
  source: ClaimSource;
  reviewedByUserId: number | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  chargeId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  photos: ClaimPhotoDto[];
}

export interface ListClaimsFilters {
  status?: ClaimStatus;
  category?: ClaimCategory;
  customerCode?: string;
  mobileUserId?: string;
  from?: string;
  to?: string;
}

export interface CreateClaimInput {
  category: ClaimCategory;
  amount: number;
  description?: string | null;
  mobileUserId?: string | null;
  claimantName?: string | null;
  claimantEmail?: string | null;
  vehicleId?: string | null;
  jobId?: string | null;
  breakdownId?: string | null;
  recoveryId?: number | null;
  customerCode?: string | null;
  customerName?: string | null;
  clientClaimId?: string | null;
  source: ClaimSource;
}

export interface ApproveClaimPatch {
  customerCode: string;
  customerName: string;
  amount?: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */

const CLAIM_COLUMNS = `
  id, claim_ref, category, amount, description, status,
  mobile_user_id, claimant_name, claimant_email, vehicle_id, job_id,
  breakdown_id, recovery_id, customer_code, customer_name, client_claim_id,
  source, reviewed_by_user_id, reviewed_at, rejection_reason, charge_id,
  created_at, updated_at
`;

function isoOrNull(value: any): string | null {
  return value instanceof Date ? value.toISOString() : null;
}

function mapPhoto(row: any): ClaimPhotoDto {
  return {
    id: Number(row.id),
    url: row.url,
    mimeType: row.mime_type ?? null,
    sizeBytes: row.size_bytes == null ? null : Number(row.size_bytes),
  };
}

function mapClaim(row: any, photos: ClaimPhotoDto[]): CustomerClaimDto {
  return {
    id: row.id,
    claimRef: row.claim_ref,
    category: row.category as ClaimCategory,
    amount: Number(row.amount),
    description: row.description ?? null,
    status: row.status as ClaimStatus,
    mobileUserId: row.mobile_user_id ?? null,
    claimantName: row.claimant_name ?? null,
    claimantEmail: row.claimant_email ?? null,
    vehicleId: row.vehicle_id ?? null,
    jobId: row.job_id ?? null,
    breakdownId: row.breakdown_id ?? null,
    recoveryId: row.recovery_id == null ? null : Number(row.recovery_id),
    customerCode: row.customer_code ?? null,
    customerName: row.customer_name ?? null,
    clientClaimId: row.client_claim_id ?? null,
    source: row.source as ClaimSource,
    reviewedByUserId: row.reviewed_by_user_id == null ? null : Number(row.reviewed_by_user_id),
    reviewedAt: isoOrNull(row.reviewed_at),
    rejectionReason: row.rejection_reason ?? null,
    chargeId: row.charge_id ?? null,
    createdAt: isoOrNull(row.created_at),
    updatedAt: isoOrNull(row.updated_at),
    photos,
  };
}

/* eslint-enable @typescript-eslint/no-explicit-any */

/** Mint a new claim id: `cl` + base36 epoch ms + 16 hex chars of randomness. */
function newClaimId(): string {
  return `cl${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
}

/** `YYYYMMDD` stamp for the current Singapore day. */
function todayStamp(): string {
  return todaySg().replace(/-/g, '');
}

/** Detect a SQL Server unique-constraint violation (2627 / 2601). */
function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { number?: number; code?: string; message?: string };
  if (e.number === 2627 || e.number === 2601) return true;
  if (
    e.code === 'EREQUEST' &&
    typeof e.message === 'string' &&
    (e.message.includes('UNIQUE') || e.message.includes('duplicate key'))
  ) {
    return true;
  }
  return false;
}

const UPLOAD_PATH_RE = /^\/(api\/)?uploads\//;

/**
 * List claims (with photos) matching the given filters, newest first.
 * Photos are fetched in one batched query and attached in memory.
 */
export async function listClaims(filters: ListClaimsFilters): Promise<CustomerClaimDto[]> {
  const pool = await getReadPool();
  const req = pool.request();
  const conditions: string[] = ['1=1'];

  if (filters.status) {
    conditions.push('status = @status');
    req.input('status', sql.VarChar(20), filters.status);
  }
  if (filters.category) {
    conditions.push('category = @category');
    req.input('category', sql.VarChar(20), filters.category);
  }
  if (filters.customerCode) {
    conditions.push('customer_code = @customerCode');
    req.input('customerCode', sql.NVarChar(50), filters.customerCode);
  }
  if (filters.mobileUserId) {
    conditions.push('mobile_user_id = @mobileUserId');
    req.input('mobileUserId', sql.NVarChar(100), filters.mobileUserId);
  }
  if (filters.from) {
    conditions.push('created_at >= @from');
    req.input('from', sql.DateTime2, new Date(filters.from));
  }
  if (filters.to) {
    conditions.push('created_at <= @to');
    req.input('to', sql.DateTime2, new Date(filters.to));
  }

  const where = conditions.join(' AND ');
  const claimsResult = await req.query(`
    SELECT ${CLAIM_COLUMNS}
    FROM fc_customer_claims
    WHERE ${where}
    ORDER BY created_at DESC, id DESC
  `);
  if (claimsResult.recordset.length === 0) return [];

  const claimIds: string[] = claimsResult.recordset.map((r) => r.id);
  const photosByClaim = await loadPhotosForClaims(pool, claimIds);

  return claimsResult.recordset.map((row) => mapClaim(row, photosByClaim.get(row.id) ?? []));
}

/** Batched photo lookup for a set of claim ids → map keyed by claim id. */
async function loadPhotosForClaims(
  pool: sql.ConnectionPool,
  claimIds: string[],
): Promise<Map<string, ClaimPhotoDto[]>> {
  const byClaim = new Map<string, ClaimPhotoDto[]>();
  if (claimIds.length === 0) return byClaim;

  const req = pool.request();
  const params = claimIds.map((id, i) => {
    const name = `c${i}`;
    req.input(name, sql.NVarChar(100), id);
    return `@${name}`;
  });

  const result = await req.query(`
    SELECT id, claim_id, url, mime_type, size_bytes
    FROM fc_customer_claim_photos
    WHERE claim_id IN (${params.join(', ')})
    ORDER BY id ASC
  `);

  for (const row of result.recordset) {
    const list = byClaim.get(row.claim_id) ?? [];
    byClaim.set(row.claim_id, [...list, mapPhoto(row)]);
  }
  return byClaim;
}

/** Single claim (with photos) by id, or null. */
export async function getClaimById(id: string): Promise<CustomerClaimDto | null> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), id)
    .query(`SELECT ${CLAIM_COLUMNS} FROM fc_customer_claims WHERE id = @id`);
  if (result.recordset.length === 0) return null;

  const photos = await pool
    .request()
    .input('id', sql.NVarChar(100), id)
    .query(`
      SELECT id, claim_id, url, mime_type, size_bytes
      FROM fc_customer_claim_photos
      WHERE claim_id = @id
      ORDER BY id ASC
    `);

  return mapClaim(result.recordset[0], photos.recordset.map(mapPhoto));
}

/**
 * Find an existing claim by its idempotency key (mobile_user_id +
 * client_claim_id). Returns id/claimRef or null. Used to make `createClaim`
 * idempotent against the `UX_fc_claims_client` unique index.
 */
async function findClaimByClientKey(
  exec: { request(): sql.Request },
  mobileUserId: string,
  clientClaimId: string,
): Promise<{ id: string; claimRef: string } | null> {
  const result = await exec
    .request()
    .input('mobileUserId', sql.NVarChar(100), mobileUserId)
    .input('clientClaimId', sql.NVarChar(100), clientClaimId)
    .query(`
      SELECT TOP 1 id, claim_ref
      FROM fc_customer_claims
      WHERE mobile_user_id = @mobileUserId AND client_claim_id = @clientClaimId
    `);
  const row = result.recordset[0];
  return row ? { id: row.id, claimRef: row.claim_ref } : null;
}

/**
 * Insert a SUBMITTED claim, minting `id` and `claim_ref` (`CLM-YYYYMMDD-NNNN`).
 *
 * IDEMPOTENT: when `mobileUserId` + `clientClaimId` are supplied, a pre-check
 * returns any existing row; if a concurrent insert wins the race, the unique
 * violation on `UX_fc_claims_client` is caught and the row is re-read.
 */
export async function createClaim(
  input: CreateClaimInput,
): Promise<{ id: string; claimRef: string }> {
  const pool = await getPool();
  const hasClientKey = !!input.mobileUserId && !!input.clientClaimId;

  if (hasClientKey) {
    const existing = await findClaimByClientKey(
      pool,
      input.mobileUserId as string,
      input.clientClaimId as string,
    );
    if (existing) return existing;
  }

  async function tryInsert(): Promise<{ id: string; claimRef: string }> {
    const stamp = todayStamp();
    const seqResult = await pool
      .request()
      .input('stamp', sql.NVarChar(20), stamp)
      .query(`
        SELECT COUNT(*) AS cnt FROM fc_customer_claims
        WHERE CONVERT(varchar(8), created_at, 112) = @stamp
      `);
    const seq = Number(seqResult.recordset[0]?.cnt ?? 0) + 1;
    const claimRef = `CLM-${stamp}-${String(seq).padStart(4, '0')}`;
    const id = newClaimId();

    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('claim_ref', sql.NVarChar(50), claimRef)
      .input('category', sql.VarChar(20), input.category)
      .input('amount', sql.Decimal(12, 2), input.amount)
      .input('description', sql.NVarChar(1000), input.description ?? null)
      .input('mobile_user_id', sql.NVarChar(100), input.mobileUserId ?? null)
      .input('claimant_name', sql.NVarChar(255), input.claimantName ?? null)
      .input('claimant_email', sql.VarChar(255), input.claimantEmail ?? null)
      .input('vehicle_id', sql.NVarChar(100), input.vehicleId ?? null)
      .input('job_id', sql.NVarChar(100), input.jobId ?? null)
      .input('breakdown_id', sql.NVarChar(100), input.breakdownId ?? null)
      .input('recovery_id', sql.Int, input.recoveryId ?? null)
      .input('customer_code', sql.NVarChar(50), input.customerCode ?? null)
      .input('customer_name', sql.NVarChar(255), input.customerName ?? null)
      .input('client_claim_id', sql.NVarChar(100), input.clientClaimId ?? null)
      .input('source', sql.VarChar(20), input.source)
      .query(`
        INSERT INTO fc_customer_claims
          (id, claim_ref, category, amount, description, status,
           mobile_user_id, claimant_name, claimant_email, vehicle_id, job_id,
           breakdown_id, recovery_id, customer_code, customer_name, client_claim_id,
           source, created_at, updated_at)
        VALUES
          (@id, @claim_ref, @category, @amount, @description, 'SUBMITTED',
           @mobile_user_id, @claimant_name, @claimant_email, @vehicle_id, @job_id,
           @breakdown_id, @recovery_id, @customer_code, @customer_name, @client_claim_id,
           @source, SYSDATETIME(), SYSDATETIME())
      `);

    return { id, claimRef };
  }

  try {
    return await tryInsert();
  } catch (err) {
    if (isUniqueViolation(err)) {
      // Either the per-day claim_ref collided (retry) or a concurrent insert
      // won the idempotency race (re-read by client key).
      if (hasClientKey) {
        const existing = await findClaimByClientKey(
          pool,
          input.mobileUserId as string,
          input.clientClaimId as string,
        );
        if (existing) return existing;
      }
      return await tryInsert();
    }
    throw err;
  }
}

/**
 * Attach photos to a claim. Each url must be an app-relative `/uploads/` path
 * (validated against {@link UPLOAD_PATH_RE}) — arbitrary urls render as
 * <img src>/<a href> in the dashboard and would be stored XSS. Invalid urls
 * are rejected before any insert.
 *
 * Idempotent per (claim, url): a url the claim already has is skipped, so a
 * replayed mobile photo upload cannot double-attach.
 *
 * @returns how many rows were actually inserted — fewer than `urls.length`
 * means at least one was already attached (a replay).
 */
export async function attachClaimPhotos(claimId: string, urls: string[]): Promise<number> {
  if (urls.length === 0) return 0;
  for (const url of urls) {
    if (typeof url !== 'string' || !UPLOAD_PATH_RE.test(url)) {
      throw new Error('Photo URL must be an /uploads/ path');
    }
  }

  const pool = await getPool();
  let inserted = 0;
  for (const url of urls) {
    // Guarded so a replayed mobile upload (same deterministic URL, minted
    // from the device's `clientPhotoId`) cannot add a second row for a photo
    // this claim already has. The count lets the caller notice the repeat.
    const res = await pool
      .request()
      .input('claim_id', sql.NVarChar(100), claimId)
      .input('url', sql.NVarChar(500), url)
      .query(`
        INSERT INTO fc_customer_claim_photos (claim_id, url, created_at)
        SELECT @claim_id, @url, SYSDATETIME()
        WHERE NOT EXISTS (
          SELECT 1 FROM fc_customer_claim_photos
          WHERE claim_id = @claim_id AND url = @url
        )
      `);
    inserted += res.rowsAffected[0] ?? 0;
  }
  return inserted;
}

/**
 * Link photos that arrived before the claim id was minted (uploaded with only
 * a client_claim_id) to the now-created claim. Only rows not yet linked are
 * updated.
 */
export async function reconcileClaimPhotos(
  mobileUserId: string,
  clientClaimId: string,
  claimId: string,
): Promise<void> {
  const pool = await getPool();
  await pool
    .request()
    .input('claimId', sql.NVarChar(100), claimId)
    .input('clientClaimId', sql.NVarChar(100), clientClaimId)
    .query(`
      UPDATE fc_customer_claim_photos
      SET claim_id = @claimId
      WHERE client_claim_id = @clientClaimId AND claim_id IS NULL
    `);
  // mobileUserId is accepted for symmetry / future scoping; photo rows do not
  // carry it, so the link is keyed purely on client_claim_id.
  void mobileUserId;
}

/**
 * Approve a SUBMITTED claim: set status APPROVED, stamp reviewer + customer
 * fields (and amount if supplied). Guarded — only transitions from SUBMITTED.
 */
export async function approveClaim(
  id: string,
  reviewerUserId: number,
  patch: ApproveClaimPatch,
): Promise<void> {
  const pool = await getPool();
  const amountClause = patch.amount != null ? ', amount = @amount' : '';
  const req = pool
    .request()
    .input('id', sql.NVarChar(100), id)
    .input('reviewer', sql.Int, reviewerUserId)
    .input('customerCode', sql.NVarChar(50), patch.customerCode)
    .input('customerName', sql.NVarChar(255), patch.customerName);
  if (patch.amount != null) {
    req.input('amount', sql.Decimal(12, 2), patch.amount);
  }

  const result = await req.query(`
    UPDATE fc_customer_claims
    SET status = 'APPROVED',
        reviewed_by_user_id = @reviewer,
        reviewed_at = SYSDATETIME(),
        customer_code = @customerCode,
        customer_name = @customerName${amountClause},
        updated_at = SYSDATETIME()
    WHERE id = @id AND status = 'SUBMITTED'
  `);

  if (result.rowsAffected[0] === 0) {
    throw new Error('Claim cannot be approved (not found or not in SUBMITTED state)');
  }
}

/**
 * Reject a SUBMITTED claim: set status REJECTED, reason + reviewer stamp.
 * Guarded — only transitions from SUBMITTED.
 */
export async function rejectClaim(
  id: string,
  reviewerUserId: number,
  reason: string,
): Promise<void> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), id)
    .input('reviewer', sql.Int, reviewerUserId)
    .input('reason', sql.NVarChar(500), reason)
    .query(`
      UPDATE fc_customer_claims
      SET status = 'REJECTED',
          rejection_reason = @reason,
          reviewed_by_user_id = @reviewer,
          reviewed_at = SYSDATETIME(),
          updated_at = SYSDATETIME()
      WHERE id = @id AND status = 'SUBMITTED'
    `);

  if (result.rowsAffected[0] === 0) {
    throw new Error('Claim cannot be rejected (not found or not in SUBMITTED state)');
  }
}

/**
 * Promote an APPROVED claim into a billable charge: insert the charge and flip
 * the claim to BILLED in one transaction. Idempotent — if the claim is already
 * BILLED with a charge_id, that id is returned without side effects.
 */
export async function promoteClaimToCharge(
  id: string,
  userId: number,
): Promise<{ chargeId: string }> {
  const pool = await getPool();

  const claimResult = await pool
    .request()
    .input('id', sql.NVarChar(100), id)
    .query(`
      SELECT id, claim_ref, category, amount, description, status,
             customer_code, customer_name, vehicle_id, job_id, breakdown_id, charge_id
      FROM fc_customer_claims
      WHERE id = @id
    `);
  const claim = claimResult.recordset[0];
  if (!claim) {
    throw new Error('Claim not found');
  }
  if (claim.status === 'BILLED' && claim.charge_id) {
    return { chargeId: claim.charge_id };
  }
  if (claim.status !== 'APPROVED') {
    throw new Error('Only APPROVED claims can be promoted to a charge');
  }
  if (!claim.customer_code || !claim.customer_name) {
    throw new Error('Claim is missing customer details required to bill');
  }

  const descSuffix = claim.description ? `: ${claim.description}` : '';
  const description = `${claim.category} claim ${claim.claim_ref}${descSuffix}`;

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const executor = { request: () => new sql.Request(tx) };

    const { id: chargeId } = await insertCharge(
      {
        sourceType: 'CLAIM',
        customerCode: claim.customer_code,
        customerName: claim.customer_name,
        category: claim.category,
        amount: Number(claim.amount),
        description,
        vehicleId: claim.vehicle_id ?? null,
        jobId: claim.job_id ?? null,
        breakdownId: claim.breakdown_id ?? null,
        claimId: claim.id,
      },
      userId,
      executor,
    );

    const updated = await new sql.Request(tx)
      .input('id', sql.NVarChar(100), id)
      .input('chargeId', sql.NVarChar(100), chargeId)
      .query(`
        UPDATE fc_customer_claims
        SET status = 'BILLED',
            charge_id = @chargeId,
            updated_at = SYSDATETIME()
        WHERE id = @id AND status = 'APPROVED'
      `);

    if (updated.rowsAffected[0] === 0) {
      throw new Error('Claim state changed during promotion');
    }

    await tx.commit();
    return { chargeId };
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}
