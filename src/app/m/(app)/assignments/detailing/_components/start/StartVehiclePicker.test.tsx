// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import StartVehiclePicker from './StartVehiclePicker';

afterEach(cleanup);

function renderPicker() {
  const onPick = vi.fn();
  const onClose = vi.fn();
  render(
    <StartVehiclePicker
      isOpen
      onClose={onClose}
      customer={{ vehicleNumber: 'GBN2441A', vehicleModel: 'Toyota Hiace' }}
      replacement={{ vehicleNumber: 'GBR1001R', vehicleModel: '' }}
      onPick={onPick}
    />,
  );
  return { onPick, onClose };
}

describe('StartVehiclePicker', () => {
  it('offers both plates and reports the chosen role', () => {
    const { onPick } = renderPicker();
    expect(screen.getByText('GBN2441A')).toBeTruthy();
    expect(screen.getByText('GBR1001R')).toBeTruthy();
    fireEvent.click(screen.getByText('GBR1001R'));
    expect(onPick).toHaveBeenCalledWith('REPLACEMENT');
    fireEvent.click(screen.getByText('GBN2441A'));
    expect(onPick).toHaveBeenCalledWith('USER');
  });

  it('Not now closes without a pick', () => {
    const { onPick, onClose } = renderPicker();
    fireEvent.click(screen.getByText('Not now'));
    expect(onClose).toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
  });
});
