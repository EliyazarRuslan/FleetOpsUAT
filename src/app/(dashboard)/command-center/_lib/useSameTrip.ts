'use client';

// Same Trip data for the Command Center job detail: this job's trip, the link
// candidates search, and the link / unlink actions. A database without the
// same_trip_id column answers 409 SAME_TRIP_UNAVAILABLE — the card hides.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RetroResult, TripView } from '@/server/sameTrip/office';
import type { LinkCandidate } from '@/server/sameTrip/store';

export type { LinkCandidate, RetroResult, TripView };

export const SAME_TRIP_QUERY_KEY = ['same-trip'] as const;

/** The feature is off for this database (column not added yet), or not allowed. */
export const SAME_TRIP_UNAVAILABLE = 'unavailable' as const;

export type SameTripState = TripView | typeof SAME_TRIP_UNAVAILABLE;

interface Envelope<T> { success?: boolean; data?: T; error?: string; code?: string }

const tripUrl = (jobId: string) => `/api/detailing/${encodeURIComponent(jobId)}/same-trip`;

async function readJson<T>(res: Response): Promise<Envelope<T>> {
  return (await res.json().catch(() => ({}))) as Envelope<T>;
}

async function fetchTrip(jobId: string): Promise<SameTripState> {
  const res = await fetch(tripUrl(jobId));
  if (res.status === 403) return SAME_TRIP_UNAVAILABLE;
  const json = await readJson<TripView>(res);
  if (res.status === 409 && json.code === 'SAME_TRIP_UNAVAILABLE') return SAME_TRIP_UNAVAILABLE;
  if (!res.ok || !json.data || !Array.isArray(json.data.members)) throw new Error(json.error || 'Could not load the same trip.');
  return json.data;
}

/** One job's trip. Shared by the Same trip card and the claim card's "$0" note. */
export function useJobSameTrip(jobId: string) {
  return useQuery({
    queryKey: [...SAME_TRIP_QUERY_KEY, jobId],
    queryFn: () => fetchTrip(jobId),
    retry: false,
    staleTime: 15_000,
  });
}

/** Jobs that could join this one's trip, matched on plate. */
export function useSameTripCandidates(jobId: string, term: string) {
  const q = term.trim();
  return useQuery({
    queryKey: [...SAME_TRIP_QUERY_KEY, jobId, 'candidates', q],
    queryFn: async (): Promise<LinkCandidate[]> => {
      const res = await fetch(`${tripUrl(jobId)}/candidates?q=${encodeURIComponent(q)}`);
      const json = await readJson<LinkCandidate[]>(res);
      if (!res.ok) throw new Error(json.error || 'Could not search jobs.');
      return Array.isArray(json.data) ? json.data : [];
    },
    enabled: q.length >= 2,
    retry: false,
    staleTime: 10_000,
  });
}

export interface LinkResult { trip: TripView; retro: RetroResult }

/** Link this job to `otherJobId`'s trip; refreshes the trip, the claim card and the board. */
export function useLinkSameTrip(jobId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (otherJobId: string): Promise<LinkResult> => {
      const res = await fetch(tripUrl(jobId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otherJobId }),
      });
      const json = await readJson<LinkResult>(res);
      if (!res.ok || !json.data) throw new Error(json.error || 'Could not link the jobs.');
      return json.data;
    },
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: SAME_TRIP_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: ['job-claims'] }),
      queryClient.invalidateQueries({ queryKey: ['detailing'] }),
    ]),
  });
}

/** Unlink `memberJobId` (this job, or another member of its trip). */
export function useUnlinkSameTrip() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (memberJobId: string): Promise<void> => {
      const res = await fetch(tripUrl(memberJobId), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const json = await readJson<unknown>(res);
        throw new Error(json.error || 'Could not unlink the job.');
      }
    },
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: SAME_TRIP_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: ['job-claims'] }),
      queryClient.invalidateQueries({ queryKey: ['detailing'] }),
    ]),
  });
}
