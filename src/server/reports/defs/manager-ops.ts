// Direct Manager — the board as it stands today, and how the slots are being
// loaded across the range.
import type { ReportDef } from '../types';
import { SLOT_LABELS, slotOrder } from '@/lib/detailingSlots';
import { getEffectiveSlotLimits } from '@/server/detailing/slotCapacity';
import { fmtDate, fmtDateTime, pct, round1, todayIso } from '../range';
import {
  RANGE_BASIS_NOTE,
  assignedDriver,
  ccrNames,
  isCompleted,
  isOutstanding,
  isUnassigned,
  loadJobs,
  scopeLabels,
  statusBucket,
  type JobRow,
} from '../jobs';
import { countBy, groupBy } from '../aggregate';
import { cols } from '../sheets';
import { statChart } from '../viz';

const UNCAPPED = 'Uncapped lane';

function slotLabel(slot: string): string {
  return SLOT_LABELS[slot] ?? slot;
}

export const MANAGER_OPS_REPORTS: ReportDef[] = [
  {
    key: 'todays-jobs-by-status',
    group: 'manager',
    label: "Today's Jobs by Status",
    description: 'Every job on today\'s board grouped by status. Ignores the date range.',
    viz: {
      kpis: [{ label: 'Jobs on Today\'s Board', sheet: 'Jobs', agg: 'count', format: 'int' }],
      charts: [
        { type: 'donut', title: 'Today by Status', sheet: 'By Status', x: 'status', y: 'jobs', format: 'int', limit: 6 },
      ],
      tableSheet: 'Jobs',
    },
    async build() {
      const today = todayIso();
      const jobs = await loadJobs({ from: today, to: today });
      const counts = countBy(jobs, (job) => job.status || '(no status)');

      return {
        sheets: [
          {
            name: 'By Status',
            note: `Today's board only (${fmtDate(today)}) — the page's date range does not apply to this report.`,
            columns: cols(['status', 'Status'], ['jobs', 'Jobs'], ['share', 'Share (%)']),
            rows: [...counts.entries()]
              .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
              .map(([status, count]) => ({ status, jobs: count, share: pct(count, jobs.length) })),
          },
          {
            name: 'Jobs',
            columns: cols(
              ['timeSlot', 'Slot'],
              ['vehicleNumber', 'Vehicle'],
              ['company', 'Company'],
              ['scope', 'Job Scope'],
              ['status', 'Status'],
              ['assignedTo', 'Assigned To'],
              ['ccrs', 'CCRs on Visits'],
            ),
            rows: jobs.map((job) => ({
              timeSlot: slotLabel(job.timeSlot),
              vehicleNumber: job.vehicleNumber,
              company: job.company,
              scope: scopeLabels(job).join(' · '),
              status: job.status,
              assignedTo: assignedDriver(job),
              ccrs: ccrNames(job).join(', '),
            })),
          },
        ],
      };
    },
  },
  {
    key: 'unassigned-jobs',
    group: 'manager',
    label: 'Unassigned Jobs',
    description: 'Open jobs with no pick-up driver and no CCR on any workshop visit.',
    // A work queue: the numbers that matter are the queue depth and its share
    // of open work, both already on the Summary sheet.
    viz: {
      kpis: [
        { label: 'Unassigned', sheet: 'Unassigned', agg: 'count', format: 'int' },
        { label: 'Open Jobs in Range', sheet: 'Summary', agg: 'first', column: 'value', format: 'int' },
      ],
      charts: [statChart('Summary', 'Summary')],
      tableSheet: 'Unassigned',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const unassigned = jobs.filter((job) => isOutstanding(job) && isUnassigned(job));

      return {
        sheets: [
          {
            name: 'Unassigned',
            note: `${RANGE_BASIS_NOTE} Only jobs that are still open (not completed, not cancelled) are listed.`,
            columns: cols(
              ['jobDate', 'Job Date'],
              ['timeSlot', 'Slot'],
              ['vehicleNumber', 'Vehicle'],
              ['company', 'Company'],
              ['scope', 'Job Scope'],
              ['status', 'Status'],
              ['createdAt', 'Created At'],
            ),
            rows: unassigned.map((job) => ({
              jobDate: fmtDate(job.jobDate),
              timeSlot: slotLabel(job.timeSlot),
              vehicleNumber: job.vehicleNumber,
              company: job.company,
              scope: scopeLabels(job).join(' · '),
              status: job.status,
              createdAt: fmtDateTime(job.createdAt),
            })),
          },
          {
            name: 'Summary',
            columns: cols(['metric', 'Metric'], ['value', 'Value']),
            rows: [
              { metric: 'Open jobs in range', value: jobs.filter(isOutstanding).length },
              { metric: 'Unassigned', value: unassigned.length },
              { metric: 'Share of open jobs (%)', value: pct(unassigned.length, jobs.filter(isOutstanding).length) },
            ],
          },
        ],
      };
    },
  },
  {
    key: 'jobs-by-time-slot',
    group: 'manager',
    label: 'Jobs by Time Slot',
    description: 'Volume and completion per planner lane across the range.',
    // Slots are a small ordered set, so a vertical bar in slot order beats a
    // ranked hbar. Completed + still-open stack to the lane's total.
    viz: {
      kpis: [
        { label: 'Jobs', sheet: 'By Slot', agg: 'sum', column: 'jobs', format: 'int' },
        { label: 'Completed', sheet: 'By Slot', agg: 'sum', column: 'completed', format: 'int' },
        { label: 'Still Open', sheet: 'By Slot', agg: 'sum', column: 'open', format: 'int' },
      ],
      charts: [
        { type: 'bar', title: 'Jobs by Slot', sheet: 'By Slot', x: 'slot', y: ['completed', 'open'], format: 'int', stacked: true },
        { type: 'bar', title: 'Completion Rate by Slot', sheet: 'By Slot', x: 'slot', y: 'completionRate', format: 'pct' },
      ],
      tableSheet: 'By Slot',
    },
    async build(range) {
      const jobs = await loadJobs(range);
      const bySlot = groupBy(jobs, (job) => job.timeSlot);

      return {
        sheets: [
          {
            name: 'By Slot',
            note: RANGE_BASIS_NOTE,
            columns: cols(
              ['slot', 'Slot'],
              ['jobs', 'Jobs'],
              ['completed', 'Completed'],
              ['open', 'Still Open'],
              ['completionRate', 'Completion Rate (%)'],
            ),
            rows: [...bySlot.entries()]
              .sort((a, b) => slotOrder(a[0]) - slotOrder(b[0]))
              .map(([slot, slotJobs]) => ({
                slot: slotLabel(slot),
                jobs: slotJobs.length,
                completed: slotJobs.filter(isCompleted).length,
                open: slotJobs.filter(isOutstanding).length,
                completionRate: pct(slotJobs.filter(isCompleted).length, slotJobs.length),
              })),
          },
          {
            name: 'By Slot and Status',
            columns: cols(['slot', 'Slot'], ['bucket', 'Bucket'], ['jobs', 'Jobs']),
            rows: [...bySlot.entries()]
              .sort((a, b) => slotOrder(a[0]) - slotOrder(b[0]))
              .flatMap(([slot, slotJobs]) =>
                (['COMPLETED', 'OUTSTANDING', 'CANCELLED'] as const).map((bucket) => ({
                  slot: slotLabel(slot),
                  bucket,
                  jobs: slotJobs.filter((job: JobRow) => statusBucket(job) === bucket).length,
                })),
              ),
          },
        ],
      };
    },
  },
  {
    key: 'time-slot-utilisation',
    group: 'manager',
    label: 'Time Slot Utilisation',
    description: 'Jobs per slot per day against the planner\'s slot capacity.',
    // Deliberately charts avgPerDay, not avgUtilisation: uncapped lanes render
    // utilisation as the string "Uncapped lane", which is not plottable.
    // Jobs-per-active-day is numeric for every lane.
    viz: {
      kpis: [
        { label: 'Jobs', sheet: 'By Slot', agg: 'sum', column: 'jobs', format: 'int' },
        { label: 'Days over Capacity', sheet: 'By Slot', agg: 'sum', column: 'daysOverCapacity', format: 'int' },
      ],
      charts: [
        { type: 'bar', title: 'Average Jobs per Active Day', sheet: 'By Slot', x: 'slotLabel', y: 'avgPerDay', format: 'int' },
        { type: 'bar', title: 'Jobs by Slot', sheet: 'By Slot', x: 'slotLabel', y: 'jobs', format: 'int' },
      ],
      tableSheet: 'By Day',
    },
    async build(range) {
      // Capacities as Traffic has them today (fc_slot_capacity), not the
      // hardcoded seed — the planner's board guard reads the same values.
      const [jobs, slotLimits] = await Promise.all([loadJobs(range), getEffectiveSlotLimits()]);
      const perDaySlot = countBy(jobs, (job) => `${job.jobDate}|${job.timeSlot}`);

      const daily = [...perDaySlot.entries()]
        .map(([key, count]) => {
          const [day, slot] = key.split('|');
          const capacity = slotLimits[slot];
          return {
            day,
            slot,
            date: fmtDate(day),
            slotLabel: slotLabel(slot),
            jobs: count,
            capacity: capacity ?? UNCAPPED,
            utilisation: capacity ? pct(count, capacity) : UNCAPPED,
            overCapacity: capacity && count > capacity ? count - capacity : 0,
          };
        })
        .sort((a, b) => a.day.localeCompare(b.day) || slotOrder(a.slot) - slotOrder(b.slot));

      const bySlot = [...groupBy(jobs, (job) => job.timeSlot).entries()]
        .sort((a, b) => slotOrder(a[0]) - slotOrder(b[0]))
        .map(([slot, slotJobs]) => {
          const days = new Set(slotJobs.map((job) => job.jobDate)).size;
          const capacity = slotLimits[slot];
          const avgPerDay = days === 0 ? 0 : round1(slotJobs.length / days);
          return {
            slotLabel: slotLabel(slot),
            capacity: capacity ?? UNCAPPED,
            jobs: slotJobs.length,
            activeDays: days,
            avgPerDay,
            avgUtilisation: capacity ? pct(avgPerDay, capacity) : UNCAPPED,
            daysOverCapacity: capacity
              ? [...countBy(slotJobs, (job) => job.jobDate).values()].filter((count) => count > capacity).length
              : 0,
          };
        });

      return {
        sheets: [
          {
            name: 'By Slot',
            note: `Capacity is the planner's own slot limit as Traffic has it set (${Object.entries(slotLimits).map(([slot, cap]) => `${slotLabel(slot)} → ${cap}`).join(', ')}). Untimed lanes (Wait List, Open Rental / Returns, Breakdown) are uncapped, so their utilisation reads "${UNCAPPED}" and only the jobs-per-day average is meaningful. Averages count only days that had at least one job in that lane.`,
            columns: cols(
              ['slotLabel', 'Slot'],
              ['capacity', 'Capacity per Day'],
              ['jobs', 'Jobs'],
              ['activeDays', 'Days with Jobs'],
              ['avgPerDay', 'Average Jobs per Active Day'],
              ['avgUtilisation', 'Average Utilisation (%)'],
              ['daysOverCapacity', 'Days over Capacity'],
            ),
            rows: bySlot,
          },
          {
            name: 'By Day',
            columns: cols(
              ['date', 'Date'],
              ['slotLabel', 'Slot'],
              ['jobs', 'Jobs'],
              ['capacity', 'Capacity'],
              ['utilisation', 'Utilisation (%)'],
              ['overCapacity', 'Jobs over Capacity'],
            ),
            rows: daily.map(({ date, slotLabel: label, jobs: count, capacity, utilisation, overCapacity }) => ({
              date,
              slotLabel: label,
              jobs: count,
              capacity,
              utilisation,
              overCapacity,
            })),
          },
        ],
      };
    },
  },
];
