// Test-only harness (imported by *.test.tsx, never by app code).
import React, { useState } from 'react';
import { vi } from 'vitest';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TableViewManager from '@/components/table-views/TableViewManager';
import type { DetailingJob } from '@/app/(dashboard)/command-center/_lib/types';
import { useSlotTableViews } from '@/app/(dashboard)/command-center/_lib/useSlotTableViews';
import SlotTablePanel from '@/app/(dashboard)/command-center/_components/SlotTablePanel';
import SlotColumnsToggle from '@/app/(dashboard)/command-center/_components/slotTable/SlotColumnsToggle';

export type PanelProps = React.ComponentProps<typeof SlotTablePanel>;
type BaseProps = Omit<PanelProps, 'sort' | 'onSort' | 'tableViews'>;

export function job(partial: Partial<DetailingJob> & { id: string }): DetailingJob {
  return {
    sn: 1, jobType: null, pitstopOrderId: null, jobPic: null, username: null, contactNumber: null,
    vehicleNumber: null, vehicleModel: null, replacementVehicle: null, replacementVehicleModel: null,
    backToBack: null, company: null, address: null, jobTime: null, jobScope: null, sendToWorkshop: null,
    pickUpBy: null, retBy: null, remarks: null, rplVehLocation: null, userEmail: null, detailId: null,
    detailLink: null, jobTiming: null, jobCreationDate: null, dateOfActualDetail: null, status: 'PENDING',
    taskStatus: null,
    ...partial,
  };
}

export function panelProps(overrides: Partial<BaseProps> = {}): BaseProps {
  return {
    slot: { key: '0930', label: 'Morning' }, slotIndex: 0, date: '2026-09-11', jobs: [], ghosts: [],
    detail: { pics: [] }, isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
    collapsed: false, onToggleCollapse: vi.fn(), expandedId: null, setExpandedId: vi.fn(),
    addingSlot: null, setAddingSlot: vi.fn(), setCreateModalSlot: vi.fn(), setShowCreateModal: vi.fn(),
    needsYouFilter: null, handleSave: vi.fn(), setSendTarget: vi.fn(), invalidateDetailing: vi.fn(),
    ...overrides,
  };
}

export interface PrefServer { stored: unknown; calls: Array<{ method: string; url: string }> }

export function stubPrefServer(stored: unknown = null): PrefServer {
  const server: PrefServer = { stored, calls: [] };
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    server.calls.push({ method, url });
    if (url.startsWith('/api/auth/me')) return new Response(JSON.stringify({ success: true, data: { id: 3 } }));
    if (url.startsWith('/api/user-preferences')) {
      if (method === 'PUT') {
        server.stored = JSON.parse(String(init?.body)).value;
        return new Response(JSON.stringify({ success: true }));
      }
      return new Response(JSON.stringify({ success: true, data: { key: 'k', value: server.stored } }));
    }
    return new Response(JSON.stringify({ success: true, data: [] }));
  }));
  return server;
}

interface BoardProps {
  panels: Array<Partial<BaseProps>>;
  enabled?: boolean;
  pics?: string[];
  onPic?: (pic: string) => void;
}

const PERMS = { loaded: true, canView: true, canDo: () => true };

/** A minimal board: the page-level views hook, toolbar controls and N slot panels. */
export function Board({ panels, enabled = true, pics = ['Amy', 'Ben', 'Cal'], onPic }: BoardProps) {
  const [pic, setPic] = useState('');
  const slotViews = useSlotTableViews({
    permissions: PERMS,
    enabled,
    picFilter: pic,
    setPicFilter: (p) => { setPic(p); onPic?.(p); },
  });
  return (
    <>
      <SlotColumnsToggle views={slotViews.views} />
      <TableViewManager views={slotViews.views} label="Command Center table" defaultSort={slotViews.defaultSort} />
      {panels.map((p, i) => {
        // The day's PIC list arrives with the board, as on the page.
        const props = panelProps({ detail: { pics }, ...p });
        return (
          <SlotTablePanel
            key={props.slot.key + String(i)}
            {...props}
            sort={slotViews.panelSort(props.slot.key)}
            onSort={slotViews.sortPanel(props.slot.key)}
            tableViews={slotViews.views}
          />
        );
      })}
    </>
  );
}

export function renderBoard(props: BoardProps) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (p: BoardProps) => <QueryClientProvider client={client}><Board {...p} /></QueryClientProvider>;
  const utils = render(ui(props));
  return { ...utils, rerenderBoard: (p: BoardProps) => utils.rerender(ui(p)) };
}
