/**
 * Real-user page speed report from the web server's log.
 *
 * /api/vitals writes one `[web-vitals] {...}` line per metric. This reads the
 * log file(s) and prints, per page, the sample count, the 75th percentile and
 * the share rated "poor" — worst pages first. Read-only; no DB access.
 *
 * Run (PM2 keeps stdout in ~/.pm2/logs/<app>-out.log):
 *   npx tsx scripts/web-vitals-summary.ts ~/.pm2/logs/fleetops-web-4010-out.log
 *   npx tsx scripts/web-vitals-summary.ts --min=10 a.log b.log
 *
 * Targets (Google "good"): LCP ≤ 2500 ms, INP ≤ 200 ms, CLS ≤ 0.1,
 * FCP ≤ 1800 ms, TTFB ≤ 800 ms.
 */
import { readFileSync } from 'node:fs';
import { summariseVitals } from '../src/lib/perf/vitalsSummary';

function main(): void {
  const args = process.argv.slice(2);
  const minArg = args.find((a) => a.startsWith('--min='));
  const minSamples = minArg ? Math.max(1, Number(minArg.slice('--min='.length)) || 1) : 1;
  const files = args.filter((a) => !a.startsWith('--'));
  if (files.length === 0) {
    console.error('Usage: npx tsx scripts/web-vitals-summary.ts [--min=N] <log file> [more files]');
    process.exit(1);
  }
  const lines = files.flatMap((f) => readFileSync(f, 'utf8').split(/\r?\n/));
  const rows = summariseVitals(lines, minSamples);
  if (rows.length === 0) {
    console.log('No [web-vitals] lines found.');
    return;
  }
  console.table(
    rows.map((r) => ({
      surface: r.surface,
      page: r.page,
      metric: r.metric,
      samples: r.samples,
      p75: r.metric === 'CLS' ? r.p75.toFixed(3) : `${Math.round(r.p75)} ms`,
      poor: `${r.poorPct}%`,
    })),
  );
}

main();
