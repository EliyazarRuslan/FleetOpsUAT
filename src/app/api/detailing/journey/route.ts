import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';
import { getAccessModule } from '@/lib/accessCatalog';
import { actorDisplayName, getDisplayNamesByEmail } from '@/server/detailing/displayNames';

/** Field key → admin label, for readable "Edited" detail lines. */
const FIELD_LABELS: Record<string, string> = Object.fromEntries(
  (getAccessModule('detailing')?.fields ?? []).map((f) => [f.key, f.label]),
);

/**
 * GET /api/detailing/journey?id=<jobId>
 * Job Journey timeline: creation (with creator), every reschedule hop
 * (carry-forward / manual / promote), every edit (who changed which fields,
 * from the audit trail), attendance, and completion — the expanded card
 * renders it as a vertical timeline.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'detailing');

    const id = (request.nextUrl.searchParams.get('id') ?? '').trim().slice(0, 100);
    if (!id) return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });

    const pool = await getReadPool();
    const [jobResult, movesResult, createdResult, editsResult, names] = await Promise.all([
      pool.request().input('id', sql.VarChar(100), id).query(`
        SELECT CONVERT(varchar(10), job_date, 23) AS job_date, time_slot, status,
               job_creation_date, created_at, attended_by, attended_at, completed_by, updated_at
        FROM fc_detailing_jobs WHERE id = @id
      `),
      pool.request().input('id', sql.NVarChar(100), id).query(`
        SELECT CONVERT(varchar(10), from_date, 23) AS from_date, from_slot,
               CONVERT(varchar(10), to_date, 23) AS to_date, to_slot,
               reason, moved_by, created_at
        FROM fc_detailing_job_moves WHERE job_id = @id ORDER BY created_at
      `),
      // Creator stamp + rental-state flips — table is created lazily, so
      // guard its existence. Both come from one read; the creator is the
      // earliest JOB_CREATED row, the flips are their own timeline entries.
      pool.request().input('id', sql.VarChar(100), id).query(`
        IF OBJECT_ID('fc_detailing_job_actions', 'U') IS NOT NULL
          SELECT action, reason, detail, actor_name, actor_email, created_at
          FROM fc_detailing_job_actions
          WHERE job_id = @id AND action IN (
            'JOB_CREATED', 'RENTAL_STATE_CHANGED',
            'RECOVERY_ACCEPTED', 'RECOVERY_ASSIGNED', 'RECOVERY_RETURNED', 'RECOVERY_PENDED',
            'RECOVERY_PEND_REPLACEMENT', 'RECOVERY_CANCELLED', 'RECOVERY_STATUS',
            'RECOVERY_OUTCOME_FIXED', 'RECOVERY_OUTCOME_WORKSHOP', 'RECOVERY_OUTCOME_OUTSOURCED'
          )
          ORDER BY created_at
      `),
      // Field edits by anyone (incl. a different CCE than the creator) — the
      // audit trail records every PATCHed field with the editor's name.
      pool.request().input('id', sql.NVarChar(100), id).query(`
        SELECT user_name, user_email, field_name, created_at
        FROM fc_audit_log
        WHERE module = 'detailing' AND record_id = @id AND action = 'UPDATE'
        ORDER BY created_at
      `),
      getDisplayNamesByEmail(),
    ]);
    // Stored actors are emails or name snapshots — show today's display name.
    const nameOf = (email: unknown, stored: unknown) => actorDisplayName(names, email, stored);

    const job = jobResult.recordset[0];
    if (!job) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });

    /** `actorName` (additive): the actor's current display name, when known. */
    type Event = { at: string | null; kind: string; label: string; detail?: string; actorName?: string | null };
    const events: Event[] = [];

    type ActionRow = {
      action?: string;
      reason?: string;
      detail?: string;
      actor_name?: string;
      actor_email?: string;
      created_at?: string;
    };
    const actionRows = (createdResult.recordset ?? []) as ActionRow[];

    const creator = actionRows.find((r) => r.action === 'JOB_CREATED');
    const creatorName = creator ? nameOf(creator.actor_email, creator.actor_name) : null;
    events.push({
      at: job.created_at ? new Date(job.created_at).toISOString() : null,
      kind: 'CREATED',
      label: creatorName ? `Job created by ${creatorName}` : 'Job created',
      detail: job.job_creation_date ? `Sheet date ${job.job_creation_date}` : undefined,
      actorName: creatorName,
    });

    // Open Rental ⇄ Close Rental, driven by the job's replacement vehicle.
    for (const r of actionRows) {
      if (r.action !== 'RENTAL_STATE_CHANGED') continue;
      const actor = nameOf(r.actor_email, r.actor_name);
      events.push({
        at: r.created_at ? new Date(r.created_at).toISOString() : null,
        kind: 'RENTAL_STATE_CHANGED',
        label: r.detail ? `Rental state ${r.detail}` : 'Rental state changed',
        detail: [r.reason, actor ? `by ${actor}` : null].filter(Boolean).join(' — ') || undefined,
        actorName: actor,
      });
    }

    // Mobile recovery actions mirrored from the breakdown case — accept,
    // assign, pend (with reason), cancel (with reason), on-site/recovered.
    for (const r of actionRows) {
      if (!r.action?.startsWith('RECOVERY_')) continue;
      events.push({
        at: r.created_at ? new Date(r.created_at).toISOString() : null,
        kind: r.action,
        label: r.reason ?? r.action,
        // PEND/CANCEL carry the keyed-in reason in `detail`; RECOVERY_STATUS
        // carries the status code there, already spelled out in the label.
        detail: r.action === 'RECOVERY_STATUS' ? undefined : r.detail || undefined,
      });
    }

    // Collapse per-field audit rows into edit events: one entry per editor
    // per 60s window, listing the fields they changed.
    type EditGroup = { at: Date; user: string; fields: Set<string> };
    const editGroups: EditGroup[] = [];
    for (const row of editsResult.recordset as Array<Record<string, unknown>>) {
      const at = new Date(row.created_at as string);
      const user = nameOf(row.user_email, row.user_name) ?? 'Unknown';
      const field = row.field_name ? String(row.field_name) : null;
      const last = editGroups[editGroups.length - 1];
      if (last && last.user === user && at.getTime() - last.at.getTime() < 60_000) {
        if (field) last.fields.add(field);
        last.at = at;
      } else {
        editGroups.push({ at, user, fields: new Set(field ? [field] : []) });
      }
    }
    for (const g of editGroups) {
      const labels = [...g.fields].map((f) => FIELD_LABELS[f] ?? f);
      events.push({
        at: g.at.toISOString(),
        kind: 'EDITED',
        label: `Edited by ${g.user}`,
        actorName: g.user === 'Unknown' ? null : g.user,
        detail: labels.length > 0 ? labels.slice(0, 6).join(', ') + (labels.length > 6 ? ` +${labels.length - 6} more` : '') : undefined,
      });
    }

    for (const m of movesResult.recordset as Array<Record<string, unknown>>) {
      const reason = String(m.reason);
      const mover = nameOf(null, m.moved_by);
      events.push({
        at: m.created_at ? new Date(m.created_at as string).toISOString() : null,
        kind: reason,
        label:
          reason === 'CARRY_FORWARD'
            ? `Not taken — carried forward to ${m.to_date}`
            : reason === 'PROMOTE'
              ? `Promoted to ${m.to_date} · ${m.to_slot}`
              : reason === 'REPL_REJECTED'
                ? 'Replacement rejected by customer — moved to Wait List'
                : reason === 'REOPENED'
                  ? `Reopened from Cancelled — back to Wait List (${m.to_date})`
                  : `Rescheduled ${m.from_date} · ${m.from_slot ?? '—'} → ${m.to_date} · ${m.to_slot ?? '—'}`,
        detail: mover ? `by ${mover}` : undefined,
        actorName: mover,
      });
    }

    if (job.attended_at) {
      const attendedBy = nameOf(null, job.attended_by);
      events.push({
        at: new Date(job.attended_at).toISOString(),
        kind: 'ATTENDED',
        label: `Attended${attendedBy ? ` by ${attendedBy}` : ''}`,
        actorName: attendedBy,
      });
    }
    if (job.status === 'READY_RETURN') {
      events.push({ at: job.updated_at ? new Date(job.updated_at).toISOString() : null, kind: 'READY_RETURN', label: 'Ready to return' });
    }
    if (job.status === 'COMPLETED') {
      const completedBy = nameOf(null, job.completed_by);
      events.push({
        at: job.updated_at ? new Date(job.updated_at).toISOString() : null,
        kind: 'COMPLETED',
        label: `Completed${completedBy ? ` by ${completedBy}` : ''}`,
        actorName: completedBy,
      });
    }

    // Newest first — the latest activity is what a CCE opens the panel for.
    // Undated entries keep their relative insertion order at the tail.
    const ordered = events
      .map((e, i) => ({ e, i }))
      .sort((a, b) => {
        const ta = a.e.at ? Date.parse(a.e.at) : Number.NEGATIVE_INFINITY;
        const tb = b.e.at ? Date.parse(b.e.at) : Number.NEGATIVE_INFINITY;
        return ta === tb ? a.i - b.i : tb - ta;
      })
      .map(({ e }) => e);

    return NextResponse.json({
      success: true,
      data: { current: { date: job.job_date, slot: job.time_slot, status: job.status }, events: ordered },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[detailing journey] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load journey' }, { status: 500 });
  }
}
