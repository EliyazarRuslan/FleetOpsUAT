// Back-To-Back cover move: "A covers R" becomes "A covers B" (context
// 2026-12-02 — re-pointed automatically for Back-To-Back only). Runs on the
// confirm's transaction and THROWS on any failure so the confirm rolls back.
//
// Uses the chain's event helpers (closeCoverEvents / recordAssignment /
// getOpenCoversOf) and mirrors reconcileCoverRow's pool + availability rules
// (pool primary = earliest open root; availability "Replacement for …" from
// every open root). reconcileCoverRow / releaseCoverForRoot themselves are not
// used: they swallow errors (a partial commit inside a transaction), and
// releaseCoverForRoot would send A to Workshop when R was its only root — A
// stays out with the customer here, so its status is never touched.
import { sql } from '@/lib/db';
import { deriveReplacementInfo } from '@/lib/replacementChain';
import { encodeReplacementReason } from '@/lib/replacementReasons';
import { closeCoverEvents, getOpenCoversOf, recordAssignment } from '@/server/replacements/chain';
import type { BackToBackWrite } from './writes';

type Executor = { request: () => sql.Request };

/** released_status on the closed "A covers R" event — A did not change status. */
export const BACK_TO_BACK_RELEASED_STATUS = 'Back-To-Back';

/** Availability rows that carry replacement_info (same set reconcileCoverRow updates). */
const AVAILABILITY_COVER_STATUSES = `('Replacement', 'Reserved For Replacement')`;

export interface RepointCoverInput {
  /** A — the replacement staying with the customer. */
  coveringVehicle: string;
  /** R — the customer car handed back. */
  fromRoot: string;
  /** B — the customer car collected instead. */
  toRoot: string;
  by: string;
}

const up = (plate: string): string => plate.trim().toUpperCase();

export async function repointBackToBackCover(tx: Executor, p: RepointCoverInput): Promise<BackToBackWrite[]> {
  const cover = up(p.coveringVehicle);
  const from = up(p.fromRoot);
  const to = up(p.toRoot);

  const poolBefore = await tx.request()
    .input('cover', sql.NVarChar(50), cover)
    .query<{ replacement_for: string | null }>(
      `SELECT TOP 1 replacement_for FROM fc_replacement_pool WHERE UPPER(vehicle) = @cover`,
    );
  const availBefore = await tx.request()
    .input('cover', sql.NVarChar(20), cover)
    .query<{ replacement_info: string | null }>(
      `SELECT TOP 1 replacement_info FROM fc_vehicle_availability
       WHERE vehicle_no = @cover AND status IN ${AVAILABILITY_COVER_STATUSES}`,
    );

  await closeCoverEvents(tx, cover, [from], p.by, BACK_TO_BACK_RELEASED_STATUS);
  await recordAssignment(tx, {
    rootVehicle: to,
    coveringVehicle: cover,
    replacedVehicle: null,
    reason: encodeReplacementReason('OTHER', `Back-To-Back from ${from}`),
    source: 'BACK_TO_BACK',
    assignedBy: p.by,
  });

  const roots = (await getOpenCoversOf(tx, cover)).map((o) => o.rootVehicle);
  const repointed = await repointCoverRow(tx, cover, roots.length > 0 ? roots : [to], {
    pool: poolBefore.recordset[0]?.replacement_for ?? null,
    availability: availBefore.recordset[0]?.replacement_info ?? null,
  });

  return [
    { kind: 'COVER_EVENT_CLOSED', table: 'fc_replacement_events', coveringVehicle: cover, rootVehicle: from },
    { kind: 'COVER_EVENT_OPENED', table: 'fc_replacement_events', coveringVehicle: cover, rootVehicle: to },
    ...repointed,
  ];
}

/** Pool primary = earliest open root; availability "Replacement for …" from every open root (reconcileCoverRow's rules, throwing). */
async function repointCoverRow(
  tx: Executor,
  cover: string,
  openRoots: readonly string[],
  before: { pool: string | null; availability: string | null },
): Promise<BackToBackWrite[]> {
  const primary = openRoots[0];
  const info = deriveReplacementInfo([...openRoots]);
  const poolRes = await tx.request()
    .input('cover', sql.NVarChar(50), cover)
    .input('primary', sql.NVarChar(20), primary)
    .query(`
      UPDATE fc_replacement_pool
      SET replacement_for = @primary, updated_at = GETDATE()
      WHERE UPPER(vehicle) = @cover`);
  const availRes = await tx.request()
    .input('cover', sql.NVarChar(20), cover)
    .input('info', sql.NVarChar(255), info)
    .query(`
      UPDATE fc_vehicle_availability
      SET replacement_info = @info, updated_at = GETDATE()
      WHERE vehicle_no = @cover AND status IN ${AVAILABILITY_COVER_STATUSES}`);
  return [
    {
      kind: 'POOL_REPOINTED',
      table: 'fc_replacement_pool',
      vehicle: cover,
      before: before.pool,
      after: primary,
      rows: poolRes.rowsAffected?.[0] ?? 0,
    },
    {
      kind: 'AVAILABILITY_REPOINTED',
      table: 'fc_vehicle_availability',
      vehicle: cover,
      before: before.availability,
      after: info,
      rows: availRes.rowsAffected?.[0] ?? 0,
    },
  ];
}

/** Where A goes once it is collected: it was driven, so it is inspected before
 *  it re-enters service — the replacement-rejected route's release status. */
export const BACK_TO_BACK_PENDING_QC = 'Pending QC';

export interface ReleaseCoverInput {
  /** A — the replacement now collected. */
  coveringVehicle: string;
  /** The current root A covers for this Back-To-Back (the open row's actual vehicle). */
  root: string;
  by: string;
}

/**
 * Close the Back-To-Back (A collected): release "A covers root" — only when A
 * still covers that root (else nothing is written: the office already moved
 * A in the Replacements module and its status is theirs). When that was
 * A's last open root, A is freed like replacement-rejected's
 * releasePreviousCover — pool replacement_for cleared and status Pending QC,
 * availability mirrored (only a row that says Replacement). No
 * changeVehicleStatus: Pending QC has no canonical vehicle_statuses mapping
 * (same as replacement-rejected). When A still covers another car, only its
 * pool primary + availability text are re-derived and A stays out. Runs on the
 * caller's transaction and THROWS on any failure (releasePreviousCover
 * swallows errors — a partial write inside a transaction).
 */
export async function releaseBackToBackCover(tx: Executor, p: ReleaseCoverInput): Promise<BackToBackWrite[]> {
  const cover = up(p.coveringVehicle);
  const root = up(p.root);
  // Only while A still covers this root: if the office already re-assigned
  // or released A in the Replacements module, A's cover and status are theirs.
  const before = (await getOpenCoversOf(tx, cover)).map((o) => o.rootVehicle);
  if (!before.includes(root)) return [];

  await closeCoverEvents(tx, cover, [root], p.by, BACK_TO_BACK_PENDING_QC);
  const closed: BackToBackWrite = { kind: 'COVER_EVENT_CLOSED', table: 'fc_replacement_events', coveringVehicle: cover, rootVehicle: root };

  const remaining = before.filter((r) => r !== root);
  if (remaining.length > 0) {
    return [closed, ...(await repointCoverRow(tx, cover, remaining, { pool: null, availability: null }))];
  }

  const poolRes = await tx.request()
    .input('cover', sql.NVarChar(50), cover)
    .input('root', sql.NVarChar(20), root)
    .input('st', sql.NVarChar(100), BACK_TO_BACK_PENDING_QC)
    .query(`
      UPDATE fc_replacement_pool
      SET replacement_for = NULL, status = @st, updated_at = GETDATE()
      WHERE UPPER(vehicle) = @cover AND (replacement_for IS NULL OR UPPER(replacement_for) = @root)`);
  // Availability register mirror — update only, never insert (releasePreviousCover's rule).
  const availRes = await tx.request()
    .input('cover', sql.NVarChar(20), cover)
    .input('st', sql.NVarChar(60), BACK_TO_BACK_PENDING_QC)
    .query(`
      UPDATE fc_vehicle_availability
      SET status = @st, replacement_info = NULL, updated_at = GETDATE()
      WHERE vehicle_no = @cover AND status = 'Replacement'`);
  return [
    closed,
    {
      kind: 'COVER_RELEASED',
      table: 'fc_replacement_pool',
      vehicle: cover,
      status: BACK_TO_BACK_PENDING_QC,
      poolRows: poolRes.rowsAffected?.[0] ?? 0,
      availabilityRows: availRes.rowsAffected?.[0] ?? 0,
    },
  ];
}
