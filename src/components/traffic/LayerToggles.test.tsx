// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LayerToggles } from './LayerToggles';

const LAYERS = { bands: true, incidents: false, cameras: false, fleet: true, heatmap: false };

describe('LayerToggles', () => {
  it('exposes each layer on/off state via aria-pressed and toggles on click', () => {
    const onToggle = vi.fn();
    render(
      <LayerToggles layers={LAYERS} onToggle={onToggle} incidentsCount={3} fleetCount={undefined}
        isLoading={false} isError={false} datamallConfigured dataUpdatedAt={0} />,
    );
    expect(screen.getByRole('button', { name: 'Congestion' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Incidents · 3' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Cameras' }));
    expect(onToggle).toHaveBeenCalledWith('cameras');
  });
});
