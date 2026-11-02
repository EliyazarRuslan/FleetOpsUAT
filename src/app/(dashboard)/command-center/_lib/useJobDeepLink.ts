'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { TIMED_SLOT_META } from './constants';
import type { DetailingResponse } from './types';

/** Lanes whose rows the table view renders expandable from `expandedId`
 *  without any extra disclosure: the timed slots and Breakdown Jobs. */
const BOARD_LANES = [...TIMED_SLOT_META.map((m) => m.key), 'BREAKDOWN'];

const JOB_ID_RE = /^[\w-]{1,100}$/;

export interface BoardHit {
  id: string;
  jobDate: string;
  timeSlot: string;
}

interface JobDeepLinkInput {
  /** The loaded board for `date`, or undefined while none has landed. */
  detail: DetailingResponse['data'] | undefined;
  /** True while the board for the current date/filters is (re)fetching. */
  isFetching: boolean;
  date: string;
  /** The page's existing cross-day jump (goToGlobalHit). */
  onBoardHit: (hit: BoardHit) => void;
}

function laneOf(detail: DetailingResponse['data'], id: string): string | null {
  for (const lane of BOARD_LANES) {
    if ((detail.slots[lane] ?? []).some((j) => j.id === id)) return lane;
  }
  return null;
}

/**
 * `/command-center?date=…&job=<id>` from the top-bar search. Once the board
 * for that date settles, a job sitting on it is opened through the existing
 * goToGlobalHit path; any other job (completed, cancelled, ready-to-return,
 * a backlog lane, past the window) is returned as `offBoardJobId` for the
 * page to show in an "Opened from search" panel. The `job` param is then
 * removed so a refresh doesn't reopen it.
 */
export function useJobDeepLink({ detail, isFetching, date, onBoardHit }: JobDeepLinkInput) {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  const router = useRouter();
  const raw = searchParams.get('job');
  const jobParam = raw && JOB_ID_RE.test(raw) ? raw : null;
  const [offBoardJobId, setOffBoardJobId] = useState<string | null>(null);
  // The URL update is async, so the effect can run again before `job` is
  // gone; resolve each param once.
  const handledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!jobParam) {
      handledRef.current = null;
      return;
    }
    if (!detail || isFetching || handledRef.current === jobParam) return;
    handledRef.current = jobParam;
    const lane = laneOf(detail, jobParam);
    setOffBoardJobId(lane ? null : jobParam);
    // react-doctor-disable-next-line react-doctor/no-pass-data-to-parent -- not lifting state: a ?job= deep link has no user event to hang off, so once the board for that date settles this hands the hit to the page's existing goToGlobalHit jump, exactly once per param (handledRef)
    if (lane) onBoardHit({ id: jobParam, jobDate: date, timeSlot: lane });
    const next = new URLSearchParams(searchParams.toString());
    next.delete('job');
    const qs = next.toString();
    // react-doctor-disable-next-line react-doctor/nextjs-no-client-side-redirect -- same-route URL cleanup, not a redirect: strips the consumed ?job= param so a refresh doesn't reopen it; it can only run after the client board resolves the job, so a server redirect() can't do it
    router.replace(qs ? `/command-center?${qs}` : '/command-center', { scroll: false });
  }, [jobParam, detail, isFetching, date, onBoardHit, router, searchParams]);

  return { offBoardJobId, dismiss: () => setOffBoardJobId(null) };
}
