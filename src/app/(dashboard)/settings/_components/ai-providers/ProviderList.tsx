'use client';

import type { ReactNode } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import {
  KeyHint, LastTest, ModelSummary, ProviderActions, ProviderIdentity, ToolsFlag, UsedBy,
  type ProviderActionHandlers,
} from './providerCells';
import type { AiProviderView } from './types';

interface ActionState extends ProviderActionHandlers {
  retestingId: string | null;
  canEdit: boolean;
}

interface ProviderListProps extends ActionState {
  providers: AiProviderView[];
}

interface LayoutProps {
  providers: AiProviderView[];
  actions: ActionState;
}

function Actions({ p, layout, actions }: { p: AiProviderView; layout: 'icon' | 'labelled'; actions: ActionState }) {
  const { retestingId, ...rest } = actions;
  return <ProviderActions p={p} layout={layout} retesting={retestingId === p.id} {...rest} />;
}

type Cell = (p: AiProviderView) => ReactNode;

/*
 * One row per provider, fixed layout, no horizontal scroll and no separate
 * expand column (the probe message folds open inside the Last test cell).
 * The table needs ~42rem; the Settings pane is narrower than that at 1024px
 * (app sidebar + Settings nav) and with the assistant docked, so the switch
 * to stacked cards is a container query on the card, not a viewport breakpoint.
 */
const COLUMNS: { key: string; header: string; width?: string; cell: Cell }[] = [
  { key: 'name', header: 'Name', cell: (p) => <ProviderIdentity p={p} /> },
  { key: 'model', header: 'Model', cell: (p) => <ModelSummary p={p} /> },
  { key: 'key', header: 'Key', width: 'w-16', cell: (p) => <KeyHint p={p} /> },
  { key: 'test', header: 'Last test', width: 'w-28', cell: (p) => <LastTest p={p} /> },
  { key: 'tools', header: 'Tools', width: 'w-16', cell: (p) => <ToolsFlag p={p} /> },
  { key: 'usedBy', header: 'Used by', width: 'w-24', cell: (p) => <UsedBy p={p} /> },
];

function ProviderTable({ providers, actions }: LayoutProps) {
  return (
    <div className="subgrid-panel hidden overflow-hidden rounded-lg border border-warm-border @2xl:block">
      <table aria-label="AI providers" className="w-full table-fixed text-sm">
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c.key} scope="col" className={`label-th px-3 py-3 text-left ${c.width ?? ''}`}>{c.header}</th>
            ))}
            <th scope="col" className="label-th w-28 px-2 py-3 text-left">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-warm-border">
          {providers.map((p) => (
            <tr key={p.id} className="transition-colors hover:bg-muted-bg">
              {COLUMNS.map((c) => (
                <td key={c.key} className="min-w-0 px-3 py-3 align-top text-neutral-700">{c.cell(p)}</td>
              ))}
              <td className="px-2 py-3 align-top"><Actions p={p} layout="icon" actions={actions} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CardField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="label-th">{label}</dt>
      <dd className="mt-1 min-w-0 text-neutral-700">{children}</dd>
    </div>
  );
}

function ProviderCards({ providers, actions }: LayoutProps) {
  return (
    <ul aria-label="AI providers" className="divide-y divide-warm-border rounded-lg border border-warm-border @2xl:hidden">
      {providers.map((p) => (
        <li key={p.id} className="space-y-3 p-4">
          <ProviderIdentity p={p} />
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <CardField label="Model"><ModelSummary p={p} /></CardField>
            <CardField label="Key"><KeyHint p={p} /></CardField>
            <CardField label="Last test"><LastTest p={p} /></CardField>
            <CardField label="Tools"><ToolsFlag p={p} /></CardField>
            <CardField label="Used by"><UsedBy p={p} /></CardField>
          </dl>
          <Actions p={p} layout="labelled" actions={actions} />
        </li>
      ))}
    </ul>
  );
}

export default function ProviderList({ providers, ...actions }: ProviderListProps) {
  if (providers.length === 0) {
    return <EmptyState title="No providers yet" description="Chats use the environment settings." />;
  }
  return (
    <div className="@container">
      <ProviderTable providers={providers} actions={actions} />
      <ProviderCards providers={providers} actions={actions} />
    </div>
  );
}
