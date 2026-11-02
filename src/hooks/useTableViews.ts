'use client';

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { useCspStyle } from '@/components/security/CspStyleProvider';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useTableViewsDoc } from '@/hooks/useTableViewsDoc';
import { withColumnMoved, withColumnVisible, withColumnWidth, withVisibility } from '@/lib/tableViews/edits';
import {
  allowedColumnKeys, isHideable, isPinned, reconcileView, resolveColumns, snapshotDiff,
} from '@/lib/tableViews/reconcile';
import type { NamedView, ViewColumn, ViewSort } from '@/lib/tableViews/schema';
import {
  mutateTableViews, opCreate, opDelete, opRename, opSetActive, opUpdate, type DocOp,
} from '@/lib/tableViews/store';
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
   * Session-only per-panel sort overrides (Command Center). An override that
   * differs from the view's default sort marks the view dirty; applying,
   * discarding or saving a view clears them via `reset`.
   */
  panelSorts?: { values: readonly ViewSort[]; reset: () => void };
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

const POINTER_DEBOUNCE_MS = 600;
const sortText = (s: ViewSort) => (s ? `${s.key}:${s.dir}` : '-');

function declaredFilters(config: TableViewsConfig, value: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.keys(config.filters).map((k) => [k, value[k] ?? '']));
}

export function useTableViews(args: UseTableViewsArgs): UseTableViewsResult {
  const { config, permissions, panelSorts } = args;
  const enabled = args.enabled ?? true;
  const qc = useQueryClient();
  const { userId, parsed, isLoading, isError } = useTableViewsDoc(config.tableId, enabled);

  const [appliedFor, setAppliedFor] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [layoutDraft, setLayoutDraft] = useState<ViewColumn[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string>('');
  const pointerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPointer = useRef<string | null | undefined>(undefined);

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

  let status: TableViewsStatus = 'ready';
  if (isError) status = 'error';
  else if (parsed?.kind === 'newer') status = 'readonly';
  else if (isLoading || !permissions.loaded || !applied) status = 'loading';

  const dirtyReasons = enabled && applied ? snapshotDiff(working, baseline.state, config) : [];
  if (enabled && applied && !dirtyReasons.includes('sort')
    && (panelSorts?.values ?? []).some((s) => sortText(s) !== sortText(baseline.state.sort))) {
    dirtyReasons.push('sort');
  }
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

  useEffect(() => () => { if (pointerTimer.current) clearTimeout(pointerTimer.current); }, []);

  const canWrite = status === 'ready' && userId !== null;

  async function run(op: DocOp): Promise<boolean> {
    if (!canWrite || userId === null) {
      const message = status === 'readonly'
        ? 'Saved views were created by a newer version. Refresh the page.'
        : 'Saved views are not available right now.';
      setError(message);
      toast.error(message);
      return false;
    }
    // A pending debounced pointer write must not land after this one: cancel
    // it and apply its pointer first inside this write (the op may then set
    // its own, e.g. Save as new view makes the new view active).
    const pending = takePendingPointer();
    const write: DocOp = pending === undefined ? op : (doc) => op(opSetActive(pending)(doc));
    setSaving(true);
    setError(null);
    try {
      await mutateTableViews(qc, userId, config.tableId, write);
      return true;
    } catch (err) {
      console.error('[useTableViews] save failed:', err);
      const message = err instanceof Error ? err.message : 'Saving views failed.';
      setError(message);
      toast.error(message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Cancels the debounced pointer write; returns its target (undefined = none pending). */
  function takePendingPointer(): string | null | undefined {
    if (pointerTimer.current) clearTimeout(pointerTimer.current);
    pointerTimer.current = null;
    const pending = pendingPointer.current;
    pendingPointer.current = undefined;
    return pending;
  }

  // Goes through the same per-(user, table) write queue as explicit saves.
  function persistPointer(id: string | null) {
    if (!canWrite || userId === null) return;
    takePendingPointer();
    const uid = userId;
    pendingPointer.current = id;
    pointerTimer.current = setTimeout(() => {
      pointerTimer.current = null;
      pendingPointer.current = undefined;
      const current = qc.getQueryData<typeof parsed>(['table-views', uid, config.tableId]);
      if (current?.kind === 'ok' && current.doc.activeViewId === id) return;
      mutateTableViews(qc, uid, config.tableId, opSetActive(id))
        .catch((err) => console.error('[useTableViews] remembering the active view failed:', err));
    }, POINTER_DEBOUNCE_MS);
  }

  function applyState(state: WorkingState) {
    setLayoutDraft(null);
    args.sort.onChange(state.sort);
    args.filters.onChange(state.filters);
    panelSorts?.reset();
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

  const byKey = new Map(config.columns.map((c) => [c.key, c]));
  const managerColumns = working.columns.flatMap((c) => {
    const def = byKey.get(c.key);
    return def ? [{ key: c.key, label: def.label, visible: c.visible, hideable: isHideable(def), locked: isPinned(def) }] : [];
  });

  const allNotices = [
    ...(applied && parsed?.kind === 'ok' && parsed.droppedViews > 0
      ? [`${parsed.droppedViews} saved view${parsed.droppedViews === 1 ? '' : 's'} could not be read and ${parsed.droppedViews === 1 ? 'was' : 'were'} skipped.`]
      : []),
    ...baseline.notices,
  ];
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
      if (ok) { setActiveId(id); setLayoutDraft(null); panelSorts?.reset(); }
      return ok;
    },
    updateActiveView: async () => {
      if (!activeView) return false;
      const ok = await run(opUpdate(activeView.id, working, new Date().toISOString()));
      if (ok) { setLayoutDraft(null); panelSorts?.reset(); }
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
