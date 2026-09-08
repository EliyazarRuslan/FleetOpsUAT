'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { AssignmentCard, BreakdownCard } from '@/lib/mobile/types';

interface FallbackCase {
  id: string;
  status: string;
  vehiclePlate: string;
  vehicleModel: string;
  customerName: string | null;
  customerPhone: string | null;
  location: string | null;
  incidentType: string | null;
  prefill: Record<string, unknown> | null;
}

/**
 * Resolve the BreakdownCard behind the SRT form for a case id.
 *
 * Primary source is the dispatch-scoped assignments feed. Recovery cases are
 * a shared pool though — any SRT may open the form on any open case — so when
 * the card isn't in the caller's queue, the case itself is fetched directly
 * and shaped into a card so the form still opens prefilled instead of blank.
 */
export function useBreakdownCard(id: string) {
  const { data: assignments, isLoading: loadingAssignment } = useQuery<AssignmentCard[], Error>({
    queryKey: ['mobile-assignments'],
    queryFn: ({ signal }) => mobileApi.get<AssignmentCard[]>('/api/mobile/assignments', signal),
    staleTime: 30_000,
    retry: (count, err) => {
      if (err instanceof MobileApiError && err.status === 401) return false;
      return count < 2;
    },
  });

  const dispatchedCard = useMemo<BreakdownCard | null>(() => {
    const match = assignments?.find((a) => a.id === id);
    return match && match.type === 'BREAKDOWN' ? match : null;
  }, [assignments, id]);

  const needFallback = assignments != null && !dispatchedCard;
  const { data: fallbackCase, isFetched: fallbackFetched } = useQuery<FallbackCase | null>({
    queryKey: ['mobile-recovery-fallback', id],
    queryFn: ({ signal }) => mobileApi.get(`/api/mobile/recoveries/${id}`, signal),
    enabled: needFallback,
    staleTime: 30_000,
    retry: 1,
  });

  const breakdownCard = useMemo<BreakdownCard | null>(() => {
    if (dispatchedCard) return dispatchedCard;
    if (!fallbackCase || fallbackCase.status === 'RESOLVED') return null;
    return {
      type: 'BREAKDOWN',
      category: fallbackCase.incidentType === 'ACCIDENT' ? 'ACCIDENT' : 'BREAKDOWN',
      id: fallbackCase.id,
      vehicleNumber: fallbackCase.vehiclePlate,
      vehicleModel: fallbackCase.vehicleModel,
      status: fallbackCase.status,
      severity: null,
      urgency: null,
      summary: '',
      location: fallbackCase.location,
      customerName: fallbackCase.customerName,
      customerPhone: fallbackCase.customerPhone,
      incidentType: fallbackCase.incidentType,
      towRequired: false,
      reportedAt: '',
      appointmentAt: null,
      jobRef: null,
      prefill: fallbackCase.prefill,
    } as BreakdownCard;
  }, [dispatchedCard, fallbackCase]);

  return { assignments, loadingAssignment, dispatchedCard, breakdownCard, fallbackFetched };
}
