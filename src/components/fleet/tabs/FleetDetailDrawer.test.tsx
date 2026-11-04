// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import FleetDetailDrawer from './FleetDetailDrawer';
import type { FleetVehicle } from './fleetListingTypes';

vi.mock('./FleetDetailBody', () => ({ default: () => <div data-testid="body" /> }));

const V = { id: 'v1', vehicleNumber: 'SBA 1234A', model: 'Corolla', customerName: 'Acme' } as unknown as FleetVehicle;

afterEach(cleanup);

describe('FleetDetailDrawer header', () => {
  it('keeps production\'s title and context and links to the vehicle\'s history', () => {
    render(<FleetDetailDrawer vehicles={[V]} openId="v1" onClose={vi.fn()} handleSave={vi.fn()} canEdit={() => true} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Vehicle details/)).toBeTruthy();
    expect(within(dialog).getByText(/Corolla · Acme/)).toBeTruthy();
    const link = within(dialog).getByRole('link', { name: 'Vehicle history' });
    expect(link.getAttribute('href')).toBe('/vehicle-history?vehicle=SBA%201234A');
  });

  it('renders nothing when no vehicle is open', () => {
    render(<FleetDetailDrawer vehicles={[V]} openId={null} onClose={vi.fn()} handleSave={vi.fn()} canEdit={() => true} />);
    expect(screen.queryByRole('link', { name: 'Vehicle history' })).toBeNull();
  });
});
