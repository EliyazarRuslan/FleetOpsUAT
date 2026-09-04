'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonBlock } from '@/components/ui/PageSkeleton';
import { toast } from '@/components/ui/Toast';
import type { RosterRate, RosterRateInput } from '@/lib/breakdownRoster/types';
import { todaySg } from '@/lib/sgTime';
import { apiFetch, errorMessage, jsonInit } from '../_lib/api';
import { draftsToInputs, toDrafts, type RateDraft } from '../_lib/rates.helpers';
import { QK_RATES } from '../_lib/rosterTypes';
import { useCrew } from '../_lib/useRosterMonth';
import RatesEditor from './RatesEditor';
import RatesTable from './RatesTable';

interface Props {
  canManage: boolean;
}

interface HeaderProps {
  editing: boolean;
  canManage: boolean;
  saving: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
}

function RatesHeader({ editing, canManage, saving, onEdit, onCancel, onSave }: HeaderProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="max-w-2xl text-sm text-neutral-600">
        Allowance per duty day by slot and day type. The rate in force on each date is the one whose effective range covers it;
        a per-person row overrides the general rate for that person only.
      </p>
      {canManage && !editing && <Button variant="command" size="sm" onClick={onEdit}>Edit rates</Button>}
      {canManage && editing && (
        <div className="flex gap-2">
          <Button variant="command" size="sm" onClick={onCancel} disabled={saving}>Cancel</Button>
          <Button size="sm" onClick={onSave} loading={saving}>Save rate card</Button>
        </div>
      )}
    </div>
  );
}

export default function RatesTab({ canManage }: Props) {
  const queryClient = useQueryClient();
  const crew = useCrew();
  const [today] = useState(() => todaySg());
  const [drafts, setDrafts] = useState<RateDraft[] | null>(null);

  const { data: rates, isLoading, isError, refetch } = useQuery<RosterRate[]>({
    queryKey: [QK_RATES],
    queryFn: () => apiFetch<RosterRate[]>('/api/breakdown-roster/rates'),
  });

  const save = useMutation({
    mutationFn: (inputs: RosterRateInput[]) => apiFetch('/api/breakdown-roster/rates', jsonInit('PUT', { rates: inputs })),
    onSuccess: () => {
      toast.success('Rate card saved');
      queryClient.invalidateQueries({ queryKey: [QK_RATES] });
      setDrafts(null);
    },
    onError: (e: unknown) => toast.error(errorMessage(e, 'Save failed')),
  });

  const onSave = () => {
    if (!drafts) return;
    const conv = draftsToInputs(drafts);
    if (!conv.ok) {
      toast.error(conv.error);
      return;
    }
    save.mutate(conv.inputs);
  };

  if (isError) {
    return <EmptyState tone="error" title="Couldn't load the rate card" action={<Button variant="command" size="sm" onClick={() => refetch()}>Retry</Button>} />;
  }
  if (isLoading || !rates) return <SkeletonBlock className="h-96" />;

  return (
    <div className="space-y-4">
      <RatesHeader
        editing={drafts !== null}
        canManage={canManage}
        saving={save.isPending}
        onEdit={() => setDrafts(toDrafts(rates))}
        onCancel={() => setDrafts(null)}
        onSave={onSave}
      />
      {drafts ? (
        <RatesEditor drafts={drafts} crew={crew} defaultEffectiveFrom={`${today.slice(0, 7)}-01`} onChange={setDrafts} />
      ) : (
        <RatesTable rates={rates} crew={crew} today={today} />
      )}
    </div>
  );
}
