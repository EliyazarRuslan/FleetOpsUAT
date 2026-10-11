'use client';

import { useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import { RowActions, type RowAction } from '@/components/ui/table';
import { claimTypeTone, registerOfSection, sectionMeta, type AccidentAction } from '@/lib/accidentCases';
import { fmtDate } from '@/lib/format/date';
import { sectionLabel, sectionOptions } from './accidentLabels';
import { EditArea, EditCell, EditDate } from './AccidentInlineEditors';
import type { AccidentRow, AccidentSave } from './types';

export interface AccidentRowDetailProps {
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
function actionsFor(row: AccidentRow): Array<{ action: AccidentAction; label: string }> {
  const section = row.section ?? 'Active Backlog';
  if (registerOfSection(section) === 'BACKLOG') {
    if (section === 'REPAIR DONE PENDING FOR BILLING') {
      return [
        { action: 'MARK_BILLED', label: 'Mark billed → repair done' },
        { action: 'REOPEN', label: 'Reopen repair' },
      ];
    }
    return [{ action: 'REPAIR_DONE', label: 'Mark repair done' }];
  }
  if (section === 'Case done and MX Closed') {
    return [{ action: 'REOPEN', label: 'Reopen case' }];
  }
  return [
    { action: 'CLOSE_MX', label: 'Close MX' },
    { action: 'REOPEN', label: 'Reopen case' },
  ];
}

const isoDate = (value: string | null) => (value ? fmtDate(String(value).slice(0, 10), '—') : '—');

const NO_PERMISSION = 'Not permitted for your role';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-0.5 text-xs text-neutral-500">{label}</p>
      <div className="text-xs text-neutral-700">{children}</div>
    </div>
  );
}

/** Lifecycle actions run immediately (they move the case between groups). */
function useLifecycleActions(row: AccidentRow, onAction: AccidentRowDetailProps['onAction'], canDo: (action: string) => boolean) {
  const [busy, setBusy] = useState<AccidentAction | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const actions: RowAction[] = onAction
    ? actionsFor(row).map(({ action, label }) => {
        const permitted = canDo(ACTION_PERMISSION[action]);
        return {
          label: busy === action ? 'Working…' : label,
          disabled: busy != null || !permitted,
          ariaLabel: permitted ? `${label} for ${row.vehicleNo}` : `${label} — ${NO_PERMISSION.toLowerCase()}`,
          onClick: () => void runAction(action),
        };
      })
    : [];
  return { actions, error };
}

function GroupSelect({ row, section, onSave, editable }: { row: AccidentRow; section: string; onSave: AccidentSave; editable: boolean }) {
  const options = sectionOptions(registerOfSection(section));
  return (
    <label className="ml-auto flex items-center gap-2 text-xs text-neutral-500">
      Group
      <select
        value={section}
        aria-label="Move to group"
        disabled={!editable}
        title={editable ? undefined : 'Your role has no edit permission for this field'}
        onChange={(e) => {
          if (e.target.value !== section) onSave(row.id, 'section', e.target.value);
        }}
        className="h-7 max-w-[16rem] rounded-lg border border-neutral-200 bg-white px-2 text-xs font-medium text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {!options.some((o) => o.value === section) && <option value={section}>{sectionLabel(section)}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Current group badge plus the dates the case passed each lifecycle step. */
function LifecycleTrail({ row, section }: { row: AccidentRow; section: string }) {
  const meta = sectionMeta(registerOfSection(section), section);
  // repairDoneAt/billedAt/mxClosedAt are DATETIME2 instants — fmtDate renders
  // their Singapore calendar date, not a raw UTC-string slice.
  const steps = [
    row.repairDoneAt ? `Repair done ${fmtDate(row.repairDoneAt)}` : null,
    row.billedAt ? `Billed ${fmtDate(row.billedAt)}` : null,
    row.mxClosedAt ? `MX closed ${fmtDate(row.mxClosedAt)}` : null,
  ].filter(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
      {meta && (
        <StatusBadge tone={meta.tone} size="sm">
          {sectionLabel(meta.key)}
        </StatusBadge>
      )}
      {steps.length > 0 && <span>{steps.join(' · ')}</span>}
    </div>
  );
}

function ClaimTypeField({ row, renderText }: { row: AccidentRow; renderText: (() => React.ReactNode) | null }) {
  if (renderText) return <>{renderText()}</>;
  if (!row.claimType) return <>—</>;
  return <StatusBadge tone={claimTypeTone(row.claimType)} size="sm">{row.claimType}</StatusBadge>;
}

export default function AccidentRowDetail({ row, onSave, onAction, canEdit = () => true, canDo = () => true }: AccidentRowDetailProps) {
  const section = row.section ?? 'Active Backlog';
  const { actions, error } = useLifecycleActions(row, onAction, canDo);
  const [primary, ...more] = actions;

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
    <div className="space-y-4 border-t border-amber-100 bg-amber-50/20 px-4 py-4" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-2">
        {primary && <RowActions primary={primary} items={more} ariaLabel={`More actions for ${row.vehicleNo}`} />}
        {onSave && <GroupSelect row={row} section={section} onSave={onSave} editable={canEdit('section')} />}
      </div>
      {error && <p className="text-xs font-medium text-[var(--color-danger)]">{error}</p>}

      <LifecycleTrail row={row} section={section} />

      <div className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
        <Field label="MX accident no">{text('mxAccidentNo', row.mxAccidentNo)}</Field>
        <Field label="Pitstop order">{text('orderId', row.orderId)}</Field>
        <Field label="Claim type">
          <ClaimTypeField row={row} renderText={onSave ? () => text('claimType', row.claimType) : null} />
        </Field>
        <Field label="CCE">{text('cce', row.cce)}</Field>
        <Field label="Date of accident">{text('dateOfAccident', row.dateOfAccident)}</Field>
        <Field label="Reporting date">{text('reportingDate', row.reportingDate)}</Field>
        <Field label="Workshop">{text('workshop', row.workshop)}</Field>
        <Field label="TP insurance">{text('tpInsurance', row.tpInsurance)}</Field>
        <Field label="Date in workshop">{date('dateInWs', row.dateInWs)}</Field>
        <Field label="Est. ready date">{date('estReadyDate', row.estReadyDate)}</Field>
        <Field label="Date returned">{date('dateReturn', row.dateReturn)}</Field>
        <Field label="MX status">{text('mxStatus', row.mxStatus)}</Field>
        <Field label="User / driver">{text('userDriver', row.userDriver)}</Field>
        <Field label="Customer">{text('customer', row.customer)}</Field>
        <Field label="Sale">{text('sale', row.sale)}</Field>
        <Field label="Vehicle model">{text('vehicleModel', row.vehicleModel)}</Field>
      </div>

      <div className="grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-2">
        <Field label="Accident description">{area('description', row.description)}</Field>
        <Field label="Excess / billing notes">{area('excessAmount', row.excessAmount)}</Field>
        <Field label="CX invoice no">{text('cxInvoiceNo', row.cxInvoiceNo)}</Field>
        <Field label="Undertaking / mutual settlement">{area('undertakingLetter', row.undertakingLetter)}</Field>
        <Field label="Repair remarks">{area('repairRemarks', row.repairRemarks)}</Field>
        <Field label="Action to follow up">{area('actionFollowUp', row.actionFollowUp)}</Field>
        <Field label="Remarks">{area('remarks', row.remarks)}</Field>
      </div>
    </div>
  );
}
