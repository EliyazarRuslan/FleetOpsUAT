'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';

const KEY = ['settings', 'quotation-links'] as const;

interface LinkSetting {
  legacyLinkEnabled: boolean;
}

async function request(init?: RequestInit): Promise<LinkSetting> {
  const res = await fetch('/api/settings/quotation-links', init);
  type Body = { success?: boolean; data?: LinkSetting; error?: string };
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as Body;
    throw new Error(failed.error ?? 'Failed to load the setting');
  }
  const body = (await res.json().catch(() => ({}))) as Body;
  if (!body.success || !body.data) throw new Error(body.error ?? 'Failed to load the setting');
  return body.data;
}

/**
 * Switch for the legacy login-less quotation link (/q/<token>). Off stops new
 * links being created; links already sent keep working until they expire.
 */
export default function LegacyQuotationLinkSetting() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: () => request() });
  const save = useMutation({
    mutationFn: (legacyLinkEnabled: boolean) =>
      request({ method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ legacyLinkEnabled }) }),
    onSuccess: (data) => queryClient.setQueryData(KEY, data),
  });
  const enabled = save.isPending ? save.variables : query.data?.legacyLinkEnabled;
  const busy = query.isLoading || query.isError || save.isPending;

  return (
    <div className="card mb-4 flex items-start gap-4 p-4">
      <div className="min-w-0 flex-1">
        <p id="legacy-link-label" className={`text-sm font-semibold ${busy ? 'text-disabled-fg' : 'text-ink'}`}>Legacy quotation links</p>
        <p className="mt-0.5 text-xs text-neutral-500">
          Lets staff create a login-free link for a workshop to submit a quote. Switch off once workshops use the vendor
          portal — links already sent keep working until they expire.
        </p>
        {query.isError && <ErrorInlineAlert className="mt-2" message="Could not load this setting" />}
        {save.isError && <ErrorInlineAlert className="mt-2" message={save.error instanceof Error ? save.error.message : 'Could not save'} />}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled === true}
        aria-labelledby="legacy-link-label"
        disabled={busy}
        onClick={() => save.mutate(!(enabled === true))}
        className="interactive dashboard-touch group/switch inline-flex w-11 shrink-0 items-center rounded-full disabled:cursor-not-allowed"
      >
        <span aria-hidden className={`inline-flex h-6 w-11 items-center rounded-full border transition-colors group-disabled/switch:border-warm-border group-disabled/switch:bg-disabled-bg ${
          enabled ? 'group-enabled/switch:border-[var(--color-primary-dark)] group-enabled/switch:bg-[var(--color-primary)]' : 'group-enabled/switch:border-[var(--color-warm-border)] group-enabled/switch:bg-neutral-200'
        }`}>
          <span aria-hidden className={`inline-block size-5 rounded-full ${busy ? 'bg-disabled-fg shadow-none' : 'bg-[var(--color-white)] shadow'} transition-transform ${enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </span>
      </button>
    </div>
  );
}
