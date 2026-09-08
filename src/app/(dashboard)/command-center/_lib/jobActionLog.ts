/**
 * Best-effort "reasoned action" history write — the row the Job History modal
 * and the planner's cancelled rail read (fc_detailing_job_actions via
 * POST /api/detailing/actions). Never throws and never blocks the action it
 * describes: a failed history write is logged, the job change still goes
 * through (the server enforces the field right on both).
 */
export type JobActionLogKind = 'SCOPE_REMOVED' | 'CCR_REASSIGNED' | 'MARKED_FAILED' | 'JOB_CANCELLED';

export async function logJobAction(
  jobId: string,
  action: JobActionLogKind,
  reason: string,
  detail?: string | null,
): Promise<void> {
  try {
    const res = await fetch('/api/detailing/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId, action, reason, ...(detail ? { detail: detail.slice(0, 400) } : {}) }),
    });
    if (!res.ok) console.error(`[job action] ${action} log failed:`, res.status);
  } catch (err) {
    console.error(`[job action] ${action} log failed:`, err);
  }
}
