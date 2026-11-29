import { z } from 'zod';

/**
 * Real-user page speed (Core Web Vitals) — the shape the browser sends to
 * /api/vitals and the server writes to its log. Shared so both sides agree.
 *
 * Privacy: the page path is normalised (ids, uuids, plates → `:id`, query
 * dropped) and nothing identifies the person or device.
 */
/** Prefix of the server log line; the summary script greps for it. */
export const VITALS_LOG_TAG = '[web-vitals]';

export const REPORTED_METRICS =['TTFB', 'FCP', 'LCP', 'CLS', 'INP'] as const;
export type ReportedMetric = (typeof REPORTED_METRICS)[number];

const RATINGS = ['good', 'needs-improvement', 'poor'] as const;
const NET_TYPES = ['slow-2g', '2g', '3g', '4g'] as const;

export const vitalsPayloadSchema = z.strictObject({
  name: z.enum(REPORTED_METRICS),
  // ms for timings (10 min ceiling), unitless score for CLS.
  value: z.number().min(0).max(600_000),
  rating: z.enum(RATINGS),
  navigationType: z
    .string()
    .regex(/^[a-z_-]{1,24}$/)
    .optional(),
  page: z
    .string()
    .max(200)
    .regex(/^\/[A-Za-z0-9/_:.-]*$/),
  net: z.enum(NET_TYPES).optional(),
});

export type VitalsPayload = z.infer<typeof vitalsPayloadSchema>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HAS_DIGIT = /\d/;

/** Route words stay; any segment carrying a digit (ids, plates, refs) or a uuid becomes `:id`. */
export function normalisePagePath(href: string): string {
  const pathOnly = href.split(/[?#]/, 1)[0] || '/';
  const segments = pathOnly
    .split('/')
    .filter(Boolean)
    .map((s) => (UUID.test(s) || HAS_DIGIT.test(s) ? ':id' : s.replace(/[^A-Za-z0-9_.-]/g, '')));
  return `/${segments.join('/')}`.slice(0, 200);
}

export function surfaceOf(page: string): 'mobile' | 'vendor' | 'web' {
  if (page === '/m' || page.startsWith('/m/')) return 'mobile';
  if (page === '/v' || page.startsWith('/v/')) return 'vendor';
  return 'web';
}

interface MetricLike {
  name: string;
  value: number;
  rating: string;
  navigationType?: string;
}

function isReported(name: string): name is ReportedMetric {
  return (REPORTED_METRICS as readonly string[]).includes(name);
}

export function toVitalsPayload(
  metric: MetricLike,
  href: string,
  effectiveType: string | undefined,
): VitalsPayload | null {
  if (!isReported(metric.name)) return null;
  const value = metric.name === 'CLS' ? Math.round(metric.value * 10_000) / 10_000 : Math.round(metric.value);
  const candidate = {
    name: metric.name,
    value,
    rating: metric.rating,
    ...(metric.navigationType ? { navigationType: metric.navigationType } : {}),
    page: normalisePagePath(href),
    ...(effectiveType ? { net: effectiveType } : {}),
  };
  const parsed = vitalsPayloadSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}
