/** Pure helpers that turn a QueuedItem into something a runner can read (Module G — phase 2a). */
import { formatSgd } from '@/lib/mobile/format';
import { PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';
import type { QueuedItem } from './queue';

export interface QueuedItemDescription {
  label: string;
  /** Job / plate / amount — whatever identifies the item to the runner ('' when unknown). */
  target: string;
}

const KIND_LABELS: Record<string, string> = {
  'breakdown-report': 'Breakdown report',
  'detailing-report': 'Detailing report',
  'detailing-report-amend': 'Claim amendment',
  'detailing-save': 'Detailing save',
  'customer-claim': 'Customer claim',
  'mobile-photo': 'Photo',
  'voucher-draft': 'Voucher draft',
  'voucher-sign': 'Voucher signature',
  'voucher-generate': 'Issue voucher',
  'vehicle-condition': 'Vehicle condition',
  'recovery-create': 'New recovery job',
  'job-check-in': 'Check-in',
  'job-start': 'Start job',
  'job-depart': 'Depart',
  'vehicle-reading': 'Dashboard check',
  'accident-create': 'Accident statement',
  'accident-draft': 'Accident statement draft',
  'accident-file': 'Accident photo',
  'accident-sketch': 'Accident sketch',
  'accident-sign': 'Accident statement signature',
  'accident-pdf': 'Accident statement PDF',
  'agreement-sign': 'Agreement signature',
  'agreement-unable': "Agreement — can't sign",
};

/** A queued issue of a pre-open check (template carried on the item, display only). */
const PREOPEN_GENERATE_LABEL = 'Issue Pre-Open Check';

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

function voucherIdFromUrl(url: string): string | null {
  const m = /\/voucher-forms\/(\d+)/.exec(url);
  return m ? m[1] : null;
}

function jobFromUrl(url: string): string | null {
  const m = /\/assignments\/([^/]+)\//.exec(url);
  if (!m) return null;
  // A stored url can carry a malformed percent-encoding (e.g. a stray `%zz`
  // from an odd job id) — decodeURIComponent throws on that, and this runs
  // inside a render useMemo on the sync screen, so a raw throw here would
  // crash the render. Fall back to the raw fragment rather than blow up.
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

function join(parts: Array<string | null>): string {
  return parts.filter((p): p is string => Boolean(p)).join(' · ');
}

function labelFor(item: QueuedItem): string {
  if (item.kind === 'voucher-generate' && item.voucherType === PREOPEN_VOUCHER_TYPE) return PREOPEN_GENERATE_LABEL;
  return KIND_LABELS[item.kind] ?? item.kind;
}

export function describeQueuedItem(item: QueuedItem): QueuedItemDescription {
  const body = (item.body ?? {}) as Record<string, unknown>;
  const label = labelFor(item);
  switch (item.kind) {
    case 'breakdown-report': {
      const job = str(body.assignmentId);
      return { label, target: join([str(body.vehicleNumber), job && `job ${job}`]) };
    }
    case 'detailing-report':
    case 'detailing-save': {
      const job = jobFromUrl(item.url) ?? str(body.dispatchId);
      return { label, target: join([str(body.vehicleNumber), job && `job ${job}`]) };
    }
    case 'customer-claim': {
      const amount = typeof body.amount === 'number' ? formatSgd(body.amount) : null;
      return { label, target: join([str(body.category), amount]) };
    }
    case 'mobile-photo': {
      const fields = (body.fields ?? {}) as Record<string, unknown>;
      const job = str(fields.jobId);
      // Always ends with the capture time (24 h, Singapore local) rather
      // than only falling back to one when nothing else identifies the
      // item — a customer-claim photo carries neither vehicleNumber nor
      // jobId, and its fileName defaults to the same literal 'photo.jpg'
      // for every capture (see photoUpload.ts), so several such photos
      // would otherwise be indistinguishable on the sync screen.
      const time = new Date(item.createdAt).toLocaleTimeString('en-SG', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Singapore',
      });
      const target = join([str(body.fileName), str(fields.vehicleNumber), job && `job ${job}`, time]);
      return { label, target };
    }
    case 'voucher-draft':
    case 'voucher-sign':
    case 'voucher-generate': {
      const id = voucherIdFromUrl(item.url);
      return { label, target: id ? `voucher ${id}` : '' };
    }
    case 'vehicle-condition': {
      const id = voucherIdFromUrl(item.url);
      const section = /\/conditions\/([^/?]+)/.exec(item.url)?.[1] ?? null;
      return { label, target: join([id ? `voucher ${id}` : null, section]) };
    }
    case 'recovery-create': {
      return { label, target: join([str(body.vehicleNumber), str(body.scope)]) };
    }
    case 'vehicle-reading': {
      const job = jobFromUrl(item.url);
      const point = str(body.checkpoint)?.toLowerCase();
      return { label, target: join([point ? `replacement ${point}` : null, job ? `job ${job}` : null]) };
    }
    case 'agreement-sign':
    case 'agreement-unable': {
      // The signer's name is shown; the NRIC never is.
      const job = jobFromUrl(item.url);
      return { label, target: join([str(body.name), job ? `job ${job}` : null]) };
    }
    case 'job-check-in':
    case 'job-start':
    case 'job-depart': {
      // The job id lives in the url (start may also carry a dashboard check).
      const job = jobFromUrl(item.url);
      return { label, target: job ? `job ${job}` : '' };
    }
    default:
      return { label, target: '' };
  }
}

export type QueuedItemState = 'waiting' | 'retrying' | 'failed';

export function queuedItemState(item: QueuedItem): QueuedItemState {
  if (item.failed) return 'failed';
  // A network failure (lastStatus 0) means the device went offline, not that
  // the server rejected anything — that isn't "retrying" in the sense the
  // runner cares about, so it stays "waiting" for connectivity to return.
  if ((item.attempts ?? 0) > 0 && (item.lastStatus ?? 0) !== 0) return 'retrying';
  return 'waiting';
}

/** The assignment-ish ids ONE queued write targets (body ids, photo fields.jobId, url job). */
export function queuedItemJobKeys(item: QueuedItem): string[] {
  const body = (item.body ?? {}) as Record<string, unknown>;
  const keys: string[] = [];
  for (const k of ['assignmentId', 'dispatchId', 'detailingJobId'] as const) {
    const v = str(body[k]);
    if (v) keys.push(v);
  }
  // Queued photos (uploadDetailingPhotos.ts) stash the job id in fields.jobId.
  const fields = (body.fields ?? {}) as Record<string, unknown>;
  const fieldsJobId = str(fields.jobId);
  if (fieldsJobId) keys.push(fieldsJobId);
  const fromUrl = jobFromUrl(item.url);
  if (fromUrl) keys.push(fromUrl);
  return keys;
}

/** Every assignment-ish id a queued write targets — drives the per-job queue state on job cards. */
export function queuedAssignmentKeys(items: QueuedItem[]): Set<string> {
  return new Set(items.flatMap(queuedItemJobKeys));
}
