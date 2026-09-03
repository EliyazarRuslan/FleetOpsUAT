'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import { toast } from '@/components/ui/Toast';
import { formatCurrency } from '@/lib/utils';
import { ROLES, humanizeRole } from '../_lib/types';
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
        <Button variant="primary" onClick={() => setShowAdd((v) => !v)}>
          {showAdd ? 'Close' : '+ Add Rule'}
        </Button>
      }
    >
      {errorMsg && !isLoading && <ErrorBanner message={errorMsg} onRetry={() => refetch()} />}

      {showAdd && (
        <AddRuleForm
          onCancel={() => setShowAdd(false)}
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
          description="Add one above to start paying out incentives by job type and role."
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
      <td className="px-4 py-2.5 font-mono font-semibold text-charcoal">{rule.jobType}</td>
      <td className="px-4 py-2.5 text-neutral-700">{roleLabel(rule.role)}</td>
      <td className="px-4 py-2.5">
        <input
          type="text"
          aria-label={`Label for ${rule.jobType} · ${roleLabel(rule.role)}`}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="—"
          maxLength={120}
          className="h-8 w-full min-w-0 rounded-md border border-neutral-200 px-2.5 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
        />
      </td>
      <td className="px-4 py-2.5 text-right">
        <div className="flex items-center justify-end gap-1">
          <span className="text-neutral-400">$</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            aria-label={`Amount for ${rule.jobType} · ${roleLabel(rule.role)}`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-8 w-20 rounded-md border border-neutral-200 px-2 text-right font-mono text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
          />
        </div>
      </td>
      <td className="px-4 py-2.5 text-right">
        <ActiveToggle
          active={rule.active}
          disabled={pending}
          label={`${rule.jobType} · ${roleLabel(rule.role)}`}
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
          aria-label={`Save changes to ${rule.jobType} · ${roleLabel(rule.role)}`}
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
          <p className="font-mono text-sm font-semibold text-charcoal">{rule.jobType}</p>
          <p className="mt-0.5 text-xs text-neutral-500">{roleLabel(rule.role)}</p>
          <p className="text-2xs text-neutral-400">Current: {formatCurrency(rule.amount)}</p>
        </div>
        <ActiveToggle
          active={rule.active}
          disabled={pending}
          label={`${rule.jobType} · ${roleLabel(rule.role)}`}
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
            className="h-9 w-full rounded-md border border-neutral-200 px-2.5 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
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
            className="h-9 w-full rounded-md border border-neutral-200 px-2 text-right font-mono text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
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
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal disabled:cursor-not-allowed disabled:opacity-50 ${
        active ? 'bg-[var(--color-primary)]' : 'bg-neutral-300'
      }`}
    >
      <span
        aria-hidden
        className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${
          active ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

/* ------------------------------------------------------------------ *
 * Add-rule form
 * ------------------------------------------------------------------ */

function AddRuleForm({
  onCancel,
  onSubmit,
  pending,
}: {
  onCancel: () => void;
  onSubmit: (payload: RulePayload) => void;
  pending: boolean;
}) {
  const [jobType, setJobType] = useState('');
  const [role, setRole] = useState('ANY');
  const [amount, setAmount] = useState('');
  const [label, setLabel] = useState('');

  const parsed = Number(amount);
  const valid = jobType.trim().length > 0 && Number.isFinite(parsed) && parsed >= 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onSubmit({
      jobType: jobType.trim(),
      role,
      amount: parsed,
      label: label.trim() || undefined,
      active: true,
    });
  };

  return (
    <form onSubmit={submit} className="card space-y-3 p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1">
          <span className="label-th">Job type</span>
          <input
            ref={(el) => el?.focus()}
            type="text"
            value={jobType}
            onChange={(e) => setJobType(e.target.value)}
            placeholder="e.g. RECOVERY"
            maxLength={60}
            className="h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
          />
        </label>
        <Select
          label="Role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          options={ROLE_OPTIONS}
          selectSize="md"
        />
        <label className="flex flex-col gap-1">
          <span className="label-th">Amount (SGD)</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0.00"
            className="h-9 w-full rounded-lg border border-neutral-200 px-3 text-right font-mono text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-th">Label (optional)</span>
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Recovery callout"
            maxLength={120}
            className="h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
          />
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={!valid || pending} loading={pending}>
          {pending ? 'Saving…' : 'Add rule'}
        </Button>
      </div>
    </form>
  );
}
