// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RecoveryCompletedPage from './page';

vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canDo: () => true, canCreate: true }) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const job = {
  id: 'j1', detail_id: 'CRBD00012-01', vehicle_number: 'SBA1234A', vehicle_model: 'Hiace', company: 'Acme',
  username: 'Tan', contact_number: '9123', address: null, case_location: 'Jurong', job_pic: 'Ali', completed_by: 'Ali Bin Abu',
  attended_by: null, job_scope: 'Jump start', send_to_workshop: null, remarks: null, action_taken: null,
  replacement_vehicle: null, replacement_vehicle_model: null, workshop_scopes: null, job_time: null, ret_by: null,
  back_to_back: null, rpl_veh_location: null, user_email: null, veh_repl_remarks: null, photo_urls: [], checklist_photos: { front: [], back: [], obu: [], replacement: [] },
  job_date: '2026-10-01', completed_at: '2026-10-01T03:00:00Z', case_summary: 'Flat battery', recovery_status: null,
};

it('opens a completed job as a case drawer with Reopen as its action', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
    ok: true,
    json: async () => (String(url).startsWith('/api/recoveries/completed')
      ? { success: true, data: [job], meta: { total: 1, page: 1, limit: 100, totalPages: 1 } }
      : { success: true, data: [] }),
  })));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RecoveryCompletedPage /></QueryClientProvider>);
  const open = await screen.findAllByRole('button', { name: 'Open details for SBA1234A' });
  fireEvent.click(open[0]);
  const drawer = await screen.findByRole('dialog', { name: 'Completed recovery SBA1234A' });
  expect(within(drawer).getByRole('button', { name: 'Reopen job' })).toBeTruthy();
  expect(within(drawer).getByText('Flat battery')).toBeTruthy();
  expect(within(drawer).getByText('CRBD00012-01')).toBeTruthy();
});
