// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RoleRail from './RoleRail';

afterEach(cleanup);

const roles = [
  { key: 'super_admin', builtIn: true },
  { key: 'custom_ops', label: 'Ops lead', builtIn: false },
];

function renderRail(lifecycleBlocked: boolean) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RoleRail roles={roles} selected="custom_ops" onSelect={() => undefined} lifecycleBlocked={lifecycleBlocked} />
    </QueryClientProvider>,
  );
}

describe('RoleRail role lifecycle', () => {
  it('asks for confirmation before deleting a role when nothing is unsaved', () => {
    renderRail(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete role Ops lead' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('refuses to delete while access edits are unsaved, so Save cannot write them back', () => {
    renderRail(true);
    fireEvent.click(screen.getByRole('button', { name: 'Delete role Ops lead' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Save or discard your access changes before deleting or hiding a role.')).toBeTruthy();
  });
});
