'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import SettingsSection from '@/components/settings/SettingsSection';
import ProviderDialog from './ProviderDialog';
import ProviderList from './ProviderList';
import UsageAssignmentsCard from './UsageAssignmentsCard';
import { useAiProviderMutations, useAiProvidersQuery } from './useAiProviders';
import type { AiProviderView, AiUsage } from './types';

type DialogState = { mode: 'add' } | { mode: 'edit'; provider: AiProviderView } | null;

const PLUS_ICON = (
  <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
  </svg>
);

function assignedIdsOf(providers: AiProviderView[]): Partial<Record<AiUsage, string>> {
  return providers.reduce<Partial<Record<AiUsage, string>>>((acc, p) => {
    for (const u of p.usedBy) acc[u] = p.id;
    return acc;
  }, {});
}

function KeyAlerts({ keyReady, needsRotation }: { keyReady: boolean; needsRotation: boolean }) {
  return (
    <>
      {!keyReady && (
        <ErrorInlineAlert
          tone="warning"
          className="flex w-full"
          message="Set FLEETOPS_AI_SECRETS_KEY on the server and restart to add or edit providers."
        />
      )}
      {needsRotation && (
        <ErrorInlineAlert
          tone="info"
          className="flex w-full"
          message="Some keys were sealed with a previous master key. Run scripts/rotate-ai-provider-keys.ts, then remove FLEETOPS_AI_SECRETS_KEY_PREVIOUS."
        />
      )}
    </>
  );
}

interface ProvidersCardProps {
  providers: AiProviderView[];
  allowedHosts: string[];
  keyReady: boolean;
  retestingId: string | null;
  onAdd: () => void;
  onRetest: (p: AiProviderView) => void;
  onEdit: (p: AiProviderView) => void;
  onDelete: (p: AiProviderView) => void;
}

function ProvidersCard({ providers, allowedHosts, keyReady, retestingId, onAdd, onRetest, onEdit, onDelete }: ProvidersCardProps) {
  return (
    <section aria-labelledby="ai-providers-heading" className="card p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="label-eyebrow">Connections</p>
          <h3 id="ai-providers-heading" className="mt-0.5 text-base font-semibold text-ink">Providers</h3>
          <p className="mt-1 text-xs text-neutral-500">
            Every save runs a short synthetic test. No FleetOps data is sent. Approved hosts: {allowedHosts.join(', ') || 'none'}.
          </p>
        </div>
        <Button
          className="interactive shrink-0"
          icon={PLUS_ICON}
          disabled={!keyReady}
          onClick={onAdd}
        >
          Add provider
        </Button>
      </div>
      <div className="mt-5">
        <ProviderList
          providers={providers}
          retestingId={retestingId}
          canEdit={keyReady}
          onRetest={onRetest}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </div>
    </section>
  );
}

interface LoadStateProps { isLoading: boolean; isError: boolean; error: unknown; onRetry: () => void }

/** A query is never loading and errored at once, so at most one of these shows. */
function LoadState({ isLoading, isError, error, onRetry }: LoadStateProps) {
  if (isLoading) return <p className="text-sm text-neutral-500">Loading AI providers…</p>;
  if (!isError) return null;
  return (
    <ErrorInlineAlert
      message={error instanceof Error ? error.message : 'Failed to load AI providers.'}
      action={<Button size="sm" variant="command" onClick={onRetry}>Retry</Button>}
    />
  );
}

interface DialogHostProps {
  dialog: NonNullable<DialogState>;
  allowedHosts: string[];
  onClose: () => void;
  onSaved: () => void;
}

function ProviderDialogHost({ dialog, allowedHosts, onClose, onSaved }: DialogHostProps) {
  const provider = dialog.mode === 'edit' ? dialog.provider : null;
  return (
    <ProviderDialog
      key={provider?.id ?? 'new'}
      provider={provider}
      allowedHosts={allowedHosts}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}

/** Settings → System → AI Providers (super_admin; API gated by settings:ai-providers). */
export default function AiProvidersSection() {
  const { data, isLoading, isError, error, refetch } = useAiProvidersQuery();
  const { retest, remove, assign, refresh } = useAiProviderMutations();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [toDelete, setToDelete] = useState<AiProviderView | null>(null);

  const keyReady = data?.secretsKeyConfigured ?? false;
  const providers = data?.providers ?? [];
  const needsRotation = providers.some((p) => p.keyNeedsRotation);
  const assignedIds = assignedIdsOf(providers);

  return (
    <SettingsSection
      eyebrow="Integrations"
      title="AI Providers"
      description="Connections used by the assistant's FleetOps and General tabs and by AI Insights. Keys are encrypted at rest and never shown again."
    >
      <LoadState isLoading={isLoading} isError={isError} error={error} onRetry={() => void refetch()} />

      {data && (
        <div className="space-y-4">
          <KeyAlerts keyReady={keyReady} needsRotation={needsRotation} />

          <UsageAssignmentsCard
            usages={data.usages}
            providers={providers}
            assignedIds={assignedIds}
            pendingUsage={assign.isPending ? assign.variables?.usage ?? null : null}
            onAssign={(usage, providerId) => assign.mutate({ usage, providerId })}
          />

          <ProvidersCard
            providers={providers}
            allowedHosts={data.allowedHosts}
            keyReady={keyReady}
            retestingId={retest.isPending ? retest.variables ?? null : null}
            onAdd={() => setDialog({ mode: 'add' })}
            onRetest={(p) => retest.mutate(p.id)}
            onEdit={(p) => setDialog({ mode: 'edit', provider: p })}
            onDelete={(p) => setToDelete(p)}
          />
        </div>
      )}

      {dialog && data && (
        <ProviderDialogHost
          dialog={dialog}
          allowedHosts={data.allowedHosts}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => {
          if (toDelete) remove.mutate(toDelete, { onSettled: () => setToDelete(null) });
        }}
        title={`Delete provider "${toDelete?.name ?? ''}"?`}
        description="This cannot be undone."
        confirmLabel="Delete"
        variant="danger"
        loading={remove.isPending}
      />
    </SettingsSection>
  );
}
