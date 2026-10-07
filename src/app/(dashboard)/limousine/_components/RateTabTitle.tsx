'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { RATE_TAB_LABEL_MAX, type RateTabKey } from '@/lib/limousineRates';

export const RATE_TABS_QUERY_KEY = ['limousine-rate-tabs'];

/** A Rates tab's heading — its (shared) name, renamable in place. */
export default function RateTabTitle({ tabKey, label, headingId }: { tabKey: RateTabKey; label: string; headingId: string }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(label);

  const rename = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/limousine/rate-tabs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: tabKey, label: value }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Unable to rename tab');
    },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: RATE_TABS_QUERY_KEY }); setEditing(false); },
  });

  if (!editing) {
    return (
      <div className="mt-1 flex items-center gap-2">
        <h2 id={headingId} className="text-lg font-semibold text-charcoal">{label}</h2>
        <Button type="button" variant="outline" size="sm" onClick={() => { setValue(label); rename.reset(); setEditing(true); }} aria-label={`Rename the ${label} tab`}>Rename</Button>
      </div>
    );
  }
  return (
    <form className="mt-1 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) rename.mutate(); }}>
      <label htmlFor={`${headingId}-input`} className="sr-only">Tab name</label>
      <input id={`${headingId}-input`} autoFocus maxLength={RATE_TAB_LABEL_MAX} value={value} onChange={(e) => { setValue(e.target.value); rename.reset(); }}
        onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); }}
        className="dashboard-control h-9 w-64 max-w-full rounded-lg border border-neutral-200 bg-white px-3 text-lg font-semibold text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal" />
      <Button type="submit" size="sm" disabled={!value.trim() || rename.isPending}>{rename.isPending ? 'Saving...' : 'Save'}</Button>
      <Button type="button" variant="outline" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
      {rename.isError && <p className="w-full text-xs text-[var(--color-danger)]">{rename.error.message}</p>}
    </form>
  );
}
