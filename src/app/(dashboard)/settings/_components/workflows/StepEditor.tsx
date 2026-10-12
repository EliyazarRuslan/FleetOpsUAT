'use client';

import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import StatusBadge from '@/components/ui/StatusBadge';
import { useSettingsUsers } from '../../_lib/useSettingsUsers';
import { ROLES, humanizeRole } from '../../_lib/types';
import {
  type AssigneeType,
  type StepPatch,
  type WorkflowStep,
  useWorkflowGroups,
} from './useWorkflowAdmin';

const ASSIGNEE_TYPES: { value: string; label: string }[] = [
  { value: '', label: 'None' },
  { value: 'PERSON', label: 'Person' },
  { value: 'ROLE', label: 'Role' },
  { value: 'GROUP', label: 'Group' },
];

interface StepEditorProps {
  /** The step as it will be saved (saved row + staged edits). */
  step: WorkflowStep;
  steps: WorkflowStep[];
  busy: boolean;
  onStage: (patch: StepPatch) => void;
  onRemove: () => void;
}

/** Person / role / group options for the step's current assignee type. */
function useAssigneeOptions(type: AssigneeType | null, value: string): { value: string; label: string }[] {
  const { data: usersData } = useSettingsUsers();
  const { data: groups = [] } = useWorkflowGroups();
  if (type === 'PERSON') {
    // Service / test logins are not offered, unless already selected.
    return (usersData?.data ?? [])
      .filter((u) => u.status === 'active' && (!u.is_service_account || String(u.id) === value))
      .map((u) => ({ value: String(u.id), label: u.full_name?.trim() || u.email }));
  }
  if (type === 'ROLE') return ROLES.map((role) => ({ value: role, label: humanizeRole(role) }));
  if (type === 'GROUP') return groups.map((g) => ({ value: g.groupKey, label: g.name, count: g.memberCount }));
  return [];
}

function AssigneeRefField({ step, disabled, onChange }: { step: WorkflowStep; disabled: boolean; onChange: (next: string) => void }) {
  const value = step.assigneeRef ?? '';
  const options = useAssigneeOptions(step.assigneeType, value);
  if (!step.assigneeType) {
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="label-th">Assignee</span>
        <p className="flex h-9 items-center text-xs text-neutral-500">Pick an assignee type first</p>
      </div>
    );
  }
  return (
    <Select
      id={`step-${step.id}-assignee-ref`}
      label="Assignee"
      placeholder={`Select ${step.assigneeType.toLowerCase()}…`}
      value={value}
      options={options}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
    />
  );
}

function routeOptions(step: WorkflowStep, steps: WorkflowStep[]) {
  // Routing targets cannot point at the step itself.
  const others = steps.filter((s) => s.id !== step.id).sort((a, b) => a.sequence - b.sequence);
  return [{ value: '', label: 'End (terminal)' }, ...others.map((s) => ({ value: s.stepKey, label: `${s.sequence}. ${s.name}` }))];
}

/** One step card: assignee, routing and the approval flag, staged until Save / Publish. */
export default function StepEditor({ step, steps, busy, onStage, onRemove }: StepEditorProps) {
  const routes = routeOptions(step, steps);
  return (
    <li className="card space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-600">
              {step.sequence}
            </span>
            <span className="break-words text-sm font-semibold text-charcoal">{step.name}</span>
            <StatusBadge tone="info" size="sm">{step.stepType}</StatusBadge>
          </div>
          <p className="mt-1 break-all text-xs text-neutral-500">{step.stepKey}</p>
        </div>
        <Button variant="ghost" size="compact" onClick={onRemove} disabled={busy} aria-label={`Remove step ${step.name}`}>
          Remove
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          id={`step-${step.id}-assignee-type`}
          label="Assignee type"
          value={step.assigneeType ?? ''}
          options={ASSIGNEE_TYPES}
          // Reset the ref when the type changes — old refs are meaningless.
          onChange={(e) => onStage({ assigneeType: (e.target.value || null) as AssigneeType | null, assigneeRef: null })}
          disabled={busy}
        />
        <AssigneeRefField step={step} disabled={busy} onChange={(next) => onStage({ assigneeRef: next || null })} />
        <Select
          id={`step-${step.id}-approve`}
          label="On approve, go to"
          value={step.onApproveStepKey ?? ''}
          options={routes}
          onChange={(e) => onStage({ onApproveStepKey: e.target.value || null })}
          disabled={busy}
        />
        <Select
          id={`step-${step.id}-reject`}
          label="On reject, go to"
          value={step.onRejectStepKey ?? ''}
          options={routes}
          onChange={(e) => onStage({ onRejectStepKey: e.target.value || null })}
          disabled={busy}
        />
      </div>

      <label className="flex items-center gap-2 text-xs text-neutral-600">
        <input
          type="checkbox"
          checked={step.requiresApproval}
          onChange={(e) => onStage({ requiresApproval: e.target.checked })}
          disabled={busy}
          className="size-4 rounded border-neutral-300 text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
        />
        Requires approval
      </label>
    </li>
  );
}
