import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ account: vi.fn(), permissions: vi.fn() }));
vi.mock('@/server/sessionAccount', async (original) => ({ ...await original<object>(), getLinkedWebAccount: m.account }));
vi.mock('@/server/fieldPermissions', () => ({ getPermissionMap: m.permissions, isPolicyV2: () => true, explicitVerdict: () => false }));
import { requireMobileFinancialAction } from './financialAccess';
beforeEach(() => { vi.clearAllMocks(); m.permissions.mockResolvedValue(new Map()); });
it.each([null, { status: 'inactive', role: 'super_admin' }])('denies missing or inactive linked principals', async account => {
 m.account.mockResolvedValue(account);
 await expect(requireMobileFinancialAction({ email: 'a@b.com' }, 'customer-charges', 'waive', ['finance'])).rejects.toMatchObject({ status: 403 });
});
it('applies current roles and financial action policy', async () => {
 m.account.mockResolvedValue({ id: 1, email: 'a@b.com', status: 'active', role: 'driver', roles: 'driver' });
 await expect(requireMobileFinancialAction({ email: 'a@b.com' }, 'customer-charges', 'waive', ['finance'])).rejects.toMatchObject({ status: 403 });
 expect(m.permissions).toHaveBeenCalled();
});
it('preserves active super-admin access and supplies the linked audit actor', async () => {
 m.account.mockResolvedValue({ id: 42, email: 'a@b.com', status: 'active', role: 'super_admin', roles: 'super_admin' });
 await expect(requireMobileFinancialAction({ email: 'a@b.com' }, 'customer-charges', 'waive', ['finance'])).resolves.toMatchObject({ userId: 42 });
});
