// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RouteItinerary from './RouteItinerary';

const addressSuggestions = [
  { address: '1 Example Street SINGAPORE 123456', postal: '123456' },
];

vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: { queryKey: readonly unknown[]; enabled?: boolean }) => options.queryKey[0] === 'limousine-route-flight-status'
    ? {
      data: options.enabled ? {
        flight: 'SQ123',
        arrival: { airport: 'SIN', terminal: null, gate: null, scheduled: '2026-11-03 09:00', estimated: '2026-11-03 10:00', actual: null, delayMin: 60 },
      } : undefined,
      isSuccess: options.enabled,
      isFetching: false,
      isError: false,
      error: null,
    }
    : { data: { success: true, data: addressSuggestions }, isSuccess: true, isFetching: false, isError: false, error: null },
}));

vi.mock('@/hooks/useDebounced', () => ({
  useDebounced: (value: string) => value,
}));

afterEach(cleanup);

describe('RouteItinerary', () => {
  it('creates and displays an itinerary step with only a location description', () => {
    render(<RouteItinerary />);

    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Step' })).getByRole('radio', { name: 'Stop' }));
    fireEvent.change(screen.getByLabelText('PU Date'), { target: { value: '2026-11-03' } });
    fireEvent.change(screen.getByLabelText('PU Time'), { target: { value: '0930' } });
    fireEvent.change(screen.getByLabelText('Location Description'), { target: { value: 'Client office' } });
    fireEvent.change(screen.getByLabelText('Notes (optional)'), { target: { value: 'Use loading bay' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    const itinerary = screen.getByRole('list', { name: 'Route itinerary' });
    expect(within(itinerary).getByRole('heading', { name: '1. Stop' })).toBeTruthy();
    expect(within(itinerary).getByText('PU: 2026-11-03 0930hrs')).toBeTruthy();
    expect(within(itinerary).getByText('Location Description:')).toBeTruthy();
    expect(within(itinerary).getByText('Client office')).toBeTruthy();
    expect(within(itinerary).getByText('Street Address:')).toBeTruthy();
    expect(within(itinerary).getByText('ZIP/POS:')).toBeTruthy();
    expect(within(itinerary).getByText('Notes:')).toBeTruthy();
    expect(within(itinerary).getByText('Use loading bay')).toBeTruthy();
    expect((screen.getByLabelText('Location Description') as HTMLInputElement).value).toBe('');
  });

  it('switches between address and airport details and requires airport name and flight', () => {
    render(<RouteItinerary />);

    const locationType = screen.getByRole('radiogroup', { name: 'Route information type' });
    expect(within(locationType).getByRole('radio', { name: 'Address' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(within(locationType).getByRole('radio', { name: 'Airport' }));

    expect(screen.queryByLabelText('Location Description')).toBeNull();
    const airportName = screen.getByLabelText('Airport Name');
    const flight = screen.getByLabelText('Flight');
    const eta = screen.getByLabelText('ETA');
    expect(airportName.parentElement?.parentElement).toBe(flight.parentElement?.parentElement);
    expect(airportName.parentElement?.parentElement).toBe(eta.parentElement?.parentElement);
    expect(airportName.parentElement?.parentElement?.className).toContain('grid-cols-3');
    fireEvent.change(screen.getByLabelText('PU Date'), { target: { value: '2026-11-03' } });
    fireEvent.change(screen.getByLabelText('PU Time'), { target: { value: '0930' } });
    fireEvent.change(screen.getByLabelText('Airport Name'), { target: { value: 'Changi Airport' } });
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true);

    fireEvent.change(screen.getByLabelText('Flight'), { target: { value: 'sq123' } });
    expect((screen.getByLabelText('Flight') as HTMLInputElement).value).toBe('SQ123');
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    const itinerary = screen.getByRole('list', { name: 'Route itinerary' });
    expect(within(itinerary).getByText('Airport Name:')).toBeTruthy();
    expect(within(itinerary).getByText('Changi Airport')).toBeTruthy();
    expect(within(itinerary).getByText('Flight:')).toBeTruthy();
    expect(within(itinerary).getByText('SQ123')).toBeTruthy();
    expect(within(locationType).getByRole('radio', { name: 'Address' }).getAttribute('aria-checked')).toBe('true');
  });

  it('automatically shows the best available arrival ETA beside Flight', () => {
    render(<RouteItinerary />);

    fireEvent.click(screen.getByRole('radio', { name: 'Airport' }));
    fireEvent.change(screen.getByLabelText('Airport Name'), { target: { value: 'Changi Airport' } });
    fireEvent.change(screen.getByLabelText('PU Date'), { target: { value: '2026-11-03' } });
    fireEvent.change(screen.getByLabelText('PU Time'), { target: { value: '0930' } });
    fireEvent.change(screen.getByLabelText('Flight'), { target: { value: 'SQ123' } });

    expect(screen.getByLabelText('ETA').textContent).toBe('2026-11-03 10:00 (Estimated)');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    const itinerary = screen.getByRole('list', { name: 'Route itinerary' });
    expect(within(itinerary).getByText('ETA (reference):')).toBeTruthy();
    expect(within(itinerary).getByText('2026-11-03 10:00 (Estimated)')).toBeTruthy();
  });

  it('offers four mutually exclusive step type options and a separate Route area', () => {
    render(<RouteItinerary />);

    const stepOptions = within(screen.getByRole('radiogroup', { name: 'Step' })).getAllByRole('radio');
    expect(stepOptions.map((option) => option.textContent)).toEqual(['Pickup', 'Drop-off', 'Stop', 'Wait']);
    expect(stepOptions[0].getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Route')).toBeTruthy();
    expect(screen.getByLabelText('Empty route')).toBeTruthy();
  });

  it('places the PU/DO time row above Location Type and the remaining route details', () => {
    render(<RouteItinerary />);

    const statusHeading = screen.getByRole('heading', { name: 'Status' });
    const serviceType = screen.getByRole('radiogroup', { name: 'Service Type' });
    const pickupDate = screen.getByLabelText('PU Date');
    const pickupTime = screen.getByLabelText('PU Time');
    const dropoffTime = screen.getByLabelText('DO Time');
    const locationType = screen.getByRole('radiogroup', { name: 'Route information type' });
    const locationDescription = screen.getByLabelText('Location Description');
    const notes = screen.getByLabelText('Notes (optional)');
    const step = screen.getByRole('radiogroup', { name: 'Step' });
    const timeRow = pickupDate.parentElement?.parentElement;
    expect(statusHeading.compareDocumentPosition(serviceType) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(serviceType.compareDocumentPosition(pickupDate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pickupDate.compareDocumentPosition(pickupTime) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pickupTime.compareDocumentPosition(dropoffTime) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(timeRow?.className).toContain('grid-cols-3');
    expect(timeRow).toBe(pickupTime.parentElement?.parentElement);
    expect(timeRow).toBe(dropoffTime.parentElement?.parentElement);
    expect(dropoffTime.compareDocumentPosition(locationType) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(locationType.compareDocumentPosition(locationDescription) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(locationDescription.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(notes.compareDocumentPosition(step) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('offers Disposal and Transfer as mutually exclusive service types', () => {
    render(<RouteItinerary />);

    expect(screen.getByRole('heading', { name: 'Service Type' })).toBeTruthy();
    const options = within(screen.getByRole('radiogroup', { name: 'Service Type' })).getAllByRole('radio');
    expect(options.map((option) => option.textContent)).toEqual(['Disposal', 'Transfer']);
    expect(screen.getByRole('radio', { name: 'Transfer' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Disposal' }));
    expect(screen.getByRole('radio', { name: 'Disposal' }).getAttribute('aria-checked')).toBe('true');
    expect(options.filter((option) => option.getAttribute('aria-checked') === 'true')).toHaveLength(1);
  });

  it('shows the assignment status selector above Route Information', () => {
    render(<RouteItinerary />);

    const statusGroup = screen.getByRole('radiogroup', { name: 'Status' });
    const statuses = within(statusGroup).getAllByRole('radio');
    expect(statuses.map((status) => status.textContent)).toEqual(['Unassigned', 'Assigned', 'Farm-Out Assigned']);
    const unassigned = screen.getByRole('radio', { name: 'Unassigned' });
    const farmOutAssigned = screen.getByRole('radio', { name: 'Farm-Out Assigned' });
    expect(unassigned.getAttribute('aria-checked')).toBe('true');
    expect(unassigned.className).toContain('bg-[var(--color-danger)]');
    fireEvent.click(farmOutAssigned);
    expect(farmOutAssigned.getAttribute('aria-checked')).toBe('true');
    expect(farmOutAssigned.className).toContain('bg-[var(--color-success)]');
    expect(statuses.filter((status) => status.getAttribute('aria-checked') === 'true')).toHaveLength(1);

    const statusHeading = screen.getByRole('heading', { name: 'Status' });
    const routeHeading = screen.getByRole('heading', { name: 'Route Information' });
    expect(statusHeading.compareDocumentPosition(routeHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('fills street address from an exact postal code match', async () => {
    render(<RouteItinerary />);

    fireEvent.change(screen.getByLabelText('ZIP/POS'), { target: { value: '123456' } });

    expect(await screen.findByDisplayValue('1 Example Street SINGAPORE 123456')).toBeTruthy();
  });

  it('requires at least one of the location fields before adding a step', () => {
    render(<RouteItinerary />);

    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('PU Date'), { target: { value: '2026-11-03' } });
    fireEvent.change(screen.getByLabelText('PU Time'), { target: { value: '0930' } });
    fireEvent.change(screen.getByLabelText('Street Address'), { target: { value: '1 Example Street' } });
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(false);
  });

  it('requires pickup date and time while leaving drop-off time optional', () => {
    render(<RouteItinerary />);

    expect(screen.getByLabelText('PU Date').hasAttribute('required')).toBe(true);
    expect(screen.getByLabelText('PU Time').hasAttribute('required')).toBe(true);
    expect(screen.getByLabelText('DO Time').hasAttribute('required')).toBe(false);
    fireEvent.change(screen.getByLabelText('Location Description'), { target: { value: 'Airport' } });
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true);
  });

  it('accepts 24-hour HHMM times and rejects invalid times', () => {
    render(<RouteItinerary />);

    const pickupTime = screen.getByLabelText('PU Time') as HTMLInputElement;
    expect(pickupTime.getAttribute('inputmode')).toBe('numeric');
    fireEvent.change(pickupTime, { target: { value: '2460' } });
    expect(pickupTime.value).toBe('2460');
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true);

    fireEvent.change(pickupTime, { target: { value: '2359' } });
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(screen.getByLabelText('PU Date'), { target: { value: '2026-11-03' } });
    fireEvent.change(screen.getByLabelText('Location Description'), { target: { value: 'Airport' } });
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(false);

    fireEvent.change(screen.getByLabelText('DO Time'), { target: { value: '2400' } });
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true);
  });
});
