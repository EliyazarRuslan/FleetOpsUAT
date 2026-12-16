// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import UserDetailHeader from './UserDetailHeader';

afterEach(cleanup);

it('returns to the Users section with a single interactive link', () => {
  render(<UserDetailHeader target={{
    id: 42, email: 'user@example.com', full_name: 'Test User', first_name: null, last_name: null,
    phone: null, role: 'cce', roles: ['cce'], branch_id: null, status: 'active',
    must_change_password: false, last_login_at: null, created_at: '2026-01-01',
    failed_login_count: 0, locked_until: null,
  }} />);
  const back = screen.getByRole('link', { name: /back to users/i });
  expect(back.getAttribute('href')).toBe('/settings?section=users');
  expect(back.querySelector('button')).toBeNull();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Test User');
});
