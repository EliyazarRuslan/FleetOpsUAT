import { VITALS_LOG_TAG, vitalsPayloadSchema, type ReportedMetric } from './vitalsPayload';

/**
 * Turn `[web-vitals] {...}` server log lines into a per-page table:
 * how many samples, the 75th percentile (the figure Core Web Vitals are
 * judged on) and the share rated "poor". Lines that are not vitals, or do
 * not validate, are skipped.
 */
export interface VitalsRow {
  surface: string;
  page: string;
  metric: ReportedMetric;
  samples: number;
  p75: number;
  poorPct: number;
}

interface Sample {
  surface: string;
  page: string;
  name: ReportedMetric;
  value: number;
  poor: boolean;
}

function parseLine(line: string): Sample | null {
  const at = line.indexOf(VITALS_LOG_TAG);
  if (at < 0) return null;
  let json: unknown;
  try {
    json = JSON.parse(line.slice(at + VITALS_LOG_TAG.length).trim());
  } catch {
    return null;
  }
  if (!json || typeof json !== 'object') return null;
  const record = json as Record<string, unknown>;
  const surface = record.surface;
  // The log line adds `at` and `surface` around the validated payload.
  const payload = Object.fromEntries(Object.entries(record).filter(([k]) => k !== 'at' && k !== 'surface'));
  const parsed = vitalsPayloadSchema.safeParse(payload);
  if (!parsed.success) return null;
  return {
    surface: typeof surface === 'string' ? surface : 'web',
    page: parsed.data.page,
    name: parsed.data.name,
    value: parsed.data.value,
    poor: parsed.data.rating === 'poor',
  };
}

/** Nearest-rank percentile on a sorted copy. */
function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1];
}

export function summariseVitals(lines: Iterable<string>, minSamples = 1): VitalsRow[] {
  const groups = new Map<string, Sample[]>();
  for (const line of lines) {
    const s = parseLine(line);
    if (!s) continue;
    const key = `${s.surface}\t${s.page}\t${s.name}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const rows: VitalsRow[] = [];
  for (const samples of groups.values()) {
    if (samples.length < minSamples) continue;
    const first = samples[0];
    rows.push({
      surface: first.surface,
      page: first.page,
      metric: first.name,
      samples: samples.length,
      p75: percentile(
        samples.map((s) => s.value),
        75,
      ),
      poorPct: Math.round((samples.filter((s) => s.poor).length / samples.length) * 100),
    });
  }
  return rows.sort((a, b) => b.poorPct - a.poorPct || b.samples - a.samples);
}
