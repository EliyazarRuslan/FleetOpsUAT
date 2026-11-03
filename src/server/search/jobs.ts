// Global search — Command Center jobs (fc_detailing_jobs) by job ref, Pitstop
// order number, re-sent runner-link ref, or exact plate. Every status is
// searchable, as /api/detailing/search already returns them all.
import { getReadPool, sql } from '@/lib/db';
import { fmtIsoDate } from '@/lib/sgTime';
import { SEARCH_CONTAINS_MIN_CHARS, type SearchHit } from '@/lib/search/constants';
import { slotLabelOf } from '@/app/(dashboard)/command-center/_lib/constants';
import { statusLabel, statusTone } from '@/lib/status/statusTone';
import {
  bindExclusions, chips, JOB_MATCH, likePatterns, matchOf, normalizePlate, stripVisitSuffix,
  textParamType, type SearchRequest,
} from './rank';
import type { EntityResult } from './types';

interface JobRow {
  id: string;
  detail_id: string | null;
  vehicle_number: string | null;
  company: string | null;
  status: string | null;
  time_slot: string | null;
  job_date: string | null;
  match_rank: number;
}

type Pool = { request(): SearchRequest };

/** Projection allowlist — no username, contact number, address, e-mail,
 *  remarks, photos or workshop pairs. */
const PROJECTION = `j.id, j.detail_id, j.vehicle_number, j.company, j.status, j.time_slot,
       CONVERT(varchar(10), j.job_date, 23) AS job_date`;

/** Open jobs before closed ones within a rank, newest first. */
const TIEBREAK = `CASE WHEN j.status IN ('COMPLETED','CANCELLED') THEN 1 ELSE 0 END,
         j.job_date DESC, j.created_at DESC`;

/** fc_runner_tokens.job_ref is VARCHAR(20) (src/app/api/runner/link/route.ts). */
const jobRefType = () => sql.VarChar(20);

/** Every minted job ref is one of these prefixes plus digits (src/server/detailing/jobRef.ts). */
const JOB_REF_START_RE = /^(CRSVC|CRBD|CRRTL|CRSR)\d/i;

/**
 * Whether the ref/Pitstop prefix (and contains) branches may run. A short
 * generic term like "cr" or "CRS" is a prefix of every job ref and would
 * return an arbitrary slice of the whole table, so it needs 4+ characters
 * or the start of a real ref (prefix + a digit). Exact ref / Pitstop matches
 * are never gated, so a short Pitstop number still finds its job.
 */
export function refPrefixEnabled(ref: string): boolean {
  return ref.length >= 4 || JOB_REF_START_RE.test(ref);
}

function phaseA(pool: Pool, ref: string, plate: string, take: number) {
  const p = likePatterns(ref);
  return pool.request()
    .input('take', sql.Int, take)
    .input('ref', textParamType(ref), ref)
    .input('refPrefix', textParamType(p.prefix), p.prefix)
    .input('refPrefixOn', sql.Bit, refPrefixEnabled(ref) ? 1 : 0)
    .input('jobRef', jobRefType(), ref.slice(0, 20))
    // A ref that cannot fit VARCHAR(20) losslessly must not match a truncation.
    .input('refFits', sql.Bit, ref.length <= 20 && /^[\x20-\x7E]*$/.test(ref) ? 1 : 0)
    .input('plate', textParamType(plate), plate)
    .query<JobRow>(`
      WITH cand AS (
        SELECT id, CASE WHEN detail_id = @ref THEN 0 ELSE 2 END AS r
          FROM fc_detailing_jobs WHERE (@refPrefixOn = 1 AND detail_id LIKE @refPrefix) OR detail_id = @ref
        UNION ALL
        SELECT id, CASE WHEN pitstop_order_id = @ref THEN 0 ELSE 2 END
          FROM fc_detailing_jobs WHERE (@refPrefixOn = 1 AND pitstop_order_id LIKE @refPrefix) OR pitstop_order_id = @ref
        UNION ALL
        -- job_id points at fc_detailing_jobs only for DETAILING tokens;
        -- BREAKDOWN tokens carry a breakdown_cases id.
        SELECT job_id, 0 FROM fc_runner_tokens
          WHERE @refFits = 1 AND job_type = 'DETAILING' AND job_ref = @jobRef AND job_id IS NOT NULL
        UNION ALL
        SELECT id, 1 FROM fc_detailing_jobs WHERE vehicle_number = @plate
      ), best AS (SELECT id, MIN(r) AS match_rank FROM cand GROUP BY id)
      SELECT TOP (@take) ${PROJECTION}, b.match_rank
      FROM best b JOIN fc_detailing_jobs j ON j.id = b.id
      ORDER BY b.match_rank, ${TIEBREAK}
    `);
}

function phaseB(pool: Pool, ref: string, take: number, exclude: readonly string[]) {
  const p = likePatterns(ref);
  const req = pool.request()
    .input('take', sql.Int, take)
    .input('contains', textParamType(p.contains), p.contains);
  const notIn = bindExclusions(req, 'j.id', 'ex', exclude, textParamType);
  return req.query<JobRow>(`
    SELECT TOP (@take) ${PROJECTION}, 3 AS match_rank
    FROM fc_detailing_jobs j
    WHERE j.detail_id LIKE @contains${notIn}
    ORDER BY ${TIEBREAK}
  `);
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function jobHref(id: string, jobDate: string | null): string {
  const params = new URLSearchParams();
  if (jobDate && ISO_DATE_RE.test(jobDate)) params.set('date', jobDate);
  params.set('job', id);
  return `/command-center?${params}`;
}

function toHit(r: JobRow): SearchHit {
  const id = String(r.id);
  const status = r.status ?? '';
  const when = [r.job_date ? fmtIsoDate(r.job_date) : '', r.time_slot ? slotLabelOf(r.time_slot) : '']
    .filter(Boolean).join(' · ');
  return {
    entity: 'job',
    id,
    primary: r.detail_id?.trim() || r.vehicle_number?.trim() || id,
    secondary: chips([r.vehicle_number, when, r.company]),
    ...(status ? { status: { label: statusLabel(status), tone: statusTone(status) } } : {}),
    href: jobHref(id, r.job_date),
    match: matchOf(JOB_MATCH, r.match_rank),
  };
}

export async function searchJobs(term: string, take: number): Promise<EntityResult> {
  const ref = stripVisitSuffix(term.toUpperCase());
  const plate = normalizePlate(term);
  const pool = (await getReadPool()) as unknown as Pool;
  const want = take + 1;

  let rows = (await phaseA(pool, ref, plate, want)).recordset;
  if (ref.length >= SEARCH_CONTAINS_MIN_CHARS && refPrefixEnabled(ref) && rows.length < want) {
    const more = await phaseB(pool, ref, want - rows.length, rows.map((r) => String(r.id)));
    rows = [...rows, ...more.recordset];
  }
  return { hits: rows.slice(0, take).map(toHit), truncated: rows.length > take };
}
