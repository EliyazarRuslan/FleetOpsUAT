// Human labels for the objects a workflow instance points at.
//
// The workflow engine is deliberately object-agnostic: an instance stores only
// `objectType` + `objectId`, so the approvals inbox could otherwise show only a
// raw cuid ("#cms88dhui046fcb0a5cb6d666"), which tells an approver nothing
// about what they are approving. This module is the READ-side translation —
// one lookup per object type, applied when serving the inbox. The engine and
// its projectors stay generic.
import { getReadPool, sql } from '@/lib/db';
import { requesterDisplaySql, requesterJoinSql } from '@/server/userDisplaySql';

export interface ObjectLabel {
  /** Headline for the card, e.g. "SNY9749S · CRSVC00037". */
  title: string;
  /** Supporting line, e.g. "Servicing · CROWN EQUIPMENT" — omitted when empty. */
  subtitle?: string;
  /** Who asked for this, when the object records it separately from the
   *  workflow initiator (a mobile CCR request is raised by the system). */
  requestedBy?: string;
}

/** Detailing jobs behind DETAILING_REOPEN instances, keyed by job id. */
async function detailingLabels(ids: string[]): Promise<Map<string, ObjectLabel>> {
  const out = new Map<string, ObjectLabel>();
  if (ids.length === 0) return out;

  const pool = await getReadPool();
  const req = pool.request();
  const params = ids.map((id, i) => {
    req.input(`id${i}`, sql.VarChar(100), id);
    return `@id${i}`;
  });
  const result = await req.query(`
    SELECT j.id, j.vehicle_number, j.detail_id, j.job_scope, j.company,
           ${requesterDisplaySql('j.reopen_requested_by', 'ru')} AS reopen_requested_by
    FROM fc_detailing_jobs j
    ${requesterJoinSql('j.reopen_requested_by', 'ru')}
    WHERE j.id IN (${params.join(', ')})
  `);

  for (const r of result.recordset as Array<Record<string, unknown>>) {
    const vehicle = String(r.vehicle_number ?? '').trim();
    const jobNo = String(r.detail_id ?? '').trim();
    const scope = String(r.job_scope ?? '').trim();
    const company = String(r.company ?? '').trim();
    const requester = String(r.reopen_requested_by ?? '').trim();
    out.set(String(r.id), {
      title: [vehicle, jobNo].filter(Boolean).join(' · ') || String(r.id),
      subtitle: [scope, company].filter(Boolean).join(' · ') || undefined,
      requestedBy: requester || undefined,
    });
  }
  return out;
}

/**
 * Resolve display labels for a batch of workflow objects. One query per object
 * type; unknown types and missing rows simply get no label, and the caller
 * falls back to the id. Never throws — a lookup failure degrades the card's
 * wording, it must not break the approvals inbox.
 */
export async function resolveObjectLabels(
  items: readonly { objectType: string; objectId: string }[],
): Promise<Map<string, ObjectLabel>> {
  const byType = new Map<string, string[]>();
  for (const item of items) {
    const list = byType.get(item.objectType);
    if (list) list.push(item.objectId);
    else byType.set(item.objectType, [item.objectId]);
  }

  const labels = new Map<string, ObjectLabel>();
  for (const [type, ids] of byType) {
    if (type !== 'DETAILING_REOPEN') continue;
    try {
      for (const [id, label] of await detailingLabels([...new Set(ids)])) {
        labels.set(`${type}:${id}`, label);
      }
    } catch (err) {
      console.error(`[objectLabels] ${type} lookup failed:`, err);
    }
  }
  return labels;
}

/** Key used by both the resolver and its consumers. */
export function labelKey(objectType: string, objectId: string): string {
  return `${objectType}:${objectId}`;
}
