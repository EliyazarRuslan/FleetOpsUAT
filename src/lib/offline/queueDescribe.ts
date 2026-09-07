/** Pure helpers that turn a QueuedItem into something a runner can read (Module G — phase 2a). */
import type { QueuedItem } from './queue';

export interface QueuedItemDescription {
  label: string;
  /** Job / plate / amount — whatever identifies the item to the runner ('' when unknown). */
  target: string;
}

const KIND_LABELS: Record<string, string> = {
  'breakdown-report': 'Breakdown report',
  'detailing-report': 'Detailing report',
  'detailing-save': 'Detailing save',
  'customer-claim': 'Customer claim',
  'mobile-photo': 'Photo',
};

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

function jobFromUrl(url: string): string | null {
  const m = /\/assignments\/([^/]+)\//.exec(url);
  return m ? decodeURIComponent(m[1]) : null;
}

function join(parts: Array<string | null>): string {
  return parts.filter((p): p is string => Boolean(p)).join(' · ');
}

export function describeQueuedItem(item: QueuedItem): QueuedItemDescription {
  const body = (item.body ?? {}) as Record<string, unknown>;
  const label = KIND_LABELS[item.kind] ?? item.kind;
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
      const amount = typeof body.amount === 'number' ? `$${body.amount.toFixed(2)}` : null;
      return { label, target: join([str(body.category), amount]) };
    }
    case 'mobile-photo': {
      const fields = (body.fields ?? {}) as Record<string, unknown>;
      return { label, target: join([str(body.fileName), str(fields.vehicleNumber)]) };
    }
    default:
      return { label, target: '' };
  }
}

export type QueuedItemState = 'waiting' | 'retrying' | 'failed';

export function queuedItemState(item: QueuedItem): QueuedItemState {
  if (item.failed) return 'failed';
  if ((item.attempts ?? 0) > 0) return 'retrying';
  return 'waiting';
}

/** Every assignment-ish id a queued write targets — drives the "Pending sync" pill on job cards. */
export function queuedAssignmentKeys(items: QueuedItem[]): Set<string> {
  const keys = new Set<string>();
  for (const item of items) {
    const body = (item.body ?? {}) as Record<string, unknown>;
    for (const k of ['assignmentId', 'dispatchId', 'detailingJobId'] as const) {
      const v = str(body[k]);
      if (v) keys.add(v);
    }
    const fromUrl = jobFromUrl(item.url);
    if (fromUrl) keys.add(fromUrl);
  }
  return keys;
}
