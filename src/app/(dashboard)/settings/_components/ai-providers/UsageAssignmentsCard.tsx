'use client';

import Select from '@/components/ui/Select';
import StatusBadge from '@/components/ui/StatusBadge';
import { toast } from '@/components/ui/Toast';
import { SOURCE_LABEL, SOURCE_TONE, sourceState } from './aiProviderTones';
import { USAGE_CAPTION, type AiProviderView, type AiUsage, type AiUsageView } from './types';

const ENV_VALUE = '__env__';

interface UsageAssignmentsCardProps {
  usages: AiUsageView[];
  providers: AiProviderView[];
  assignedIds: Partial<Record<AiUsage, string>>;
  pendingUsage: AiUsage | null;
  onAssign: (usage: AiUsage, providerId: string | null) => void;
}

function ineligibleReason(p: AiProviderView, u: AiUsageView): string | null {
  if (p.lastTestOk !== true) return 'last test failed';
  if (u.requiresTools && !p.supportsTools) return 'no tool calling';
  return null;
}

function UsageRow({ usage, providers, assignedId, pending, onAssign }: {
  usage: AiUsageView;
  providers: AiProviderView[];
  assignedId: string | undefined;
  pending: boolean;
  onAssign: UsageAssignmentsCardProps['onAssign'];
}) {
  const state = sourceState(usage);
  const options = [
    { value: ENV_VALUE, label: 'Environment settings (fallback)' },
    ...providers.map((p) => {
      const reason = ineligibleReason(p, usage);
      return { value: p.id, label: `${p.name} · ${p.displayAlias ?? p.modelId}${reason ? ` — ${reason}` : ''}` };
    }),
  ];

  function change(value: string) {
    if (value === (assignedId ?? ENV_VALUE)) return;
    if (value === ENV_VALUE) return onAssign(usage.usage, null);
    const provider = providers.find((p) => p.id === value);
    const reason = provider ? ineligibleReason(provider, usage) : 'unknown provider';
    if (reason) {
      toast.error(`Cannot assign "${provider?.name ?? value}": ${reason}.`);
      return;
    }
    onAssign(usage.usage, value);
  }

  const current = usage.source === 'admin'
    ? usage.providerName
    : usage.source === 'env' ? `${usage.providerName ?? 'Environment'}${usage.model ? ` · ${usage.model}` : ''}` : null;

  return (
    <li className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] md:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold text-ink">{usage.label}</h4>
          <StatusBadge tone={SOURCE_TONE[state]} size="sm">{SOURCE_LABEL[state]}</StatusBadge>
        </div>
        <p className="mt-0.5 text-xs text-neutral-500">{USAGE_CAPTION[usage.usage]}</p>
        {current && <p className="mt-1 truncate text-xs text-neutral-600">Now: {current}</p>}
        {usage.problem && <p className="mt-1 text-xs text-[var(--status-danger-fg)]">{usage.problem}</p>}
      </div>
      <Select
        aria-label={`Provider for ${usage.label}`}
        value={assignedId ?? ENV_VALUE}
        options={options}
        disabled={pending}
        onChange={(e) => change(e.target.value)}
      />
    </li>
  );
}

/** Which provider serves each chat. Placed first: this is what changes behaviour for users. */
export default function UsageAssignmentsCard({ usages, providers, assignedIds, pendingUsage, onAssign }: UsageAssignmentsCardProps) {
  return (
    <section aria-labelledby="ai-usage-heading" className="card p-6">
      <p className="label-eyebrow">Assignments</p>
      <h3 id="ai-usage-heading" className="mt-0.5 text-base font-semibold text-ink">Who answers each chat</h3>
      <p className="mt-1 text-xs text-neutral-500">
        An assigned provider that cannot be used shows an error to users; it never silently switches to another provider.
      </p>
      <ul className="mt-5 divide-y divide-[var(--color-warm-border)] border-t border-[var(--color-warm-border)] pt-5">
        {usages.map((u) => (
          <UsageRow
            key={u.usage}
            usage={u}
            providers={providers}
            assignedId={assignedIds[u.usage]}
            pending={pendingUsage === u.usage}
            onAssign={onAssign}
          />
        ))}
      </ul>
    </section>
  );
}
