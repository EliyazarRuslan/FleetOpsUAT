'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import StatusBadge from '@/components/ui/StatusBadge';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/textarea';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { fmtCount } from '@/lib/format/number';

import { ErrorBanner, TableRowSkeleton } from '../skeletons';
import ProcessConfigDrawer from './ProcessConfigDrawer';
import { useCreateProcess, useWorkflowProcesses } from './useWorkflowAdmin';
import { PROCESS_STATE_LABEL, processState } from './workflowState';

const OBJECT_TYPES = [
  { value: 'QUOTATION', label: 'Quotation' },
  { value: 'DETAILING_REOPEN', label: 'Detailing reopen' },
  { value: 'USER_REGISTRATION', label: 'User registration' },
];

/**
 * Workflows settings section — Maximo "Processes" list. Lists every workflow
 * process with enabled/active toggles (PATCH, optimistic) and a Configure
 * action that opens the per-process step drawer. "New Process" posts a fresh
 * process definition.
 */
export default function WorkflowsSection() {
  const { data: processes = [], isLoading, isError, refetch } = useWorkflowProcesses();

  // Keep only the id, so the drawer always sees the live row (state changes
  // after Publish land in the list cache).
  const [configureId, setConfigureId] = useState<number | null>(null);
  const configureTarget = processes.find((p) => p.id === configureId) ?? null;
  const [showCreate, setShowCreate] = useState(false);

  return (
    <SettingsSection
      eyebrow="Workflow"
      title="Workflows"
      description={`Define and govern the workflow processes that route work across the Command Center. Open Configure to edit steps and switch a process between Draft and Active, then Save or Publish.${processes.length ? ` · ${fmtCount(processes.length, 'process', 'processes')}` : ''}`}
      actions={
        <Button variant="primary" onClick={() => setShowCreate(true)}>
          + New process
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
              + New process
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
                  <th className="px-4 py-3 text-left label-th">State</th>
                  <th className="px-4 py-3 text-right label-th">Configure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {processes.map((p) => (
                  <tr key={p.id} className="hover:bg-neutral-50/50">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-charcoal">{p.name}</div>
                      <div className="text-neutral-400">{p.processKey}</div>
                    </td>
                    <td className="px-4 py-2.5 text-neutral-600">{p.description || '—'}</td>
                    <td className="px-4 py-2.5 text-neutral-600">{p.objectType}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-neutral-600">{p.revision}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge tone={processState(p) === 'ACTIVE' ? 'success' : 'neutral'} size="sm">
                        {PROCESS_STATE_LABEL[processState(p)]}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Button
                        variant="command"
                        size="compact"
                        onClick={() => setConfigureId(p.id)}
                        aria-label={`Configure ${p.name}`}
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
        key={configureId ?? 'none'}
        process={configureTarget}
        onClose={() => setConfigureId(null)}
      />

      <CreateProcessModal isOpen={showCreate} onClose={() => setShowCreate(false)} />
    </SettingsSection>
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
  const hasInput = [processKey, name, description, objectType].some((v) => v.trim().length > 0);
  const missing = [
    ...(processKey.trim() ? [] : ['Process key']),
    ...(name.trim() ? [] : ['Name']),
    ...(objectType ? [] : ['Object type']),
  ];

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
        // New processes start as Draft; they go live from the drawer's Publish.
        enabled: true,
        active: false,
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
    <Modal
      open={isOpen}
      onClose={handleClose}
      size="sm"
      title="Add workflow process"
      dirty={!createProcess.isPending && hasInput}
      footer={
        <ModalFooter
          primaryLabel="Create draft"
          onPrimary={submit}
          loading={createProcess.isPending}
          disabled={!canSubmit}
          hint={<SubmitHint missing={missing} />}
        />
      }
    >
      <div className="grid gap-3">
        <Input id="proc-key" label="Process key" required value={processKey} onChange={(e) => setProcessKey(e.target.value)} placeholder="e.g. quotation_approval" maxLength={100} />
        <Input id="proc-name" label="Name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Quotation approval" maxLength={120} />
        <Select id="proc-object" label="Object type" required placeholder="Select an object type…" value={objectType} options={OBJECT_TYPES} onChange={(e) => setObjectType(e.target.value)} />
        <Textarea id="proc-desc" label="Description" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={500} />
        <p className="text-xs text-neutral-500">New processes start as Draft. Add steps, then Publish from Configure.</p>
        {actionError && <ErrorInlineAlert message={actionError} />}
      </div>
    </Modal>
  );
}
