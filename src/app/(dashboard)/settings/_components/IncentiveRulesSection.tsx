'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Combobox from '@/components/ui/form/Combobox';
import SubmitHint from '@/components/ui/form/SubmitHint';
import { useMissingFields } from '@/components/ui/form/missingFields';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import { toast } from '@/components/ui/Toast';
import { formatCurrency } from '@/lib/utils';
import { ROLES, humanizeRole } from '../_lib/types';
import { incentiveJobTypeOptions, jobTypeLabel } from '../_lib/incentiveJobTypes';
import { ErrorBanner, TableRowSkeleton } from './skeletons';

/* ------------------------------------------------------------------ *
 * Types
 * ------------------------------------------------------------------ */

interface IncentiveRule {
  id: number | string;
  jobType: string;
  role: string;
  amount: number;
  label?: string | null;
  active: boolean;
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

interface RulePayload {
  jobType: string;
  role: string;
  amount: number;
  label?: string;
  active?: boolean;
}

const RULES_QUERY_KEY = ['incentive-rules'] as const;

/** 'ANY' is a valid role that maps to "Any role" — surfaced first in pickers. */
const ROLE_OPTIONS = [
  { label: 'Any role', value: 'ANY' },
  ...ROLES.map((r) => ({ label: humanizeRole(r), value: r })),
];

function roleLabel(role: string): string {
  if (role.toUpperCase() === 'ANY') return 'Any role';
  return humanizeRole(role);
}

/** Thrown/network errors win; otherwise a `success: false` envelope surfaces its own message. */
function rulesErrorMessage(
  isError: boolean,
  error: unknown,
  data: ApiResponse<IncentiveRule[]> | undefined,
): string | null {
  if (isError) return error instanceof Error ? error.message : 'Failed to load rules';
  if (data && !data.success) return data.error ?? 'Failed to load rules';
  return null;
}

/* ------------------------------------------------------------------ *
 * Section
 * ------------------------------------------------------------------ */

export default function IncentiveRulesSection() {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery<ApiResponse<IncentiveRule[]>>({
    queryKey: RULES_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch('/api/settings/incentive-rules');
      if (!res.ok) throw new Error('Failed to load incentive rules');
      return res.json();
    },
  });

  const upsertRule = useMutation({
    mutationFn: async (payload: RulePayload) => {
      const res = await fetch('/api/settings/incentive-rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to save rule');
      }
      const json: ApiResponse<IncentiveRule[]> = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed to save rule');
      return json;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: RULES_QUERY_KEY });
    },
    onError: (e: unknown) => {
      toast.error(e instanceof Error ? e.message : 'Failed to save rule');
    },
  });

  const rules = data?.data ?? [];
  const errorMsg = rulesErrorMessage(isError, error, data);

  const handleSaveRow = (rule: IncentiveRule, patch: Partial<RulePayload>) => {
    upsertRule.mutate(
      {
        jobType: rule.jobType,
        role: rule.role,
        amount: rule.amount,
        label: rule.label ?? undefined,
        active: rule.active,
        ...patch,
      },
      {
        onSuccess: () => toast.success('Rule updated'),
      },
    );
  };

  const handleAdd = (payload: RulePayload) => {
    upsertRule.mutate(payload, {
      onSuccess: () => {
        toast.success('Rule added');
        setShowAdd(false);
      },
    });
  };

  return (
    <SettingsSection
      eyebrow="Finance"
      title="Incentive Rules"
      description={
        <>
          Define the payout amount per job type and role. Each combination is unique &mdash; saving a
          rule for an existing job type + role updates that rule. Use &ldquo;Any role&rdquo; for a
          payout that applies regardless of role.
        </>
      }
      actions={
        <Button variant="primary" onClick={() => setShowAdd(true)}>
          + Add rule
        </Button>
      }
    >
      {errorMsg && !isLoading && <ErrorBanner message={errorMsg} onRetry={() => refetch()} />}

      {showAdd && (
        <AddRuleDialog
          ruleJobTypes={rules.map((r) => r.jobType)}
          onClose={() => setShowAdd(false)}
          onSubmit={handleAdd}
          pending={upsertRule.isPending}
        />
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div aria-busy="true" aria-label="Loading incentive rules">
            {Array.from({ length: 5 }).map((_, i) => (
              <TableRowSkeleton key={i} cols={5} />
            ))}
          </div>
        </div>
      ) : rules.length === 0 ? (
        <EmptyState
          title="No incentive rules yet"
          description="Use “Add rule” to start paying out incentives by job type and role."
        />
      ) : (
        <RulesList rules={rules} onSave={handleSaveRow} pending={upsertRule.isPending} />
      )}
    </SettingsSection>
  );
}

/* ------------------------------------------------------------------ *
 * Rules list — mobile cards + desktop table
 * ------------------------------------------------------------------ */

function RulesList({
  rules,
  onSave,
  pending,
}: {
  rules: IncentiveRule[];
  onSave: (rule: IncentiveRule, patch: Partial<RulePayload>) => void;
  pending: boolean;
}) {
  return (
    <div className="card overflow-hidden p-0">
      {/* Mobile list (<md) */}
      <ul className="divide-y divide-neutral-100 md:hidden">
        {rules.map((rule) => (
          <li key={String(rule.id)} className="px-4 py-3">
            <RuleMobileRow rule={rule} onSave={onSave} pending={pending} />
          </li>
        ))}
      </ul>

      {/* Desktop / tablet table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-neutral-50/80">
              <th className="label-th px-4 py-3 text-left">Job Type</th>
              <th className="label-th px-4 py-3 text-left">Role</th>
              <th className="label-th px-4 py-3 text-left">Label</th>
              <th className="label-th w-32 px-4 py-3 text-right">Amount</th>
              <th className="label-th w-28 px-4 py-3 text-right">Active</th>
              <th className="label-th w-24 px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {rules.map((rule) => (
              <RuleRow
                key={String(rule.id)}
                rule={rule}
                onSave={onSave}
                pending={pending}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Editable desktop row
 * ------------------------------------------------------------------ */

function RuleRow({
  rule,
  onSave,
  pending,
}: {
  rule: IncentiveRule;
  onSave: (rule: IncentiveRule, patch: Partial<RulePayload>) => void;
  pending: boolean;
}) {
  const [amount, setAmount] = useState(String(rule.amount));
  const [label, setLabel] = useState(rule.label ?? '');

  const parsed = Number(amount);
  const dirty = label !== (rule.label ?? '') || parsed !== rule.amount;
  const validAmount = Number.isFinite(parsed) && parsed >= 0;

  return (
    <tr className="hover:bg-neutral-50/50">
      <td className="px-4 py-2.5">
        <span className="font-semibold text-ink">{jobTypeLabel(rule.jobType)}</span>
        <span className="block font-mono text-xs text-neutral-500">{rule.jobType}</span>
      </td>
      <td className="px-4 py-2.5 text-neutral-700">{roleLabel(rule.role)}</td>
      <td className="px-4 py-2.5">
        <input
          type="text"
          aria-label={`Label for ${jobTypeLabel(rule.jobType)} · ${roleLabel(rule.role)}`}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="—"
          maxLength={120}
          className="h-8 w-full min-w-0 rounded-md border border-neutral-200 px-2.5 text-xs focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        />
      </td>
      <td className="px-4 py-2.5 text-right">
        <div className="flex items-center justify-end gap-1">
          <span className="text-neutral-500">SGD</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            aria-label={`Amount for ${jobTypeLabel(rule.jobType)} · ${roleLabel(rule.role)}`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-8 w-20 rounded-md border border-neutral-200 px-2 text-right font-mono text-xs focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          />
        </div>
      </td>
      <td className="px-4 py-2.5 text-right">
        <ActiveToggle
          active={rule.active}
          disabled={pending}
          label={`${jobTypeLabel(rule.jobType)} · ${roleLabel(rule.role)}`}
          onToggle={() => onSave(rule, { active: !rule.active })}
        />
      </td>
      <td className="px-4 py-2.5 text-right">
        <Button
          variant="ghost"
          size="compact"
          disabled={!dirty || !validAmount || pending}
          loading={pending && dirty}
          onClick={() => onSave(rule, { amount: parsed, label: label.trim() || undefined })}
          aria-label={`Save changes to ${jobTypeLabel(rule.jobType)} · ${roleLabel(rule.role)}`}
        >
          Save
        </Button>
      </td>
    </tr>
  );
}

/* ------------------------------------------------------------------ *
 * Editable mobile row
 * ------------------------------------------------------------------ */

function RuleMobileRow({
  rule,
  onSave,
  pending,
}: {
  rule: IncentiveRule;
  onSave: (rule: IncentiveRule, patch: Partial<RulePayload>) => void;
  pending: boolean;
}) {
  const [amount, setAmount] = useState(String(rule.amount));
  const [label, setLabel] = useState(rule.label ?? '');

  const parsed = Number(amount);
  const dirty = label !== (rule.label ?? '') || parsed !== rule.amount;
  const validAmount = Number.isFinite(parsed) && parsed >= 0;

  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{jobTypeLabel(rule.jobType)}</p>
          <p className="font-mono text-xs text-neutral-500">{rule.jobType}</p>
          <p className="mt-0.5 text-xs text-neutral-500">{roleLabel(rule.role)}</p>
          <p className="text-2xs text-neutral-500">Current: {formatCurrency(rule.amount)}</p>
        </div>
        <ActiveToggle
          active={rule.active}
          disabled={pending}
          label={`${jobTypeLabel(rule.jobType)} · ${roleLabel(rule.role)}`}
          onToggle={() => onSave(rule, { active: !rule.active })}
        />
      </div>
      <div className="mt-2 flex items-end gap-2">
        <label className="flex flex-1 flex-col gap-1">
          <span className="label-th">Label</span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="—"
            maxLength={120}
            className="h-9 w-full rounded-md border border-neutral-200 px-2.5 text-xs focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          />
        </label>
        <label className="flex w-24 flex-col gap-1">
          <span className="label-th">Amount</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-9 w-full rounded-md border border-neutral-200 px-2 text-right font-mono text-xs focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          />
        </label>
        <Button
          variant="primary"
          size="sm"
          disabled={!dirty || !validAmount || pending}
          loading={pending && dirty}
          onClick={() => onSave(rule, { amount: parsed, label: label.trim() || undefined })}
        >
          Save
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Active toggle (aria switch)
 * ------------------------------------------------------------------ */

function ActiveToggle({
  active,
  disabled,
  label,
  onToggle,
}: {
  active: boolean;
  disabled: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={`${active ? 'Deactivate' : 'Activate'} rule ${label}`}
      disabled={disabled}
      onClick={onToggle}
      className="interactive dashboard-touch group/switch inline-flex w-11 shrink-0 items-center rounded-full disabled:cursor-not-allowed"
    >
      <span aria-hidden className={`inline-flex h-6 w-11 items-center rounded-full transition-colors group-disabled/switch:border group-disabled/switch:border-warm-border group-disabled/switch:bg-disabled-bg ${
        active ? 'group-enabled/switch:bg-[var(--color-primary)]' : 'group-enabled/switch:bg-neutral-300'
      }`}>
        <span
          aria-hidden
          className={`inline-block size-4 transform rounded-full ${disabled ? 'bg-disabled-fg shadow-none' : 'bg-[var(--color-white)] shadow'} transition-transform ${
            active ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ *
 * Add-rule form
 * ------------------------------------------------------------------ */

function AddRuleDialog({
  ruleJobTypes,
  onClose,
  onSubmit,
  pending,
}: {
  ruleJobTypes: string[];
  onClose: () => void;
  onSubmit: (payload: RulePayload) => void;
  pending: boolean;
}) {
  const [jobType, setJobType] = useState('');
  const [role, setRole] = useState('ANY');
  const [amount, setAmount] = useState('');
  const [label, setLabel] = useState('');
  const jobTypeOptions = useMemo(() => incentiveJobTypeOptions(ruleJobTypes), [ruleJobTypes]);

  const parsed = Number(amount);
  const missing = useMissingFields([
    { label: 'Job type', value: jobType },
    { label: 'Amount', ok: amount.trim() !== '' && Number.isFinite(parsed) && parsed >= 0 },
  ]);

  const submit = () => {
    if (missing.length > 0) return;
    onSubmit({ jobType, role, amount: parsed, label: label.trim() || undefined, active: true });
  };

  return (
    <Modal
      open
      onClose={pending ? () => {} : onClose}
      size="md"
      title="Add incentive rule"
      description="Saving a job type + role that already has a rule updates that rule."
      dirty={!pending && (jobType !== '' || amount !== '' || label.trim() !== '' || role !== 'ANY')}
      footer={
        <ModalFooter
          primaryLabel="Add rule"
          onPrimary={submit}
          loading={pending}
          disabled={missing.length > 0}
          primaryDescribedBy="add-rule-hint"
          hint={<SubmitHint id="add-rule-hint" missing={missing} />}
        />
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Combobox
          id="rule-job-type"
          label="Job type"
          required
          noun="job types"
          value={jobType}
          onChange={(value) => setJobType(value)}
          options={jobTypeOptions}
          placeholder="Search job types…"
          hint="The job's type code — what the payout matches on."
        />
        <Select label="Role" id="rule-role" value={role} onChange={(e) => setRole(e.target.value)} options={ROLE_OPTIONS} selectSize="md" />
        <Input
          id="rule-amount"
          label="Amount"
          unit="SGD"
          required
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
        />
        <Input id="rule-label" label="Label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Recovery callout" maxLength={120} />
      </div>
    </Modal>
  );
}
