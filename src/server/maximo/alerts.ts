// E-mail alerts for the Maximo work-order sync (spec 2026-11-20 §4.4). Plain
// sentences only: plate, workshop, the reason and where to retry. No cost, no
// customer names, no hold-code identifiers. Nothing here throws.
import { getMailerStatus, sendMail } from '@/lib/mailer';
import { HOLD_REASON } from '@/lib/maximo/types';
import { maximoAlertEmails } from './config';
import { loadJobSnapshot } from './jobSnapshot';
import type { LinkRow } from './store';
import type { SyncOutcome } from './syncJob';

export const ALERT_SUBJECT_PREFIX = '[FleetOps] Maximo sync:';
const RETRY_HINT = 'After fixing it, press Settings → Maximo Sync → Retry.';

const MAX_TEXT = 300;
const clip = (v: string): string => (v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}…` : v);

export interface AlertJob { plate: string | null; workshopName: string | null }

export async function sendMaximoAlert(subject: string, lines: readonly string[]): Promise<boolean> {
  const to = maximoAlertEmails();
  if (to.length === 0) return false;
  if (!getMailerStatus().enabled) {
    console.error('[maximo] mailer not configured — Maximo alert e-mail skipped');
    return false;
  }
  try {
    await sendMail({ to: [...to], subject, text: lines.join('\n') });
    return true;
  } catch (e) {
    console.error('[maximo] alert e-mail failed:', e);
    return false;
  }
}

function describeJob(row: LinkRow, job: AlertJob | null | undefined): string {
  if (!job) return `Workshop job ${row.workshopJobId}`;
  const plate = job.plate?.trim() || 'a vehicle with no plate';
  const workshop = job.workshopName?.trim();
  return workshop ? `Vehicle ${plate} at ${workshop}` : `Vehicle ${plate}`;
}

export function alertForOutcome(
  row: LinkRow, outcome: SyncOutcome, job?: AlertJob | null,
): { subject: string; lines: string[] } | null {
  const wo = row.wonum ? ` (work order ${row.wonum})` : '';
  // System-wide, not about this job: in live mode before M2 every job holds with it. The hourly check lists them.
  if (outcome.kind === 'HELD' && outcome.code === 'GATEWAY_NOT_CONFIGURED') return null;
  if (outcome.kind === 'HELD') {
    return {
      subject: `${ALERT_SUBJECT_PREFIX} a work order is on hold`,
      lines: [
        `${describeJob(row, job)}${wo} could not be sent to Maximo and is on hold.`,
        `Reason: ${HOLD_REASON[outcome.code]}`,
        RETRY_HINT,
      ],
    };
  }
  if (outcome.kind === 'FAILED') {
    return {
      subject: `${ALERT_SUBJECT_PREFIX} a work order failed`,
      lines: [
        `${describeJob(row, job)}${wo} could not be sent to Maximo and has stopped trying.`,
        `Reason: ${clip(outcome.message)}`,
        RETRY_HINT,
      ],
    };
  }
  return null;
}

export async function alertOutcome(row: LinkRow, outcome: SyncOutcome): Promise<void> {
  if (!alertForOutcome(row, outcome)) return;
  try {
    let job: AlertJob | null = null;
    try {
      const snap = await loadJobSnapshot(row.workshopJobId);
      if (snap) job = { plate: snap.plate, workshopName: snap.vendorName ?? snap.workshopName };
    } catch (e) {
      console.error('[maximo] could not load job for alert', row.workshopJobId, e);
    }
    const alert = alertForOutcome(row, outcome, job);
    if (alert) await sendMaximoAlert(alert.subject, alert.lines);
  } catch (e) {
    console.error('[maximo] alert failed for job', row.workshopJobId, e);
  }
}
