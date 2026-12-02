/** @vitest-environment jsdom */
import React from 'react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { OverlayProvider } from '@/components/providers/OverlayProvider';
import { AccountMenu } from './AccountMenu';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(cleanup);

describe('AccountMenu', () => {
  it('links the User Guide to /guide in a new tab', () => {
    render(
      <OverlayProvider>
        <AccountMenu user={{ full_name: 'Test User', email: 'test@example.com', role: 'super_admin' }} />
      </OverlayProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    const link = screen.getByRole('menuitem', { name: 'User Guide' });
    expect(link).toHaveAttribute('href', '/guide');
    expect(link).toHaveAttribute('target', '_blank');
  });
});
