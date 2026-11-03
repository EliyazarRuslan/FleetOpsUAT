import type { NamedView } from '@/lib/tableViews/schema';
import type { TableViewsConfig } from '@/lib/tableViews/types';

/** Shared fixture for the saved-views tests (test-only; never imported by app code). */
export const TEST_CONFIG: TableViewsConfig = {
  tableId: 'test-table',
  columns: [
    { key: 'vehicle', label: 'Vehicle', defaultWidth: 160, minWidth: 120, pinned: 'start', resizable: true, sortable: true },
    { key: 'customer', label: 'Customer', defaultWidth: 200, sortable: true },
    { key: 'model', label: 'Model', defaultWidth: 180, sortable: true },
    { key: 'cost', label: 'Cost', defaultWidth: 100, sortable: true, requires: { action: 'see-cost' } },
    { key: 'notes', label: 'Notes', defaultWidth: 220, defaultVisible: false, maxWidth: 400 },
    { key: 'actions', label: 'Actions', defaultWidth: 56, pinned: 'end', srOnlyLabel: true },
  ],
  defaultSort: null,
  filters: {
    type: { default: '', validate: (v) => (['PV', 'CV'].includes(v) ? v : null) },
    pic: { default: '', validate: (v) => { const t = v.trim(); return t && t.length <= 100 ? t : null; } },
  },
};

export const LOADED_ALL = { loaded: true, canView: true, canDo: () => true };
export const LOADED_NONE = { loaded: true, canView: true, canDo: () => false };
export const LOADING = { loaded: false, canView: true, canDo: () => true };

export const UUID_A = '11111111-1111-4111-8111-111111111111';
export const UUID_B = '22222222-2222-4222-8222-222222222222';
export const NOW = '2026-11-02T00:00:00.000Z';

export function namedView(partial: Partial<NamedView> = {}): NamedView {
  return {
    id: UUID_A,
    name: 'Mine',
    columns: [
      { key: 'vehicle', visible: true },
      { key: 'model', visible: true, width: 300 },
      { key: 'customer', visible: false },
    ],
    sort: { key: 'model', dir: 'desc' },
    filters: { type: 'PV' },
    createdAt: NOW,
    updatedAt: NOW,
    ...partial,
  };
}
