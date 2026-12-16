'use client';

import { actionFieldName } from '@/lib/accessCatalog';
import type { GrantEntry } from './useAccessGrants';
import {
  actionGranted,
  fieldGranted,
  summarise,
  type ModuleGrants,
  type ModuleMatch,
  type PolicyMode,
} from './grants';

interface ModuleAccessCardProps {
  match: ModuleMatch;
  grants: ModuleGrants;
  mode: PolicyMode;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSetVisible: (visible: boolean) => void;
  onSetCreate: (canCreate: boolean) => void;
  onSetEntries: (entries: GrantEntry[]) => void;
}

/**
 * One module's row: master Visible/Create toggles and grant counts in the
 * header, the field and action grids underneath once expanded.
 */
export default function ModuleAccessCard({
  match, grants, mode, expanded, onToggleExpanded, onSetVisible, onSetCreate, onSetEntries,
}: ModuleAccessCardProps) {
  const { mod, fields, actions, wholeModule } = match;
  const { canView, canCreate, grantedFields, grantedActions } = summarise(mod, grants, mode);
  const bodyId = `module-body-${mod.module}`;

  return (
    <div
      className={`card overflow-hidden p-0 border-l-2 ${
        canView ? 'border-l-[var(--color-primary)]' : 'border-l-[var(--color-warm-border)]'
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 py-2 sm:px-3">
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          aria-controls={bodyId}
          className="interactive flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-[var(--color-muted-bg)]"
        >
          <svg
            className={`size-3.5 shrink-0 text-neutral-500 transition-transform ${expanded ? 'rotate-90' : ''}`}
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <span className={`min-w-0 break-words text-sm font-semibold ${canView ? 'text-ink' : 'text-neutral-500'}`}>
            {mod.label}
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <CountChip value={grantedFields} total={mod.fields.length} noun="fields" />
          <CountChip value={grantedActions} total={mod.actions.length} noun="actions" />
        </div>

        <div className="flex items-center gap-1.5">
          <StateToggle label="Visible" on={canView} offLabel="hidden" onClick={() => onSetVisible(!canView)} />
          <StateToggle label="Create" on={canCreate} offLabel="blocked" onClick={() => onSetCreate(!canCreate)} />
        </div>
      </div>

      {expanded && (
        <div id={bodyId} className="space-y-4 border-t border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] px-3 py-3 sm:px-4">
          <GrantGrid
            title="Fields"
            noun="field"
            hint="Editing is deny-by-default — a role can only save a field granted here."
            allLabel="Grant all"
            noneLabel="Revoke all"
            empty="No editable fields catalogued for this module."
            partial={!wholeModule && fields.length < mod.fields.length}
            onAll={() => onSetEntries(mod.fields.map((f) => ({ fieldName: f.key, canEdit: true })))}
            onNone={() => onSetEntries(mod.fields.map((f) => ({ fieldName: f.key, canEdit: false })))}
            total={mod.fields.length}
            items={fields.map((f) => ({
              key: f.key,
              label: f.label,
              granted: fieldGranted(grants, f.key),
              onClick: () => onSetEntries([{ fieldName: f.key, canEdit: !fieldGranted(grants, f.key) }]),
            }))}
          />
          <GrantGrid
            title="Actions"
            noun="action"
            hint={mode === 'v2'
              ? 'Sensitive actions need an explicit grant; the rest follow Visible.'
              : 'Actions follow Visible until you set one explicitly.'}
            allLabel="Allow all"
            noneLabel="Block all"
            empty="No actions catalogued for this module."
            partial={!wholeModule && actions.length < mod.actions.length}
            onAll={() => onSetEntries(mod.actions.map((a) => ({ fieldName: actionFieldName(a.key), canEdit: true })))}
            onNone={() => onSetEntries(mod.actions.map((a) => ({ fieldName: actionFieldName(a.key), canEdit: false })))}
            total={mod.actions.length}
            items={actions.map((a) => {
              const on = actionGranted(grants, a, mode, canView);
              return {
                key: a.key,
                label: a.label,
                granted: on,
                sensitive: a.sensitive,
                onClick: () => onSetEntries([{ fieldName: actionFieldName(a.key), canEdit: !on }]),
              };
            })}
          />
        </div>
      )}
    </div>
  );
}

function CountChip({ value, total, noun }: { value: number; total: number; noun: string }) {
  if (total === 0) return null;
  const lit = value > 0;
  return (
    <span
      className={`rounded-sm px-2 py-0.5 text-3xs font-semibold tabular-nums ring-1 ${
        lit
          ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] ring-transparent'
          : 'bg-surface-raised text-neutral-500 ring-[var(--color-warm-border)]'
      }`}
    >
      {value}/{total} {noun}
    </span>
  );
}

interface StateToggleProps {
  label: string;
  on: boolean;
  offLabel: string;
  onClick: () => void;
}

function StateToggle({ label, on, offLabel, onClick }: StateToggleProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      role="switch"
      aria-checked={on}
      className={`interactive flex h-9 items-center gap-1.5 rounded-md px-2 text-2xs font-semibold ring-1 sm:h-7 ${
        on
          ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] ring-transparent'
          : 'bg-surface-raised text-neutral-500 ring-[var(--color-warm-border)]'
      }`}
    >
      <span
        className={`size-1.5 rounded-full ${on ? 'bg-[var(--status-success-fg)]' : 'bg-neutral-300'}`}
        aria-hidden
      />
      {label}
      <span className="font-medium opacity-70">{on ? 'on' : offLabel}</span>
    </button>
  );
}

interface GrantItem {
  key: string;
  label: string;
  granted: boolean;
  sensitive?: boolean;
  onClick: () => void;
}

interface GrantGridProps {
  title: string;
  /** Singular noun for the narrowed-by-search copy. */
  noun: string;
  hint: string;
  allLabel: string;
  noneLabel: string;
  empty: string;
  /** The search query narrowed this grid — say so, and note bulk acts on all. */
  partial: boolean;
  total: number;
  items: GrantItem[];
  onAll: () => void;
  onNone: () => void;
}

function GrantGrid({ title, noun, hint, allLabel, noneLabel, empty, partial, total, items, onAll, onNone }: GrantGridProps) {
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="label-th">{title}</p>
        <p className="min-w-0 flex-1 text-2xs text-neutral-500">
          {gridHint({ noun, hint, empty, partial, total, shown: items.length })}
        </p>
        {total > 0 && (
          <div className="flex gap-1.5">
            <BulkButton label={allLabel} onClick={onAll} tone="grant" />
            <BulkButton label={noneLabel} onClick={onNone} tone="revoke" />
          </div>
        )}
      </div>
      {items.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              role="switch"
              aria-checked={item.granted}
              className={`interactive flex min-h-10 items-center gap-2 rounded-md bg-surface-raised px-2 py-2 text-left text-xs font-medium ring-1 sm:min-h-9 ${
                item.granted
                  ? 'text-ink ring-[var(--status-success-fg)]/40'
                  : 'text-neutral-500 ring-[var(--color-warm-border)] hover:ring-neutral-300'
              }`}
            >
              <span
                className={`flex size-4 shrink-0 items-center justify-center rounded text-3xs font-bold ${
                  item.granted
                    ? 'bg-[var(--status-success-solid)] text-white'
                    : 'bg-[var(--color-warm-border)] text-white'
                }`}
                aria-hidden
              >
                {item.granted ? '✓' : '–'}
              </span>
              <span className="min-w-0 flex-1 break-words">{item.label}</span>
              {item.sensitive && (
                // polish-allow:uppercase Tiny sensitivity badge.
                <span className="shrink-0 rounded bg-[var(--status-warning-bg)] px-1.5 py-0.5 text-xs font-bold uppercase tracking-[var(--tracking-label)] text-[var(--status-warning-fg)]">
                  Sensitive
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface GridHintArgs {
  noun: string;
  hint: string;
  empty: string;
  partial: boolean;
  total: number;
  shown: number;
}

/** Bulk buttons always act on the module's full set, so a narrowed grid has to
 *  say so — otherwise "Grant all" looks like it only covers what's on screen. */
function gridHint({ noun, hint, empty, partial, total, shown }: GridHintArgs): string {
  if (total === 0) return empty;
  if (!partial) return hint;
  if (shown === 0) return `No ${noun} matches the search — bulk buttons still apply to all ${total}.`;
  return `Showing ${shown} of ${total} ${noun}s — bulk buttons apply to all ${total}.`;
}

function BulkButton({ label, onClick, tone }: { label: string; onClick: () => void; tone: 'grant' | 'revoke' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`interactive h-8 rounded-md bg-surface-raised px-2 text-3xs font-semibold ring-1 sm:h-6 ${
        tone === 'grant'
          ? 'text-[var(--status-success-fg)] ring-[var(--status-success-fg)]/30 hover:bg-[var(--status-success-bg)]'
          : 'text-[var(--status-danger-fg)] ring-[var(--status-danger-fg)]/30 hover:bg-[var(--status-danger-bg)]'
      }`}
    >
      {label}
    </button>
  );
}
