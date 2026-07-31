import { NextRequest, NextResponse } from 'next/server';
import { resolveSgDateParam, sgDayRange, fmtIsoDayLabel, sgMinutesOfDay } from '@/lib/sgTime';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';

/** Standard GBCR time windows from the Detailing List */
const TIME_WINDOWS = [
  { id: 'morning', label: '09:30 – 10:00', startHour: 9, startMin: 0, endHour: 10, endMin: 30 },
  { id: 'midday', label: '11:30 – 12:00', startHour: 10, startMin: 30, endHour: 12, endMin: 30 },
  { id: 'afternoon', label: '13:30 – 14:00', startHour: 12, startMin: 30, endHour: 15, endMin: 0 },
  { id: 'late', label: '15:00+', startHour: 15, startMin: 0, endHour: 23, endMin: 59 },
  { id: 'unslotted', label: 'Unscheduled', startHour: -1, startMin: -1, endHour: -1, endMin: -1 },
];

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const dateStr = url.searchParams.get('date');

    // The day window is Singapore's calendar day, not the server's — a
    // UTC-hosted process would otherwise bucket 00:00–08:00 SGT into yesterday.
    const dateIso = resolveSgDateParam(dateStr);
    const { start: dayStart, end: dayEnd } = sgDayRange(dateIso);

    // Get all jobs for the day
    const jobs = await db.job.findMany({
      where: {
        OR: [
          { scheduledStartAt: { gte: dayStart, lt: dayEnd } },
          { scheduledStartAt: null, createdAt: { gte: dayStart, lt: dayEnd } },
        ],
      },
      orderBy: { scheduledStartAt: 'asc' },
      include: {
        sourceVehicle: { select: { vehicleNumber: true, model: true } },
        replacementVehicle: { select: { vehicleNumber: true } },
      },
    });

    // Bucket jobs into time windows
    const slots = TIME_WINDOWS.map((window) => {
      const windowJobs = jobs.filter((j) => {
        if (window.id === 'unslotted') return !j.scheduledStartAt;
        if (!j.scheduledStartAt) return false;
        // Windows are Singapore working hours, so the reading must be too.
        const minutes = sgMinutesOfDay(j.scheduledStartAt);
        const winStart = window.startHour * 60 + window.startMin;
        const winEnd = window.endHour * 60 + window.endMin;
        return minutes >= winStart && minutes < winEnd;
      });

      // Count unique PICs assigned in this window
      const assignedPics = new Set(windowJobs.flatMap((j) => (j.coordinatorName ? [j.coordinatorName] : [])));
      const unassigned = windowJobs.filter((j) => !j.coordinatorName).length;

      return {
        ...window,
        jobs: windowJobs.map((j) => ({
          id: j.id,
          title: j.title,
          jobType: j.jobType,
          status: j.status,
          priority: j.priority,
          time: j.scheduledStartAt
            ? j.scheduledStartAt.toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', hour12: false })
            : null,
          vehicle: j.sourceVehicle?.vehicleNumber ?? null,
          vehicleModel: j.sourceVehicle?.model ?? null,
          replacement: j.replacementVehicle?.vehicleNumber ?? null,
          pic: j.coordinatorName,
          branchCode: j.branchCode,
        })),
        totalJobs: windowJobs.length,
        assignedPics: [...assignedPics],
        unassignedCount: unassigned,
      };
    });

    // Day summary
    const allPics = new Set(jobs.flatMap((j) => (j.coordinatorName ? [j.coordinatorName] : [])));
    const statusCounts: Record<string, number> = {};
    for (const j of jobs) statusCounts[j.status] = (statusCounts[j.status] ?? 0) + 1;

    return NextResponse.json({
      success: true,
      data: {
        date: dateIso,
        dateLabel: fmtIsoDayLabel(dateIso),
        slots,
        summary: {
          totalJobs: jobs.length,
          totalPics: allPics.size,
          pics: Array.from(allPics).toSorted(),
          statusCounts,
        },
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load slots' }, { status: 500 });
  }
}
