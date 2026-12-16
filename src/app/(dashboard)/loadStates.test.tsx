// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import RepairCompleted from './repair-completed/page';
import Bookings from './bookings/page';
import CustomerBills from './customer-bills/page';
import IntakeList from './call-intakes/_components/IntakeListSection';
import FollowUpList from './cce-followups/_components/FollowUpListSection';
import ClaimsTab from './customer-charges/_components/ClaimsTab';
import MasterRates from './limousine/_components/AccountMasterRatesTab';
import InvoicePanel from './limousine/_components/JobInvoicePanel';
import Approvals from './settings/_components/ApprovalsSection';
import CceUsers from './settings/_components/CceUsersSection';
import Workflows from './settings/_components/workflows/WorkflowsSection';
import VoucherList from './vouchers/_components/VoucherListSection';

const refetch = vi.fn();
const error = new Error('Service unavailable');
const responses = new Map<string, unknown>();
const failure = { isLoading: false, isPending: false, isError: true, error, refetch };
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => queryKey[0] === 'settings' ? {} : responses.get(queryKey[0]) ?? failure,
  useMutation: () => ({}), useQueryClient: () => ({}), keepPreviousData: vi.fn(),
}));
vi.mock('@/hooks/useUrlState', () => ({ usePageParam: () => [1, vi.fn()] }));
vi.mock('@/hooks/useModulePermissions', () => ({ useModulePermissions: () => ({ canDo: () => true }) }));
vi.mock('./customer-bills/_components/BillFormModal', () => ({ default: () => null }));
vi.mock('./customer-bills/_components/BillDetailDrawer', () => ({ default: () => null }));
vi.mock('./customer-charges/_components/ClaimReviewModal', () => ({ default: () => null }));
vi.mock('./settings/_components/workflows/ProcessConfigDrawer', () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  responses.clear();
  refetch.mockClear();
});

const list = { total: 0, busy: false, phase: 'error' as const, error, onRetry: refetch };
it.each([
  ['bookings', () => <Bookings />, 'No bookings yet'],
  ['bills', () => <CustomerBills />, 'No customer bills'],
  ['claims', () => <ClaimsTab />, 'No field claims'],
  ['intakes', () => <IntakeList {...list} intakes={[]} isError isLoading={false} onCreate={vi.fn()} rowProps={vi.fn()} />, 'No intakes'],
  ['follow-ups', () => <FollowUpList {...list} followUps={[]} showingDone={false} onCreate={vi.fn()} onEdit={vi.fn()} onDone={vi.fn()} onCancel={vi.fn()} />, 'No follow-ups'],
  ['vouchers', () => <VoucherList {...list} vouchers={[]} hasFilters={false} canIssue canDo={vi.fn()} onIssue={vi.fn()} onSend={vi.fn()} onRedeem={vi.fn()} onVoid={vi.fn()} />, 'No vouchers yet'],
  ['master contracts', () => <MasterRates />, /No master contracts yet/],
  ['invoice', () => <InvoicePanel kind="LIMOUSINE" id="test" jobId="1" />, /Loading invoice/],
  ['approvers', () => <Approvals />, 'No approvers configured'],
  ['CCE users', () => <CceUsers />, 'No CCE users yet'],
  ['workflows', () => <Workflows />, 'No workflow processes yet'],
] as const)('%s replaces a failed list with one working Retry', async (_name, section, emptyText) => {
  const { container } = render(section());
  expect(screen.queryByRole('table')).toBeNull();
  expect(container.querySelector('th')).toBeNull();
  expect(screen.queryByText(emptyText)).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain("Couldn't load");
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(refetch).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
});

it('keeps the master account picker usable when its periods fail', async () => {
  responses.set('limousine-accounts', { data: { data: [{ id: 'a', company_name: 'Acme' }] } });
  render(<MasterRates />);
  fireEvent.change(screen.getByLabelText('Account'), { target: { value: 'a' } });
  expect(screen.queryByRole('table')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(refetch).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
});

it('keeps the repair export scope independent of the loaded page', () => {
  responses.set('repair-completed', {
    data: { data: [{ id: '1', vehicleNumber: 'SBA123' }], meta: { page: 1, total: 4210, totalPages: 43 } },
  });
  render(<RepairCompleted />);
  const link = screen.getByRole('link', { name: /Export \(\.xlsx\).*All repair-completed cases/ });
  expect(link.getAttribute('href')).toBe('/api/export/repair-completed');
});

it('shows a rate period skeleton only during the selected account’s first fetch', () => {
  responses.set('limousine-accounts', { data: { data: [{ id: 'a', company_name: 'Acme' }] } });
  const key = 'limousine-account-master-rates';
  const idle = { isPending: true, isLoading: false, fetchStatus: 'idle' };
  responses.set(key, idle);
  const { container, rerender } = render(<MasterRates />);
  const busy = () => container.querySelector('[aria-busy="true"]');
  expect(busy()).toBeNull();

  fireEvent.change(screen.getByLabelText('Account'), { target: { value: 'a' } });
  expect(busy()).toBeNull();
  expect(screen.queryByText('No rate periods')).toBeNull();

  responses.set(key, { isPending: true, isLoading: true, fetchStatus: 'fetching' });
  rerender(<MasterRates />);
  expect(busy()?.textContent).toContain('Loading rate periods');
  expect(screen.queryByText('No rate periods')).toBeNull();

  responses.set(key, { isPending: false, isLoading: false, data: { data: [] } });
  rerender(<MasterRates />);
  expect(busy()).toBeNull();
  expect(screen.getByText('No rate periods')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});
