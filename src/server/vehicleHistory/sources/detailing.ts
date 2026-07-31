// Vehicle History source — detailing jobs (`fc_detailing_jobs`).
//
// A job contributes up to three kinds of event: it was created, each visit
// that was marked FAILED, and (once) completion. Reschedules are deliberately
// NOT events — a job bounced across six days would drown everything else, so
// the count rides along in the created event's meta instead.
//
// The same plate also appears as `replacement_vehicle` on OTHER vehicles'
// jobs; those surface as "Loaned as replacement" so a pool car's timeline
// shows where it actually went.
import { getReadPool, sql } from '@/lib/db';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { parsePhotoUrls } from '@/server/detailingPhotos';
import type { SourceStats, TimeRange, VehicleHistorySource, VehicleRef, VehicleTimelineEvent } from '../types';
import { ROW_CAP, compact, detailLine, event, metaOf, oneLine, rowsOf, safePhotos, toIso } from '../util';

const link = (id: string) => `/command-center?job=${encodeURIComponent(id)}`;

interface JobRow {
  id: string;
  vehicle_number: string | null;
  replacement_vehicle: string | null;
  vehicle_model: string | null;
  job_type: string | null;
  job_scope: string | null;
  status: string | null;
  company: string | null;
  username: string | null;
  job_pic: string | null;
  workshop_scopes: string | null;
  photo_urls: string | null;
  completed_by: string | null;
  created_at: Date | null;
  updated_at: Date | null;
  move_count: number | null;
}

/** Jobs whose lifespan OVERLAPS the window, not just those created in it: a
 *  visit can fail long after creation and long before the last edit, and the
 *  orchestrator re-filters each emitted event against the window anyway. */
const SELECT_JOBS = `
  SELECT TOP (${ROW_CAP})
         j.id, j.vehicle_number, j.replacement_vehicle, j.vehicle_model, j.job_type,
         j.job_scope, j.status, j.company, j.username, j.job_pic,
         j.workshop_scopes, j.photo_urls, j.completed_by, j.created_at, j.updated_at,
         (SELECT COUNT(*) FROM fc_detailing_job_moves m WHERE m.job_id = j.id) AS move_count
  FROM fc_detailing_jobs j
  WHERE {{MATCH}}
    AND j.created_at < @to
    AND (j.updated_at IS NULL OR j.updated_at >= @from)
  ORDER BY j.created_at DESC
`;

/** Creator stamps live in a lazily-created table — guard its existence or the
 *  whole source fails on a fresh database. Bounded by the same window as the
 *  jobs query so it isn't a full-history read on each of a page's slices. */
const SELECT_CREATORS = `
  IF OBJECT_ID('fc_detailing_job_actions', 'U') IS NOT NULL
    SELECT TOP (${ROW_CAP}) a.job_id, a.actor_name, a.actor_email
    FROM fc_detailing_job_actions a
    WHERE a.action = 'JOB_CREATED'
      AND a.job_id IN (
        SELECT id FROM fc_detailing_jobs
        WHERE vehicle_number = @plate
          AND created_at < @to
          AND (updated_at IS NULL OR updated_at >= @from)
      )
`;

async function loadCreators(plate: string, range: TimeRange): Promise<Map<string, string>> {
  const pool = await getReadPool();
  const result = await pool.request()
    .input('plate', sql.NVarChar(50), plate)
    .input('from', sql.DateTime2, range.from)
    .input('to', sql.DateTime2, range.to)
    .query<{ job_id: string; actor_name: string | null; actor_email: string | null }>(SELECT_CREATORS);

  const map = new Map<string, string>();
  for (const r of rowsOf(result)) {
    const who = oneLine(r.actor_name) ?? oneLine(r.actor_email);
    if (who) map.set(r.job_id, who);
  }
  return map;
}

function ownJobEvents(row: JobRow, creator: string | undefined): (VehicleTimelineEvent | null)[] {
  const pairs = normalizeWorkshopScopes(row.workshop_scopes);
  const pairPhotos = pairs.flatMap((p) => p.photos ?? []);
  const events: (VehicleTimelineEvent | null)[] = [];

  events.push(event(row.created_at, {
    id: `job:${row.id}:created`,
    type: 'job',
    title: 'Detailing job created',
    actor: creator ?? oneLine(row.job_pic),
    detail: detailLine(row.job_type, row.job_scope),
    link: link(row.id),
    meta: metaOf({
      'Job type': row.job_type,
      Scope: row.job_scope,
      Company: row.company,
      Customer: row.username,
      'Job PIC': row.job_pic,
      Visits: pairs.length > 0 ? String(pairs.length) : null,
      Rescheduled: row.move_count && row.move_count > 0 ? `${row.move_count}×` : null,
    }),
  }));

  // Append-only failure log per visit — one event each, so a job that failed
  // three times reads as three separate setbacks rather than one flag.
  for (const [index, pair] of pairs.entries()) {
    for (const [n, failure] of (pair.failures ?? []).entries()) {
      events.push(event(failure.at, {
        // Array position, not `pair.seq`: seq is persisted and two pairs can
        // carry the same one, which would collide the ids and silently drop a
        // failure in dedupeById.
        id: `job:${row.id}:fail:${index}:${n}`,
        type: 'job',
        title: 'Detailing visit failed',
        actor: oneLine(failure.ccr),
        detail: detailLine(failure.reason, pair.workshop, pair.scope),
        link: link(row.id),
        photos: safePhotos(pair.photos ?? []),
        meta: metaOf({ Workshop: pair.workshop, Scope: pair.scope, Reason: failure.reason }),
      }));
    }
  }

  const jobPhotos = safePhotos([...parsePhotoUrls(row.photo_urls), ...pairPhotos]);

  if (row.status === 'COMPLETED') {
    events.push(event(row.updated_at, {
      id: `job:${row.id}:completed`,
      type: 'job',
      title: 'Detailing job completed',
      actor: oneLine(row.completed_by),
      detail: detailLine(row.job_scope, pairs.flatMap((p) => (p.workshop ? [p.workshop] : [])).join(', ')),
      link: link(row.id),
      photos: jobPhotos,
      meta: metaOf({ Scope: row.job_scope, 'Job type': row.job_type, Company: row.company }),
    }));
  } else if (jobPhotos) {
    // Attachments exist before completion (mobile capture mid-visit, CCE web
    // upload). Without this the whole job's evidence stays invisible in the
    // timeline until someone completes the job.
    events.push(event(row.updated_at ?? row.created_at, {
      id: `job:${row.id}:attachments`,
      type: 'job',
      title: `Attachments added (${jobPhotos.length})`,
      detail: detailLine(row.job_scope, row.status),
      link: link(row.id),
      photos: jobPhotos,
      meta: metaOf({ Status: row.status, Scope: row.job_scope, 'Job type': row.job_type }),
    }));
  }

  return events;
}

function loanEvent(row: JobRow): VehicleTimelineEvent | null {
  return event(row.created_at, {
    id: `job:${row.id}:loaned`,
    type: 'job',
    title: 'Loaned as replacement',
    actor: oneLine(row.job_pic),
    detail: detailLine(row.vehicle_number ? `For ${row.vehicle_number}` : null, row.company),
    link: link(row.id),
    meta: metaOf({
      'Replacement for': row.vehicle_number,
      'Their model': row.vehicle_model,
      Company: row.company,
      Customer: row.username,
    }),
  });
}

export const detailingSource: VehicleHistorySource = {
  type: 'job',

  async fetch(ref: VehicleRef, range: TimeRange): Promise<VehicleTimelineEvent[]> {
    const pool = await getReadPool();
    const query = (match: string) => pool.request()
      .input('plate', sql.NVarChar(50), ref.vehicleNumber)
      .input('from', sql.DateTime2, range.from)
      .input('to', sql.DateTime2, range.to)
      .query<JobRow>(SELECT_JOBS.replace('{{MATCH}}', match));

    const [own, loans, creators] = await Promise.all([
      query('j.vehicle_number = @plate'),
      query('j.replacement_vehicle = @plate'),
      loadCreators(ref.vehicleNumber, range),
    ]);

    return compact([
      ...own.recordset.flatMap((row) => ownJobEvents(row, creators.get(row.id))),
      ...loans.recordset.map(loanEvent),
    ]);
  },

  async stats(ref: VehicleRef): Promise<SourceStats> {
    const pool = await getReadPool();
    const result = await pool.request()
      .input('plate', sql.NVarChar(50), ref.vehicleNumber)
      .query<{ own: number; completed: number; loans: number; earliest: Date | null }>(`
        SELECT
          (SELECT COUNT(*) FROM fc_detailing_jobs WHERE vehicle_number = @plate) AS own,
          (SELECT COUNT(*) FROM fc_detailing_jobs WHERE vehicle_number = @plate AND status = 'COMPLETED') AS completed,
          (SELECT COUNT(*) FROM fc_detailing_jobs WHERE replacement_vehicle = @plate) AS loans,
          (SELECT MIN(created_at) FROM fc_detailing_jobs
            WHERE vehicle_number = @plate OR replacement_vehicle = @plate) AS earliest
      `);
    const r = result.recordset[0];
    // Failure events live inside a JSON column and can't be counted in SQL;
    // the header undercounts a failed job rather than reading every row.
    return {
      count: (r?.own ?? 0) + (r?.completed ?? 0) + (r?.loans ?? 0),
      earliest: toIso(r?.earliest),
    };
  },
};
