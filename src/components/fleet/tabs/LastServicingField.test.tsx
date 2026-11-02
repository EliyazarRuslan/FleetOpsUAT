// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const m = vi.hoisted(() => ({ canDo: vi.fn() }));
vi.mock('@/hooks/useModulePermissions', () => ({
  useModulePermissions: () => ({ loaded: true, canView: true, canCreate: true, canEdit: () => true, canDo: m.canDo }),
}));
vi.mock('@/components/ui/Toast', () => ({ toast: vi.fn() }));

import LastServicingField from './LastServicingField';

const base = { id: 'SGB1234A', vehicleNumber: 'SGB1234A', lastServicingMileage: '116000', lastServicingDate: '2026-09-20' };

function setup(v: Record<string, unknown>) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: { latestOdometerKm: null, latestOdometerAt: null } }) })));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LastServicingField v={{ ...base, ...v }} />
    </QueryClientProvider>,
  );
}

beforeEach(() => { vi.clearAllMocks(); m.canDo.mockReturnValue(true); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('LastServicingField', () => {
  it('shows the figure and opens the correction dialog from Edit', () => {
    setup({});
    expect(screen.getByText('20 Sep 2026 (116000 km)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit last servicing' }));
    expect(screen.getByLabelText('Reason for correction')).toBeTruthy();
  });

  it('hides Edit without the correct-servicing grant', () => {
    m.canDo.mockImplementation((action: string) => action !== 'correct-servicing');
    setup({});
    expect(screen.queryByRole('button', { name: 'Edit last servicing' })).toBeNull();
    expect(m.canDo).toHaveBeenCalledWith('correct-servicing');
  });

  it('shows the provenance line only for a manual correction', () => {
    setup({ lastServicingSource: 'MANUAL', lastServicingEditedBy: 'cce@gbcr.sg', lastServicingEditedAt: '2026-10-07T03:15:00.000Z', lastServicingEditReason: 'Workshop invoice shows 116,000 km.' });
    expect(screen.getByTestId('last-servicing-provenance').textContent)
      .toBe('Corrected by cce@gbcr.sg · 07 Oct 2026, 11:15 · “Workshop invoice shows 116,000 km.”');
    cleanup();
    setup({ lastServicingSource: 'SHEET' });
    expect(screen.queryByTestId('last-servicing-provenance')).toBeNull();
  });

  it('never leaks #N/A into the composed figure', () => {
    setup({ lastServicingMileage: '#N/A' });
    expect(screen.getByText('20 Sep 2026')).toBeTruthy();
    cleanup();
    setup({ lastServicingDate: '#N/A', lastServicingMileage: '#N/A' });
    expect(screen.getByText('Not recorded')).toBeTruthy();
    expect(screen.queryByText(/#N\/A/)).toBeNull();
    cleanup();
    setup({ lastServicingDate: '', lastServicingMileage: '116000' });
    expect(screen.getByText('116000 km')).toBeTruthy();
  });

  it('shows N/A verbatim (only #N/A is a confirmed placeholder)', () => {
    setup({ lastServicingDate: 'N/A', lastServicingMileage: '' });
    expect(screen.getByText('N/A')).toBeTruthy();
  });

  it('the missing-value tooltip quotes the stored token as written', () => {
    setup({ lastServicingDate: ' #n/a ', lastServicingMileage: '' });
    expect(screen.getByTitle('Source value: #n/a')).toBeTruthy();
    cleanup();
    setup({ lastServicingDate: '', lastServicingMileage: '' });
    expect(screen.getByText('Not recorded').closest('[title]')).toBeNull();
  });

  it('the term reads "Last SVC"; the Edit control sits with the value', () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <dl><LastServicingField v={{ ...base }} /></dl>
      </QueryClientProvider>,
    );
    expect(container.querySelector('dt')!.textContent).toBe('Last SVC');
    expect(container.querySelector('dd button[aria-label="Edit last servicing"]')).toBeTruthy();
  });
});
