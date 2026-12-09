'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { RATE_TAB_LABEL_MAX, type RateTabKey } from '@/lib/limousineRates';
import { fetchEnvelope, jsonInit } from '../_lib/limoFetch';
import { RATE_TABS_QUERY_KEY } from '../_lib/queryKeys';
import { focusOnMount } from '../_lib/focusOnMount';


export default function RateTabTitle({ tabKey, label, headingId }: { tabKey: RateTabKey; label: string; headingId: string }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(label);

  const rename = useMutation({
    mutationFn: async () => {
      await fetchEnvelope('/api/limousine/rate-tabs', 'Unable to rename tab', jsonInit('PUT', { key: tabKey, label: value }));
    },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: RATE_TABS_QUERY_KEY }); setEditing(false); },
  });

  if (!editing) {
    return (
      <div className="mt-1 flex items-center gap-2">
        <h2 id={headingId} className="text-lg font-semibold text-ink">{label}</h2>
        <Button type="button" variant="outline" size="sm" onClick={() => { setValue(label); rename.reset(); setEditing(true); }} aria-label={`Rename the ${label} tab`}>Rename</Button>
      </div>
    );
  }
  return (
    <form className="mt-1 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) rename.mutate(); }}>
      <label htmlFor={`${headingId}-input`} className="sr-only">Tab name</label>
      <input id={`${headingId}-input`} ref={focusOnMount} maxLength={RATE_TAB_LABEL_MAX} value={value} onChange={(e) => { setValue(e.target.value); rename.reset(); }}
        onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); }}
        className="dashboard-control h-10 w-64 max-w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 text-lg font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink" />
      <Button type="submit" size="sm" disabled={!value.trim() || rename.isPending}>{rename.isPending ? 'Saving...' : 'Save'}</Button>
      <Button type="button" variant="outline" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
      {rename.isError && <p className="w-full text-xs text-[var(--status-danger-fg)]">{rename.error.message}</p>}
    </form>
  );
}
