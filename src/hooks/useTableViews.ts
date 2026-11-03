'use client';

import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { useCspStyle } from '@/components/security/CspStyleProvider';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useTableViewsDoc } from '@/hooks/useTableViewsDoc';
import { useTableViewsPersistence } from '@/hooks/useTableViewsPersistence';
import { withColumnMoved, withColumnVisible, withColumnWidth, withVisibility } from '@/lib/tableViews/edits';
import {
  allowedColumnKeys, isHideable, isPinned, reconcileView, resolveColumns, snapshotDiff,
} from '@/lib/tableViews/reconcile';
import type { NamedView, ParsedDoc, ViewColumn, ViewSort } from '@/lib/tableViews/schema';
import { opCreate, opDelete, opRename, opUpdate } from '@/lib/tableViews/store';
import type {
  DirtyReason, ResolvedColumn, TableColumnDef, TablePermissions, TableViewsConfig, WorkingState,
} from '@/lib/tableViews/types';
import { columnWidthStyle } from '@/lib/tableViews/widthVars';

export interface UseTableViewsArgs {
  config: TableViewsConfig;
  permissions: TablePermissions;
  /** The page stays the owner of sort and filters (controlled). */
  sort: { value: ViewSort; onChange: (next: ViewSort) => void };
  /**
   * Saved filters are validated by format only (FilterSpec.validate). Do not
   * validate against data that changes with the page (e.g. the day's PIC
   * list): the baseline would change under the user and the view go dirty.
   */
  filters: { value: Record<string, string>; onChange: (next: Record<string, string>) => void };
  /** false => Standard layout, no network, no guard. */
  enabled?: boolean;
  /**
   * Called when a view is applied, discarded or reset to Standard, so the page
   * can drop session-only state such as per-panel sorts (Command Center).
   * Those are never part of a view: never dirty, never saved, kept on save.
   */
  onApplied?: () => void;
}

export type TableViewsStatus = 'loading' | 'ready' | 'readonly' | 'error';

export interface ManagerColumn { key: string; label: string; visible: boolean; hideable: boolean; locked: boolean }

export interface UseTableViewsResult {
  enabled: boolean;
  status: TableViewsStatus;
  config: TableViewsConfig;
  /** Visible, ordered, permission-filtered: render exactly these. */
  columns: ResolvedColumn[];
  managerColumns: ManagerColumn[];
  /** Sortable, allowed columns (for a default-sort control). */
  sortableColumns: Array<Pick<TableColumnDef, 'key' | 'label'>>;
  /** `fc-rt` + the nonced width class; put on <table>. */
  tableClassName: string;
  views: NamedView[];
  activeView: NamedView | null;
  isDirty: boolean;
  dirtyReasons: DirtyReason[];
  notices: string[];
  dismissNotices: () => void;
  saving: boolean;
  error: string | null;
  setColumnVisible: (key: string, visible: boolean) => void;
  setVisibility: (pick: (col: TableColumnDef) => boolean) => void;
  moveColumn: (key: string, toIndex: number) => void;
  setColumnWidth: (key: string, width: number) => void;
  resetColumnWidth: (key: string) => void;
  discardChanges: () => void;
  resetToStandard: () => void;
  selectView: (id: string | null) => void;
  saveAsNew: (name: string) => Promise<boolean>;
  updateActiveView: () => Promise<boolean>;
  renameView: (id: string, name: string) => Promise<boolean>;
  deleteView: (id: string) => Promise<boolean>;
}

function declaredFilters(config: TableViewsConfig, value: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.keys(config.filters).map((k) => [k, value[k] ?? '']));
}

interface StatusInputs {
  isError: boolean;
  parsed: ParsedDoc | undefined;
  isLoading: boolean;
  permissionsLoaded: boolean;
  applied: boolean;
}

function viewsStatus({ isError, parsed, isLoading, permissionsLoaded, applied }: StatusInputs): TableViewsStatus {
  if (isError) return 'error';
  if (parsed?.kind === 'newer') return 'readonly';
  if (isLoading || !permissionsLoaded || !applied) return 'loading';
  return 'ready';
}

function droppedViewsNotice(parsed: ParsedDoc | undefined, applied: boolean): string[] {
  if (!applied || parsed?.kind !== 'ok' || parsed.droppedViews <= 0) return [];
  const n = parsed.droppedViews;
  return [`${n} saved view${n === 1 ? '' : 's'} could not be read and ${n === 1 ? 'was' : 'were'} skipped.`];
}

function managerColumnsOf(working: WorkingState, config: TableViewsConfig): ManagerColumn[] {
  const byKey = new Map(config.columns.map((c) => [c.key, c]));
  return working.columns.flatMap((c) => {
    const def = byKey.get(c.key);
    return def ? [{ key: c.key, label: def.label, visible: c.visible, hideable: isHideable(def), locked: isPinned(def) }] : [];
  });
}

export function useTableViews(args: UseTableViewsArgs): UseTableViewsResult {
  const { config, permissions, onApplied } = args;
  const enabled = args.enabled ?? true;
  const { userId, parsed, isLoading, isError } = useTableViewsDoc(config.tableId, enabled);

  const [appliedFor, setAppliedFor] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [layoutDraft, setLayoutDraft] = useState<ViewColumn[] | null>(null);
  const [dismissed, setDismissed] = useState<string>('');

  const hydrateKey = userId === null ? null : `${userId}:${config.tableId}`;
  const applied = enabled && hydrateKey !== null && appliedFor === hydrateKey;
  const doc = parsed?.kind === 'ok' ? parsed.doc : null;
  const views = useMemo(() => (applied && doc ? doc.views : []), [applied, doc]);
  const activeView = views.find((v) => v.id === activeId) ?? null;

  const allowedKeys = allowedColumnKeys(config, permissions);
  const ctx = { allowedKeys };
  const baseline = reconcileView(activeView, config, ctx);
  const workingColumns = layoutDraft
    ? reconcileView({ columns: layoutDraft, sort: null, filters: {} }, config, ctx).state.columns
    : baseline.state.columns;
  const working: WorkingState = { columns: workingColumns, sort: args.sort.value, filters: declaredFilters(config, args.filters.value) };

  const status = viewsStatus({ isError, parsed, isLoading, permissionsLoaded: permissions.loaded, applied });

  const dirtyReasons = enabled && applied ? snapshotDiff(working, baseline.state, config) : [];
  const isDirty = dirtyReasons.length > 0;
  useUnsavedGuard(dirtyReasons.some((r) => r === 'columns' || r === 'order' || r === 'widths'),
    'You have unsaved column changes. Leave without saving?');

  const columns = resolveColumns(working, config);
  const widthClass = useCspStyle(enabled ? columnWidthStyle(columns) : undefined);

  // Restore the last-used view once the doc and permissions are known.
  const restore = useEffectEvent((key: string) => {
    const view = doc?.views.find((v) => v.id === doc.activeViewId) ?? null;
    setAppliedFor(key);
    setActiveId(view?.id ?? null);
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- one-shot hydration of the server-stored view (guarded by appliedFor), not derived state: it must also push sort/filters into the page's own state via its onChange callbacks, which cannot run during render
    setLayoutDraft(null);
    if (view) {
      const restored = reconcileView(view, config, ctx).state;
      args.sort.onChange(restored.sort);
      args.filters.onChange(restored.filters);
    }
  });
  const docSettled = parsed !== undefined || isError;
  useEffect(() => {
    if (!enabled || hydrateKey === null || appliedFor === hydrateKey) return;
    if (!docSettled || !permissions.loaded) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot restore of the server-stored view into the page-owned sort/filter state; guarded by appliedFor
    restore(hydrateKey);
  }, [enabled, hydrateKey, appliedFor, docSettled, permissions.loaded]);

  const { saving, error, setError, run, persistPointer } = useTableViewsPersistence({
    tableId: config.tableId,
    userId,
    canWrite: status === 'ready' && userId !== null,
    readonly: status === 'readonly',
  });

  function applyState(state: WorkingState) {
    setLayoutDraft(null);
    args.sort.onChange(state.sort);
    args.filters.onChange(state.filters);
    onApplied?.();
  }

  const editLayout = (next: WorkingState) => { if (next !== working) setLayoutDraft(next.columns); };

  function selectView(id: string | null) {
    const view = id === null ? null : views.find((v) => v.id === id) ?? null;
    setActiveId(view?.id ?? null);
    setError(null);
    applyState(reconcileView(view, config, ctx).state);
    persistPointer(view?.id ?? null);
  }

  const sortableColumns = config.columns
    .filter((c) => c.sortable && allowedKeys.has(c.key))
    .map((c) => ({ key: c.key, label: c.label }));

  const managerColumns = managerColumnsOf(working, config);

  const allNotices = [...droppedViewsNotice(parsed, applied), ...baseline.notices];
  const noticeKey = allNotices.join('\n');

  return {
    enabled,
    status,
    config,
    columns,
    managerColumns,
    sortableColumns,
    tableClassName: `fc-rt ${widthClass}`.trim(),
    views,
    activeView,
    isDirty,
    dirtyReasons,
    notices: enabled && noticeKey !== dismissed ? allNotices : [],
    dismissNotices: () => setDismissed(noticeKey),
    saving,
    error,
    setColumnVisible: (key, visible) => editLayout(withColumnVisible(working, config, key, visible)),
    setVisibility: (pick) => editLayout(withVisibility(working, config, pick)),
    moveColumn: (key, toIndex) => editLayout(withColumnMoved(working, config, key, toIndex)),
    setColumnWidth: (key, width) => editLayout(withColumnWidth(working, config, key, width)),
    resetColumnWidth: (key) => editLayout(withColumnWidth(working, config, key, null)),
    discardChanges: () => { setError(null); applyState(baseline.state); },
    resetToStandard: () => selectView(null),
    selectView,
    saveAsNew: async (name) => {
      const id = crypto.randomUUID();
      const ok = await run(opCreate(name, working, id, new Date().toISOString()));
      if (ok) { setActiveId(id); setLayoutDraft(null); }
      return ok;
    },
    updateActiveView: async () => {
      if (!activeView) return false;
      const ok = await run(opUpdate(activeView.id, working, new Date().toISOString()));
      if (ok) setLayoutDraft(null);
      return ok;
    },
    renameView: (id, name) => run(opRename(id, name, new Date().toISOString())),
    deleteView: async (id) => {
      const ok = await run(opDelete(id));
      // Keep what is on screen; it is now compared against Standard.
      if (ok && id === activeId) { setActiveId(null); setLayoutDraft(working.columns); }
      return ok;
    },
  };
}
