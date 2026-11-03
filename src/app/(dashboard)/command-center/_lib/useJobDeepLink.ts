'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { findBoardJob } from './findBoardJob';
import type { DetailingResponse } from './types';

const JOB_ID_RE = /^[\w-]{1,100}$/;

export interface BoardHit {
  id: string;
  jobDate: string;
  timeSlot: string;
}

interface JobDeepLinkInput {
  /** Open the job's row and the sections that may hold it (render-time). */
  openJob: (id: string) => void;
  /** Switch to the table view (persisted planner view: an external store). */
  showTable: () => void;
  /** The loaded board for `date`, or undefined while none has landed. */
  detail: DetailingResponse['data'] | undefined;
  /** True while the board for the current date/filters is (re)fetching. */
  isFetching: boolean;
  date: string;
  /** The page's cross-day jump (goToGlobalHit): scrolls to and opens the lane. */
  onBoardHit: (hit: BoardHit) => void;
}

function laneOf(detail: NonNullable<DetailingResponse['data']>, id: string): string | null {
  for (const [lane, jobs] of Object.entries(detail.slots)) {
    if ((jobs ?? []).some((j) => j.id === id)) return lane;
  }
  return null;
}

/**
 * `/command-center?date=…&job=<id>` from the SLA banner and the top-bar search.
 * The row opens straight away (production's render-time adjustment); once the
 * board for that date settles, a job on any board lane is jumped to through
 * goToGlobalHit, and a job that is not on the board (completed, cancelled,
 * past the window) is returned as `offBoardJobId` for the page's "Opened from
 * search" panel. Each param resolves once; the URL is left as is, so a refresh
 * opens the same job again.
 */
export function useJobDeepLink({ openJob, showTable, detail, isFetching, date, onBoardHit }: JobDeepLinkInput) {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  const raw = searchParams.get('job');
  const job = raw && JOB_ID_RE.test(raw) ? raw : null;

  const [seenJob, setSeenJob] = useState<string | null>(null);
  const [offBoardJobId, setOffBoardJobId] = useState<string | null>(null);
  if (job !== seenJob) {
    setSeenJob(job);
    setOffBoardJobId(null);
    if (job) openJob(job);
  }

  const onLinked = useEffectEvent(showTable);
  useEffect(() => {
    if (job) onLinked();
  }, [job]);

  // Resolve each param once against a settled board.
  const resolvedRef = useRef<string | null>(null);
  const onHit = useEffectEvent(onBoardHit);
  useEffect(() => {
    if (!job) {
      resolvedRef.current = null;
      return;
    }
    if (!detail || isFetching || resolvedRef.current === job) return;
    resolvedRef.current = job;
    const lane = findBoardJob(detail, job) ? laneOf(detail, job) : null;
    // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent -- not lifting state: a ?job= deep link has no user event to hang off, so once the board settles this hands the hit to the page's existing jump, once per param
    if (lane) onHit({ id: job, jobDate: date, timeSlot: lane });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the off-board decision needs the fetched board; it runs once per param (resolvedRef)
    else if (!findBoardJob(detail, job)) setOffBoardJobId(job);
  }, [job, detail, isFetching, date]);

  return { offBoardJobId, dismiss: () => setOffBoardJobId(null) };
}
