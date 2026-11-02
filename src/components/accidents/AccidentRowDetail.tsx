'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import {
  claimTypeTone,
  REGISTER_SECTIONS,
  registerOfSection,
  sectionMeta,
  type AccidentAction,
} from '@/lib/accidentCases';
import { displayDate } from '@/components/vehicle-availability/helpers';
import { fmtSgDate } from '@/lib/sgTime';
import { EditArea, EditCell, EditDate } from './AccidentInlineEditors';
import type { AccidentRow, AccidentSave } from './types';

interface AccidentRowDetailProps {
  row: AccidentRow;
  onSave?: AccidentSave;
  /** Runs a lifecycle action immediately (not staged). */
  onAction?: (id: string, action: AccidentAction) => Promise<void>;
  /** Field-level edit grants — omit / always-true when not gating. */
  canEdit?: (field: string) => boolean;
  /** Action grants for the lifecycle buttons — omit / always-true when not gating. */
  canDo?: (action: string) => boolean;
}

/** Lifecycle action → access-catalog action key on the `accidents` module. */
const ACTION_PERMISSION: Record<AccidentAction, string> = {
  REPAIR_DONE: 'mark-repair-done',
  MARK_BILLED: 'mark-billed',
  CLOSE_MX: 'close-mx',
  REOPEN: 'reopen',
};

/** Contextual lifecycle buttons per state — the automation entry points. */
function actionsFor(row: AccidentRow): Array<{ action: AccidentAction; label: string; variant: 'primary' | 'secondary' }> {
  const section = row.section ?? 'Active Backlog';
  if (registerOfSection(section) === 'BACKLOG') {
    if (section === 'REPAIR DONE PENDING FOR BILLING') {
      return [
        { action: 'MARK_BILLED', label: 'Mark Billed → Repair Done', variant: 'primary' },
        { action: 'REOPEN', label: 'Reopen Repair', variant: 'secondary' },
      ];
    }
    return [{ action: 'REPAIR_DONE', label: 'Mark Repair Done', variant: 'primary' }];
  }
  if (section === 'Case done and MX Closed') {
    return [{ action: 'REOPEN', label: 'Reopen Case', variant: 'secondary' }];
  }
  return [
    { action: 'CLOSE_MX', label: 'Close MX', variant: 'primary' },
    { action: 'REOPEN', label: 'Reopen Case', variant: 'secondary' },
  ];
}

const isoDate = (value: string | null) => (value ? displayDate(String(value).slice(0, 10)) : '—');

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="label-section mb-0.5 text-neutral-400">{label}</p>
      <div className="text-xs text-neutral-700">{children}</div>
    </div>
  );
}

export default function AccidentRowDetail({ row, onSave, onAction, canEdit = () => true, canDo = () => true }: AccidentRowDetailProps) {
  const [busy, setBusy] = useState<AccidentAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const section = row.section ?? 'Active Backlog';
  const register = registerOfSection(section);
  const meta = sectionMeta(register, section);
  const sections = REGISTER_SECTIONS[register];

  const runAction = async (action: AccidentAction) => {
    if (!onAction || busy) return;
    setBusy(action);
    setError(null);
    try {
      await onAction(row.id, action);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(null);
    }
  };

  const text = (field: Parameters<AccidentSave>[1], value: string | null) =>
    onSave ? <EditCell row={row} field={field} value={value} onSave={onSave} variant="box" disabled={!canEdit(field)} /> : (value?.trim() || '—');

  const area = (field: Parameters<AccidentSave>[1], value: string | null) =>
    onSave ? <EditArea row={row} field={field} value={value} onSave={onSave} variant="box" disabled={!canEdit(field)} /> : (value?.trim() || '—');

  const date = (field: Parameters<AccidentSave>[1], value: string | null) =>
    onSave ? (
      <EditDate
        row={row}
        field={field}
        value={value ? String(value).slice(0, 10) : null}
        display={isoDate(value)}
        onSave={onSave}
        variant="box"
        disabled={!canEdit(field)}
      />
    ) : (
      isoDate(value)
    );

  return (
    <div className="space-y-4 border-t border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/20 px-4 py-4" onClick={(e) => e.stopPropagation()}>
      {/* Lifecycle actions + band move */}
      <div className="flex flex-wrap items-center gap-2">
        {onAction &&
          actionsFor(row).map(({ action, label, variant }) => {
            const permitted = canDo(ACTION_PERMISSION[action]);
            return (
              <Button
                key={action}
                variant={variant}
                size="sm"
                disabled={busy != null || !permitted}
                title={permitted ? undefined : 'Not permitted for your role'}
                onClick={() => void runAction(action)}
              >
                {busy === action ? 'Working…' : label}
              </Button>
            );
          })}
        {onSave && (
          <label className="ml-auto flex items-center gap-2 text-xs text-neutral-500">
            Group
            <select
              value={section}
              aria-label="Move to group"
              disabled={!canEdit('section')}
              title={!canEdit('section') ? 'Your role has no edit permission for this field' : undefined}
              onChange={(e) => {
                if (e.target.value !== section) onSave(row.id, 'section', e.target.value);
              }}
              className="h-7 max-w-[16rem] rounded-lg border border-neutral-200 bg-surface-raised px-2 text-xs font-medium text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/40 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {!sections.some((s) => s.key === section) && <option value={section}>{section}</option>}
              {sections.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {error && <p className="text-xs font-medium text-[var(--status-danger-fg)]">{error}</p>}

      {/* Lifecycle trail */}
      <div className="flex flex-wrap items-center gap-2 text-2xs text-neutral-500">
        {meta && (
          <StatusBadge tone={meta.tone} size="sm">
            {meta.label}
          </StatusBadge>
        )}
        {/* repairDoneAt/billedAt/mxClosedAt are DATETIME2 instants (not the
            date-only nvarchar columns `isoDate` below is for) — render them
            via their Singapore calendar date, not a raw UTC-string slice. */}
        {row.repairDoneAt && <span>Repair done {fmtSgDate(row.repairDoneAt)}</span>}
        {row.billedAt && <span>· Billed {fmtSgDate(row.billedAt)}</span>}
        {row.mxClosedAt && <span>· MX closed {fmtSgDate(row.mxClosedAt)}</span>}
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
        <Field label="MX Accident No">{text('mxAccidentNo', row.mxAccidentNo)}</Field>
        <Field label="Pitstop Order">{text('orderId', row.orderId)}</Field>
        <Field label="Claim Type">
          {onSave ? (
            text('claimType', row.claimType)
          ) : row.claimType ? (
            <StatusBadge tone={claimTypeTone(row.claimType)} size="sm">{row.claimType}</StatusBadge>
          ) : (
            '—'
          )}
        </Field>
        <Field label="CCE">{text('cce', row.cce)}</Field>
        <Field label="Date of Accident">{text('dateOfAccident', row.dateOfAccident)}</Field>
        <Field label="Reporting Date">{text('reportingDate', row.reportingDate)}</Field>
        <Field label="Workshop">{text('workshop', row.workshop)}</Field>
        <Field label="TP Insurance">{text('tpInsurance', row.tpInsurance)}</Field>
        <Field label="Date in Workshop">{date('dateInWs', row.dateInWs)}</Field>
        <Field label="Est Ready Date">{date('estReadyDate', row.estReadyDate)}</Field>
        <Field label="Date Returned">{date('dateReturn', row.dateReturn)}</Field>
        <Field label="MX Status">{text('mxStatus', row.mxStatus)}</Field>
        <Field label="User / Driver">{text('userDriver', row.userDriver)}</Field>
        <Field label="Customer">{text('customer', row.customer)}</Field>
        <Field label="Sale">{text('sale', row.sale)}</Field>
        <Field label="Vehicle Model">{text('vehicleModel', row.vehicleModel)}</Field>
      </div>

      <div className="grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-2">
        <Field label="Accident Description">{area('description', row.description)}</Field>
        <Field label="Excess / Billing Notes">{area('excessAmount', row.excessAmount)}</Field>
        <Field label="CX Invoice No">{text('cxInvoiceNo', row.cxInvoiceNo)}</Field>
        <Field label="Undertaking / Mutual Settlement">{area('undertakingLetter', row.undertakingLetter)}</Field>
        <Field label="Repair Remarks">{area('repairRemarks', row.repairRemarks)}</Field>
        <Field label="Action to Follow Up">{area('actionFollowUp', row.actionFollowUp)}</Field>
        <Field label="Remarks">{area('remarks', row.remarks)}</Field>
      </div>
    </div>
  );
}
