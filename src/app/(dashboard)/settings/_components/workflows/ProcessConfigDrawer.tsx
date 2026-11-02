'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge from '@/components/ui/StatusBadge';

import { useSettingsUsers } from '../../_lib/useSettingsUsers';
import { ROLES, humanizeRole } from '../../_lib/types';
import { ErrorBanner, TableRowSkeleton } from '../skeletons';
import {
  type AssigneeType,
  type WorkflowProcess,
  type WorkflowStep,
  useCreateStep,
  useDeleteStep,
  useProcessSteps,
  useUpdateStep,
  useWorkflowGroups,
} from './useWorkflowAdmin';

interface ProcessConfigDrawerProps {
  /** The process being configured, or null when the drawer is closed. */
  process: WorkflowProcess | null;
  onClose: () => void;
}

const selectCls =
  'h-8 w-full min-w-0 rounded-lg border border-neutral-200 bg-surface-raised px-2 text-xs focus-visible:border-ink focus-visible:outline-none';
const inputCls =
  'h-8 w-full min-w-0 rounded-lg border border-neutral-200 bg-surface-raised px-2 text-xs focus-visible:border-ink focus-visible:outline-none';

const ASSIGNEE_TYPES: { value: AssigneeType; label: string }[] = [
  { value: 'PERSON', label: 'Person' },
  { value: 'ROLE', label: 'Role' },
  { value: 'GROUP', label: 'Group' },
];

// Must match the server enum (src/app/api/workflow/admin/.../steps) + DB values.
const STEP_TYPES = ['START', 'APPROVAL', 'TERMINAL'];

/**
 * Per-process configuration drawer. Lists the process's steps in sequence and
 * lets an admin edit each step's assignee (Person / Role / Group), routing
 * targets (on-approve / on-reject step keys), and add or remove steps.
 *
 * Mounted with `key={process.id}` by the parent so it remounts per process —
 * no effect needed to sync local state from props.
 */
export default function ProcessConfigDrawer({ process, onClose }: ProcessConfigDrawerProps) {
  const processId = process?.id ?? null;
  const { data: steps = [], isLoading, isError, refetch } = useProcessSteps(processId);

  return (
    <Dialog
      isOpen={process !== null}
      onClose={onClose}
      variant="drawer-right"
      ariaLabel="Configure workflow process"
      header={
        process && (
          <div className="min-w-0">
            <p className="label-eyebrow">{process.objectType}</p>
            <h3 className="mt-0.5 truncate text-sm font-semibold text-ink">{process.name}</h3>
            <p className="mt-0.5 truncate text-xs text-neutral-500">
              {process.processKey} · rev {process.revision}
            </p>
          </div>
        )
      }
    >
      {process && (
        <div className="space-y-4 px-6 py-4">
          {isError && <ErrorBanner message="Failed to load steps" onRetry={() => refetch()} />}

          {isLoading ? (
            <div className="card overflow-hidden p-0" aria-busy="true" aria-label="Loading steps">
              {Array.from({ length: 3 }).map((_, i) => <TableRowSkeleton key={i} cols={3} />)}
            </div>
          ) : steps.length === 0 ? (
            <EmptyState
              title="No steps configured"
              description="Add the first step below to start defining this workflow."
            />
          ) : (
            <ul className="space-y-3">
              {[...steps]
                .sort((a, b) => a.sequence - b.sequence)
                .map((step) => (
                  <StepEditor
                    key={step.id}
                    processId={process.id}
                    step={step}
                    steps={steps}
                  />
                ))}
            </ul>
          )}

          <AddStepForm processId={process.id} existingSteps={steps} />
        </div>
      )}
    </Dialog>
  );
}

/* ----------------------------------------------------------------- StepEditor */

interface StepEditorProps {
  processId: number;
  step: WorkflowStep;
  steps: WorkflowStep[];
}

/** Resolve the human label for a step's current assignee reference. */
function AssigneeRefField({
  step,
  value,
  onChange,
  disabled,
}: {
  step: WorkflowStep;
  value: string;
  onChange: (next: string) => void;
  disabled: boolean;
}) {
  const { data: usersData } = useSettingsUsers();
  const { data: groups = [] } = useWorkflowGroups();
  const users = usersData?.data ?? [];

  const fieldId = `step-${step.id}-assignee-ref`;

  if (step.assigneeType === 'PERSON') {
    return (
      <select
        id={fieldId}
        aria-label="Assignee person"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={selectCls}
      >
        <option value="">(select person)</option>
        {users.flatMap((u) =>
          u.status === 'active' ? (
            <option key={u.id} value={String(u.id)}>
              {u.full_name?.trim() || u.email}
            </option>
          ) : [],
        )}
      </select>
    );
  }

  if (step.assigneeType === 'ROLE') {
    return (
      <select
        id={fieldId}
        aria-label="Assignee role"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={selectCls}
      >
        <option value="">(select role)</option>
        {ROLES.map((role) => (
          <option key={role} value={role}>
            {humanizeRole(role)}
          </option>
        ))}
      </select>
    );
  }

  if (step.assigneeType === 'GROUP') {
    return (
      <select
        id={fieldId}
        aria-label="Assignee group"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className={selectCls}
      >
        <option value="">(select group)</option>
        {groups.map((g) => (
          <option key={g.id} value={g.groupKey}>
            {g.name} ({g.memberCount})
          </option>
        ))}
      </select>
    );
  }

  return (
    <p className="flex h-8 items-center text-xs text-neutral-400">Pick a type first</p>
  );
}

function StepEditor({ processId, step, steps }: StepEditorProps) {
  const updateStep = useUpdateStep(processId);
  const deleteStep = useDeleteStep(processId);
  const [actionError, setActionError] = useState('');

  // Other steps' keys — routing targets cannot point at the step itself.
  const otherStepKeys = steps
    .filter((s) => s.id !== step.id)
    .sort((a, b) => a.sequence - b.sequence);

  const patch = (changes: Parameters<typeof updateStep.mutate>[0]['patch']) => {
    setActionError('');
    updateStep.mutate(
      { id: step.id, patch: changes },
      {
        onError: (e) =>
          setActionError(e instanceof Error ? e.message : 'Failed to update step'),
      },
    );
  };

  const handleRemove = () => {
    setActionError('');
    deleteStep.mutate(step.id, {
      onError: (e) =>
        setActionError(e instanceof Error ? e.message : 'Failed to remove step'),
    });
  };

  const busy = updateStep.isPending || deleteStep.isPending;

  return (
    <li className="card space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-3xs font-semibold text-neutral-600">
              {step.sequence}
            </span>
            <span className="truncate text-sm font-semibold text-ink">{step.name}</span>
            <StatusBadge tone="info" size="sm">{step.stepType}</StatusBadge>
          </div>
          <p className="mt-1 truncate text-xs text-neutral-500">{step.stepKey}</p>
        </div>
        <button
          type="button"
          onClick={handleRemove}
          disabled={busy}
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-bg)] disabled:opacity-50"
        >
          Remove
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={`step-${step.id}-assignee-type`} className="label-th block mb-1">
            Assignee type
          </label>
          <select
            id={`step-${step.id}-assignee-type`}
            value={step.assigneeType ?? ''}
            onChange={(e) =>
              patch({
                assigneeType: (e.target.value || null) as AssigneeType | null,
                // Reset the ref when the type changes — old refs are meaningless.
                assigneeRef: null,
              })
            }
            disabled={busy}
            className={selectCls}
          >
            <option value="">(none)</option>
            {ASSIGNEE_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>

        <div className="min-w-0">
          <span className="label-th block mb-1">Assignee</span>
          <AssigneeRefField
            step={step}
            value={step.assigneeRef ?? ''}
            onChange={(next) => patch({ assigneeRef: next || null })}
            disabled={busy || !step.assigneeType}
          />
        </div>

        <div className="min-w-0">
          <label htmlFor={`step-${step.id}-approve`} className="label-th block mb-1">
            On approve → step
          </label>
          <select
            id={`step-${step.id}-approve`}
            value={step.onApproveStepKey ?? ''}
            onChange={(e) => patch({ onApproveStepKey: e.target.value || null })}
            disabled={busy}
            className={selectCls}
          >
            <option value="">(end / terminal)</option>
            {otherStepKeys.map((s) => (
              <option key={s.id} value={s.stepKey}>
                {s.sequence}. {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-0">
          <label htmlFor={`step-${step.id}-reject`} className="label-th block mb-1">
            On reject → step
          </label>
          <select
            id={`step-${step.id}-reject`}
            value={step.onRejectStepKey ?? ''}
            onChange={(e) => patch({ onRejectStepKey: e.target.value || null })}
            disabled={busy}
            className={selectCls}
          >
            <option value="">(end / terminal)</option>
            {otherStepKeys.map((s) => (
              <option key={s.id} value={s.stepKey}>
                {s.sequence}. {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <label className="flex items-center gap-2 text-xs text-neutral-600">
        <input
          type="checkbox"
          checked={step.requiresApproval}
          onChange={(e) => patch({ requiresApproval: e.target.checked })}
          disabled={busy}
          className="size-3.5 rounded border-neutral-300 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/20"
        />
        Requires approval
      </label>

      {actionError && <p className="text-xs text-[var(--status-danger-fg)]">{actionError}</p>}
    </li>
  );
}

/* ---------------------------------------------------------------- AddStepForm */

function AddStepForm({
  processId,
  existingSteps,
}: {
  processId: number;
  existingSteps: WorkflowStep[];
}) {
  const createStep = useCreateStep(processId);
  const [open, setOpen] = useState(false);
  const [stepKey, setStepKey] = useState('');
  const [name, setName] = useState('');
  const [stepType, setStepType] = useState('APPROVAL');
  const [actionError, setActionError] = useState('');

  const nextSequence =
    existingSteps.reduce((max, s) => Math.max(max, s.sequence), 0) + 1;

  const reset = () => {
    setStepKey('');
    setName('');
    setStepType('APPROVAL');
    setActionError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const key = stepKey.trim();
    const stepName = name.trim();
    if (!key || !stepName) return;
    setActionError('');
    createStep.mutate(
      { stepKey: key, name: stepName, sequence: nextSequence, stepType },
      {
        onSuccess: () => {
          reset();
          setOpen(false);
        },
        onError: (err) =>
          setActionError(err instanceof Error ? err.message : 'Failed to add step'),
      },
    );
  };

  if (!open) {
    return (
      <Button variant="command" size="sm" onClick={() => setOpen(true)}>
        + Add Step
      </Button>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-3 p-4">
      <p className="text-xs font-semibold text-ink">New step (sequence {nextSequence})</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor="new-step-key" className="label-th block mb-1">Step key</label>
          <input
            id="new-step-key"
            type="text"
            value={stepKey}
            onChange={(e) => setStepKey(e.target.value)}
            placeholder="e.g. cce_review"
            maxLength={100}
            className={inputCls}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor="new-step-name" className="label-th block mb-1">Name</label>
          <input
            id="new-step-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. CCE Review"
            maxLength={120}
            className={inputCls}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor="new-step-type" className="label-th block mb-1">Type</label>
          <select
            id="new-step-type"
            value={stepType}
            onChange={(e) => setStepType(e.target.value)}
            className={selectCls}
          >
            {STEP_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
      </div>
      {actionError && <p className="text-xs text-[var(--status-danger-fg)]">{actionError}</p>}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="command"
          size="sm"
          onClick={() => { reset(); setOpen(false); }}
          disabled={createStep.isPending}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          loading={createStep.isPending}
          disabled={createStep.isPending || !stepKey.trim() || !name.trim()}
        >
          Add Step
        </Button>
      </div>
    </form>
  );
}
