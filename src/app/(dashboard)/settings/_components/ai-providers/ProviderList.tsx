'use client';

import Button from '@/components/ui/Button';
import ResponsiveTable, { type ResponsiveColumn } from '@/components/ui/ResponsiveTable';
import StatusBadge from '@/components/ui/StatusBadge';
import { TEST_LABEL, TEST_TONE, TOOLS_LABEL, TOOLS_TONE, testState } from './aiProviderTones';
import { PROVIDER_TYPE_LABEL, type AiProviderView, type AiUsage } from './types';

const USAGE_SHORT: Record<AiUsage, string> = { ops_assistant: 'Operations Assistant', insights_chat: 'AI Insights chat' };

const SGT_FORMAT = new Intl.DateTimeFormat('en-SG', {
  timeZone: 'Asia/Singapore', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
});

function formatTested(iso: string | null): string {
  return iso ? SGT_FORMAT.format(new Date(iso)) : '—';
}

interface ProviderListProps {
  providers: AiProviderView[];
  retestingId: string | null;
  canEdit: boolean;
  onRetest: (p: AiProviderView) => void;
  onEdit: (p: AiProviderView) => void;
  onDelete: (p: AiProviderView) => void;
}

function NameCell({ p }: { p: AiProviderView }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-medium text-ink">{p.name}</p>
      {p.displayAlias && <p className="truncate text-2xs text-neutral-500">{p.displayAlias}</p>}
    </div>
  );
}

function TestCell({ p }: { p: AiProviderView }) {
  const state = testState(p);
  return (
    <div className="flex flex-col items-start gap-1">
      <StatusBadge tone={TEST_TONE[state]} size="sm">{TEST_LABEL[state]}</StatusBadge>
      {p.lastTestedAt && (
        <span className="text-2xs text-neutral-500">
          {formatTested(p.lastTestedAt)}{p.lastTestLatencyMs !== null ? ` · ${p.lastTestLatencyMs} ms` : ''}
        </span>
      )}
    </div>
  );
}

function UsedByCell({ p }: { p: AiProviderView }) {
  if (p.usedBy.length === 0) return <span className="text-xs text-neutral-500">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {p.usedBy.map((u) => (
        <StatusBadge key={u} tone="info" size="sm">{USAGE_SHORT[u]}</StatusBadge>
      ))}
    </div>
  );
}

function Actions({ p, retesting, canEdit, onRetest, onEdit, onDelete }: {
  p: AiProviderView;
  retesting: boolean;
  canEdit: boolean;
} & Pick<ProviderListProps, 'onRetest' | 'onEdit' | 'onDelete'>) {
  const assigned = p.usedBy.length > 0;
  const reasonId = `ai-provider-${p.id}-delete-reason`;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button size="sm" variant="command" loading={retesting} onClick={() => onRetest(p)} aria-label={`Retest ${p.name}`}>
        Retest
      </Button>
      <Button size="sm" variant="command" disabled={!canEdit} onClick={() => onEdit(p)} aria-label={`Edit ${p.name}`}>
        Edit
      </Button>
      <Button
        size="sm"
        variant="danger"
        disabled={assigned}
        onClick={() => onDelete(p)}
        aria-label={`Delete ${p.name}`}
        aria-describedby={assigned ? reasonId : undefined}
      >
        Delete
      </Button>
      {assigned && (
        <span id={reasonId} className="sr-only">
          Assigned to {p.usedBy.map((u) => USAGE_SHORT[u]).join(' and ')}. Reassign first.
        </span>
      )}
    </div>
  );
}

export default function ProviderList({ providers, retestingId, canEdit, onRetest, onEdit, onDelete }: ProviderListProps) {
  const actions = (p: AiProviderView) => (
    <Actions p={p} retesting={retestingId === p.id} canEdit={canEdit} onRetest={onRetest} onEdit={onEdit} onDelete={onDelete} />
  );

  const columns: ResponsiveColumn<AiProviderView>[] = [
    { key: 'name', header: 'Name', cell: (p) => <NameCell p={p} /> },
    { key: 'type', header: 'Type', cell: (p) => <span className="text-xs text-neutral-600">{PROVIDER_TYPE_LABEL[p.type]}</span>, hideOnMd: true },
    { key: 'endpoint', header: 'Endpoint', cell: (p) => <span className="font-mono text-xs" title={p.endpoint}>{p.endpointHost}</span> },
    { key: 'model', header: 'Model', cell: (p) => <span className="font-mono text-xs">{p.modelId}</span> },
    {
      key: 'key',
      header: 'Key',
      cell: (p) => (
        <span className="font-mono text-xs" title={p.keyNeedsRotation ? 'Sealed with a previous master key' : undefined}>
          {p.keyHint}{p.keyNeedsRotation ? ' ↻' : ''}
        </span>
      ),
      hideOnMd: true,
    },
    { key: 'test', header: 'Last test', cell: (p) => <TestCell p={p} /> },
    {
      key: 'tools',
      header: 'Tool calling',
      cell: (p) => <StatusBadge tone={TOOLS_TONE[p.supportsTools ? 'yes' : 'no']} size="sm">{TOOLS_LABEL[p.supportsTools ? 'yes' : 'no']}</StatusBadge>,
    },
    { key: 'usedBy', header: 'Used by', cell: (p) => <UsedByCell p={p} />, hideOnMd: true },
    { key: 'actions', header: 'Actions', cell: actions },
  ];

  return (
    <ResponsiveTable
      data={providers}
      columns={columns}
      rowKey={(p) => p.id}
      variant="nested"
      emptyTitle="No providers yet"
      emptyDescription="Chats use the environment settings."
      expandable={{
        content: (p) => (
          <p className="break-words font-mono text-xs text-neutral-600">{p.lastTestMessage ?? 'No test message recorded.'}</p>
        ),
      }}
      mobileCard={(p) => (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <NameCell p={p} />
            <TestCell p={p} />
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            <dt className="label-th">Type</dt><dd className="text-neutral-600">{PROVIDER_TYPE_LABEL[p.type]}</dd>
            <dt className="label-th">Endpoint</dt><dd className="truncate font-mono" title={p.endpoint}>{p.endpointHost}</dd>
            <dt className="label-th">Model</dt><dd className="truncate font-mono">{p.modelId}</dd>
            <dt className="label-th">Key</dt><dd className="font-mono">{p.keyHint}</dd>
            <dt className="label-th">Tools</dt><dd>{TOOLS_LABEL[p.supportsTools ? 'yes' : 'no']}</dd>
          </dl>
          <UsedByCell p={p} />
          {p.lastTestMessage && <p className="break-words font-mono text-2xs text-neutral-500">{p.lastTestMessage}</p>}
          {actions(p)}
        </div>
      )}
    />
  );
}
