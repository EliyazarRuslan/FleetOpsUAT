// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import StartMileageSheet from './StartMileageSheet';

afterEach(cleanup);

function renderSheet(overrides: Partial<Parameters<typeof StartMileageSheet>[0]> = {}) {
  const onStart = vi.fn();
  render(
    <StartMileageSheet
      isOpen
      onClose={vi.fn()}
      vehicleNumber="GBN2441A"
      lastServiceKm={79858}
      lastServiceDate="2026-03-05"
      nextServiceKm={89858}
      previousKm={null}
      starting={false}
      serverError=""
      onStart={onStart}
      {...overrides}
    />,
  );
  const input = screen.getByRole('textbox') as HTMLInputElement;
  const start = screen.getByRole('button', { name: 'Start Job' }) as HTMLButtonElement;
  return { onStart, input, start };
}

describe('StartMileageSheet', () => {
  it('keeps Start locked until a reading is entered', () => {
    const { start } = renderSheet();
    expect(start.disabled).toBe(true);
  });

  it('rejects a reading below the last servicing mileage', () => {
    const { input, start, onStart } = renderSheet();
    fireEvent.change(input, { target: { value: '79000' } });
    expect(screen.getByRole('alert').textContent).toMatch(/79,858/);
    expect(start.disabled).toBe(true);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onStart).not.toHaveBeenCalled();
  });

  it('strips non-digits and starts with the numeric reading', () => {
    const { input, start, onStart } = renderSheet();
    fireEvent.change(input, { target: { value: '84,858 km' } });
    expect(input.value).toBe('84858');
    expect(screen.getByText('Next service in 5,000 km')).toBeTruthy();
    expect(start.disabled).toBe(false);
    fireEvent.click(start);
    expect(onStart).toHaveBeenCalledWith(84858);
  });

  it('accepts any reading when the vehicle has no service record', () => {
    const { input, onStart } = renderSheet({ lastServiceKm: null, nextServiceKm: null });
    fireEvent.change(input, { target: { value: '12' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onStart).toHaveBeenCalledWith(12);
  });

  it('surfaces a server rejection', () => {
    renderSheet({ serverError: 'Current mileage cannot be less than the last servicing mileage (80,000 km)' });
    expect(screen.getByRole('alert').textContent).toMatch(/80,000/);
  });
});
