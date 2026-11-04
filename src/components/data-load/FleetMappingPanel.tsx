'use client';

import { useMemo } from 'react';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { TH } from '@/components/ui/table';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtCount, fmtInt } from '@/lib/format/number';
import { cn } from '@/lib/utils';

/* ----------------------------------------------------------------------------
 * FleetMappingPanel — step 2 of FleetUploadSection: the editable header →
 * field mapping table plus a live preview of sample rows under that mapping.
 * The parent owns the mapping record and the commit/back handlers; this panel
 * derives its own display state (required-field guard, mapped column order).
 * -------------------------------------------------------------------------- */

/** Sentinel target meaning "don't import this column". */
export const IGNORE = '__ignore__';
const REQUIRED_KEY = 'vehicle_no';
const PREVIEW_ROW_LIMIT = 10;

interface TargetField {
  key: string;
  label: string;
  required: boolean;
  type: string;
}

export interface PreviewData {
  headers: string[];
  suggestedMapping: Record<string, string | null>;
  targetFields: TargetField[];
  sampleRows: Record<string, unknown>[];
  totalRows: number;
  newCount: number;
  updateCount: number;
}

interface FleetMappingPanelProps {
  fileName?: string;
  preview: PreviewData;
  /** Excel header -> target field key (or the IGNORE sentinel). */
  mapping: Record<string, string>;
  onHeaderTargetChange: (header: string, target: string) => void;
  committing: boolean;
  onCommit: () => void;
  onBack: () => void;
}

/** Render an unknown cell value as a readable string for the preview table. */
function formatCell(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

interface MappingRowProps {
  header: string;
  target: string;
  options: { value: string; label: string }[];
  disabled: boolean;
  onChange: (header: string, target: string) => void;
}

/** One Excel header → fleet field choice. */
function MappingRow({ header, target, options, disabled, onChange }: MappingRowProps) {
  const selectId = `map-${header}`;
  const isRequiredMatch = target === REQUIRED_KEY;
  return (
    <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <label htmlFor={selectId} className="truncate text-sm font-medium text-ink">
          {header}
        </label>
      </div>
      <svg className="hidden size-4 shrink-0 text-neutral-300 sm:block" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
      </svg>
      <div className="flex flex-1 items-center gap-2">
        <Select
          id={selectId}
          value={target}
          options={options}
          disabled={disabled}
          onChange={(e) => onChange(header, e.target.value)}
          className={cn('w-full', isRequiredMatch && '[&_button]:border-[var(--color-primary)]')}
        />
        {isRequiredMatch && <StatusBadge tone="info" size="sm">Key</StatusBadge>}
      </div>
    </div>
  );
}

export default function FleetMappingPanel({
  fileName,
  preview,
  mapping,
  onHeaderTargetChange,
  committing,
  onCommit,
  onBack,
}: FleetMappingPanelProps) {
  // The header (if any) currently mapped to the required vehicle_no field.
  const vehicleNoMapped = useMemo(
    () => Object.values(mapping).some((target) => target === REQUIRED_KEY),
    [mapping],
  );

  // Target fields keyed for quick label/required lookups in the preview head.
  const fieldByKey = useMemo(() => {
    const map = new Map<string, TargetField>();
    for (const f of preview.targetFields) map.set(f.key, f);
    return map;
  }, [preview]);

  const targetOptions = useMemo(
    () => [
      { value: IGNORE, label: '— Ignore —' },
      ...preview.targetFields.map((f) => ({ value: f.key, label: f.required ? `${f.label} (required)` : f.label })),
    ],
    [preview],
  );

  // Headers that resolve to a real (non-ignored) target, preserving order.
  const mappedHeaders = useMemo(
    () => preview.headers.filter((h) => mapping[h] && mapping[h] !== IGNORE),
    [preview, mapping],
  );

  return (
    <div className="space-y-4">
      {/* Summary line */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-4 py-3 text-sm">
        <span className="font-semibold text-ink">{fileName}</span>
        <span className="text-neutral-400" aria-hidden>·</span>
        <span className="text-neutral-600">{fmtCount(preview.totalRows, 'row')}</span>
        <span className="text-neutral-400" aria-hidden>·</span>
        <span className="text-[var(--status-success-fg)]">{fmtInt(preview.newCount)} new</span>
        <span className="text-neutral-400" aria-hidden>·</span>
        <span className="text-[var(--status-info-fg)]">{fmtInt(preview.updateCount)} will update</span>
      </div>

      {/* Required-field guard */}
      {!vehicleNoMapped && (
        <div className="flex items-start gap-3 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/60 px-4 py-3" role="alert">
          <svg className="size-5 shrink-0 text-[var(--status-warning-fg)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
          </svg>
          <p className="text-xs text-[var(--status-warning-fg)]">
            Map one column to <span className="font-semibold">Vehicle No</span> before importing — it&rsquo;s the key
            used to match existing vehicles.
          </p>
        </div>
      )}

      {/* Mapping table — the centerpiece */}
      <div className="card overflow-hidden p-0">
        <div className="border-b border-neutral-100 bg-neutral-50/60 px-4 py-2.5">
          <p className="text-sm font-semibold text-neutral-700">Column mapping</p>
        </div>
        <div className="divide-y divide-neutral-100">
          {preview.headers.map((header) => (
            <MappingRow
              key={header}
              header={header}
              target={mapping[header] ?? IGNORE}
              options={targetOptions}
              disabled={committing}
              onChange={onHeaderTargetChange}
            />
          ))}
        </div>
      </div>

      {/* Preview of sample rows under the chosen mapping */}
      {mappedHeaders.length > 0 && (
        <div className="card overflow-hidden p-0">
          <div className="border-b border-neutral-100 bg-neutral-50/60 px-4 py-2.5">
            <p className="text-sm font-semibold text-neutral-700">
              Preview · first {fmtCount(Math.min(preview.sampleRows.length, PREVIEW_ROW_LIMIT), 'row')}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-neutral-100 text-left">
                  {mappedHeaders.map((header) => {
                    const field = fieldByKey.get(mapping[header]);
                    return (
                      <th key={header} className={TH}>
                        {field?.label ?? mapping[header]}
                        {field?.required && <span className="ml-1 text-[var(--status-warning-fg)]">*</span>}
                        <span className="ml-1.5 font-normal text-neutral-400">({header})</span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-50">
                {/* Content-derived key — sample rows are an immutable snapshot with no id column. */}
                {preview.sampleRows.slice(0, PREVIEW_ROW_LIMIT).map((row) => (
                  <tr key={JSON.stringify(row)} className="hover:bg-neutral-50/50">
                    {mappedHeaders.map((header) => (
                      <td key={header} className="whitespace-nowrap px-4 py-2 text-neutral-600">
                        {formatCell(row[header]) || <span className="text-neutral-300">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="primary"
          onClick={onCommit}
          loading={committing}
          disabled={!vehicleNoMapped || committing}
        >
          {committing ? 'Importing…' : `Import ${fmtCount(preview.totalRows, 'row')}`}
        </Button>
        <Button type="button" variant="command" onClick={onBack} disabled={committing}>
          Back
        </Button>
      </div>
    </div>
  );
}
