'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import { cn } from '@/lib/utils';

import { ErrorBanner, TableRowSkeleton } from '../skeletons';
import ProcessConfigDrawer from './ProcessConfigDrawer';
import {
  type WorkflowProcess,
  useCreateProcess,
  useUpdateProcess,
  useWorkflowProcesses,
} from './useWorkflowAdmin';

const inputCls =
  'mt-1 h-9 w-full min-w-0 rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/20';

/**
 * Workflows settings section — Maximo "Processes" list. Lists every workflow
 * process with enabled/active toggles (PATCH, optimistic) and a Configure
 * action that opens the per-process step drawer. "New Process" posts a fresh
 * process definition.
 */
export default function WorkflowsSection() {
  const { data: processes = [], isLoading, isError, refetch } = useWorkflowProcesses();
  const updateProcess = useUpdateProcess();

  const [configureTarget, setConfigureTarget] = useState<WorkflowProcess | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const toggle = (process: WorkflowProcess, field: 'enabled' | 'active', value: boolean) => {
    updateProcess.mutate({ id: process.id, patch: { [field]: value } });
  };

  return (
    <SettingsSection
      eyebrow="Workflow"
      title="Workflows"
      description={`Define and govern the workflow processes that route work across the Command Center. Toggle a process on or off, or open Configure to edit its steps.${processes.length ? ` · ${processes.length} process${processes.length === 1 ? '' : 'es'}` : ''}`}
      actions={
        <Button variant="primary" onClick={() => setShowCreate(true)}>
          + New Process
        </Button>
      }
    >
      {isError && <ErrorBanner message="Failed to load workflow processes" onRetry={() => refetch()} />}

      {isLoading ? (
        <div className="card overflow-hidden p-0" aria-busy="true" aria-label="Loading processes">
          {Array.from({ length: 4 }).map((_, i) => <TableRowSkeleton key={i} cols={6} />)}
        </div>
      ) : processes.length === 0 ? (
        <EmptyState
          title="No workflow processes yet"
          description="Create your first process to start defining approval and routing flows."
          action={
            <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
              + New Process
            </Button>
          }
        />
      ) : (
        <div className="card overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-neutral-50/80">
                  <th className="px-4 py-3 text-left label-th">Process</th>
                  <th className="px-4 py-3 text-left label-th">Description</th>
                  <th className="px-4 py-3 text-left label-th">Object</th>
                  <th className="px-4 py-3 text-right label-th">Revision</th>
                  <th className="px-4 py-3 text-center label-th">Enabled</th>
                  <th className="px-4 py-3 text-center label-th">Active</th>
                  <th className="px-4 py-3 text-right label-th">Configure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {processes.map((p) => (
                  <tr key={p.id} className="hover:bg-neutral-50/50">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-ink">{p.name}</div>
                      <div className="text-neutral-400">{p.processKey}</div>
                    </td>
                    <td className="px-4 py-2.5 text-neutral-600">{p.description || '—'}</td>
                    <td className="px-4 py-2.5 text-neutral-600">{p.objectType}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-neutral-600">{p.revision}</td>
                    <td className="px-4 py-2.5 text-center">
                      <ToggleSwitch
                        label={`Enable ${p.name}`}
                        checked={p.enabled}
                        disabled={updateProcess.isPending}
                        onChange={(v) => toggle(p, 'enabled', v)}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <ToggleSwitch
                        label={`Activate ${p.name}`}
                        checked={p.active}
                        disabled={updateProcess.isPending}
                        onChange={(v) => toggle(p, 'active', v)}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button
                        variant="command"
                        size="compact"
                        onClick={() => setConfigureTarget(p)}
                      >
                        Configure
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Per-process step drawer — key forces a clean remount per process. */}
      <ProcessConfigDrawer
        key={configureTarget?.id ?? 'none'}
        process={configureTarget}
        onClose={() => setConfigureTarget(null)}
      />

      <CreateProcessModal isOpen={showCreate} onClose={() => setShowCreate(false)} />
    </SettingsSection>
  );
}

/* --------------------------------------------------------------- ToggleSwitch */

interface ToggleSwitchProps {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}

/** Accessible switch — real button with role="switch" + aria-checked. */
function ToggleSwitch({ label, checked, disabled, onChange }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2',
        checked ? 'bg-[var(--color-primary)]' : 'bg-neutral-300',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'inline-block size-4 rounded-full bg-[var(--color-white)] shadow transition-transform',
          checked ? 'translate-x-4' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

/* ----------------------------------------------------------- CreateProcessModal */

function CreateProcessModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const createProcess = useCreateProcess();
  const [processKey, setProcessKey] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [objectType, setObjectType] = useState('');
  const [actionError, setActionError] = useState('');

  const canSubmit =
    processKey.trim().length > 0 &&
    name.trim().length > 0 &&
    objectType.trim().length > 0 &&
    !createProcess.isPending;

  const reset = () => {
    setProcessKey('');
    setName('');
    setDescription('');
    setObjectType('');
    setActionError('');
  };

  const handleClose = () => {
    if (createProcess.isPending) return;
    reset();
    onClose();
  };

  const submit = () => {
    if (!canSubmit) return;
    setActionError('');
    createProcess.mutate(
      {
        processKey: processKey.trim(),
        name: name.trim(),
        description: description.trim() || undefined,
        objectType: objectType.trim(),
      },
      {
        onSuccess: () => {
          reset();
          onClose();
        },
        onError: (e) =>
          setActionError(e instanceof Error ? e.message : 'Failed to create process'),
      },
    );
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={handleClose}
      variant="modal"
      size="sm"
      ariaLabel="New workflow process"
      blockBackdropClose={createProcess.isPending}
      header={<h3 className="text-sm font-semibold text-ink">New Process</h3>}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="command" size="sm" onClick={handleClose} disabled={createProcess.isPending}>
            Cancel
          </Button>
          <Button size="sm" loading={createProcess.isPending} disabled={!canSubmit} onClick={submit}>
            Create
          </Button>
        </div>
      }
    >
      <div className="grid gap-3 px-6 py-4">
        <div className="min-w-0">
          <label htmlFor="proc-key" className="label-th">
            Process key<span aria-hidden className="ml-0.5 font-semibold text-[var(--status-danger-fg)]">*</span>
          </label>
          <input
            id="proc-key"
            type="text"
            value={processKey}
            onChange={(e) => setProcessKey(e.target.value)}
            placeholder="e.g. quotation_approval"
            maxLength={100}
            className={inputCls}
            required
          />
        </div>
        <div className="min-w-0">
          <label htmlFor="proc-name" className="label-th">
            Name<span aria-hidden className="ml-0.5 font-semibold text-[var(--status-danger-fg)]">*</span>
          </label>
          <input
            id="proc-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Quotation Approval"
            maxLength={120}
            className={inputCls}
            required
          />
        </div>
        <div className="min-w-0">
          <label htmlFor="proc-object" className="label-th">
            Object type<span aria-hidden className="ml-0.5 font-semibold text-[var(--status-danger-fg)]">*</span>
          </label>
          <select
            id="proc-object"
            value={objectType}
            onChange={(e) => setObjectType(e.target.value)}
            className={inputCls}
            required
          >
            <option value="" disabled>
              Select an object type…
            </option>
            <option value="QUOTATION">Quotation</option>
            <option value="DETAILING_REOPEN">Detailing reopen</option>
            <option value="USER_REGISTRATION">User registration</option>
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="proc-desc" className="label-th">Description</label>
          <textarea
            id="proc-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            maxLength={500}
            className="mt-1 w-full min-w-0 rounded-lg border border-neutral-200 px-3 py-2 text-xs focus-visible:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/20"
          />
        </div>
        {actionError && <p className="text-xs text-[var(--status-danger-fg)]">{actionError}</p>}
      </div>
    </Dialog>
  );
}
