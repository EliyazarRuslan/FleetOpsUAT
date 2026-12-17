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
  it('creates and displays a Disposal step with only a location description', () => {
    render(<RouteItinerary />);
    fireEvent.click(screen.getByRole('radio', { name: 'Disposal' }));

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

  it('offers four mutually exclusive step types on a Disposal and a separate Route area', () => {
    render(<RouteItinerary />);
    fireEvent.click(screen.getByRole('radio', { name: 'Disposal' }));

    const stepOptions = within(screen.getByRole('radiogroup', { name: 'Step' })).getAllByRole('radio');
    expect(stepOptions.map((option) => option.textContent)).toEqual(['Pickup', 'Drop-off', 'Stop', 'Wait']);
    expect(stepOptions[0].getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Route')).toBeTruthy();
    expect(screen.getByLabelText('Empty route')).toBeTruthy();
  });

  it('offers only Pickup and Drop-off on a Transfer', () => {
    render(<RouteItinerary />);

    const stepOptions = within(screen.getByRole('radiogroup', { name: 'Step' })).getAllByRole('radio');
    expect(stepOptions.map((option) => option.textContent)).toEqual(['Pickup', 'Drop-off']);
  });

  it('uses one Transfer schedule for every step, shown once above the route', () => {
    const onChange = vi.fn();
    render(<RouteItinerary onChange={onChange} />);

    // Steps need only a location — the schedule can be set before or after.
    fireEvent.change(screen.getByLabelText('Location Description'), { target: { value: 'Hotel' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Step' })).getByRole('radio', { name: 'Drop-off' }));
    fireEvent.change(screen.getByLabelText('Location Description'), { target: { value: 'Office' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    fireEvent.change(screen.getByLabelText('PU Date'), { target: { value: '2026-12-09' } });
    fireEvent.change(screen.getByLabelText('PU Time'), { target: { value: '1300' } });
    fireEvent.change(screen.getByLabelText('DO Time'), { target: { value: '1500' } });

    expect(screen.getByLabelText('Job schedule').textContent).toBe('PU: 2026-12-09 1300hrs · DO: 1500hrs');
    const itinerary = screen.getByRole('list', { name: 'Route itinerary' });
    expect(within(itinerary).queryByText(/^PU:/)).toBeNull();
    expect(within(itinerary).getByRole('heading', { name: '1. Pickup' })).toBeTruthy();
    expect(within(itinerary).getByRole('heading', { name: '2. Drop-off' })).toBeTruthy();

    const { steps } = onChange.mock.calls.at(-1)![0];
    expect(steps.map((s: { pickupDate: string; pickupTime: string; dropoffTime: string }) => [s.pickupDate, s.pickupTime, s.dropoffTime]))
      .toEqual([['2026-12-09', '1300', ''], ['2026-12-09', '1300', '1500']]);
  });

  it('turns Disposal Stops into Pickups and hides Waits on a Transfer, keeping them for Disposal', () => {
    const onChange = vi.fn();
    render(<RouteItinerary onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Disposal' }));
    fireEvent.change(screen.getByLabelText('PU Date'), { target: { value: '2026-12-09' } });
    fireEvent.change(screen.getByLabelText('PU Time'), { target: { value: '1300' } });
    for (const [stepType, place] of [['Stop', 'Mall'], ['Wait', 'Lobby']]) {
      fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Step' })).getByRole('radio', { name: stepType }));
      fireEvent.change(screen.getByLabelText('Location Description'), { target: { value: place } });
      fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    }

    fireEvent.click(screen.getByRole('radio', { name: 'Transfer' }));
    let itinerary = screen.getByRole('list', { name: 'Route itinerary' });
    expect(within(itinerary).getAllByRole('heading').map((h) => h.textContent)).toEqual(['1. Pickup']);
    expect(onChange.mock.calls.at(-1)![0].steps.map((s: { type: string }) => s.type)).toEqual(['Pickup']);

    fireEvent.click(screen.getByRole('radio', { name: 'Disposal' }));
    itinerary = screen.getByRole('list', { name: 'Route itinerary' });
    expect(within(itinerary).getAllByRole('heading').map((h) => h.textContent)).toEqual(['1. Stop', '2. Wait']);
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
    expect(unassigned.className).toContain('bg-[var(--status-warning-bg)]');
    fireEvent.click(farmOutAssigned);
    expect(farmOutAssigned.getAttribute('aria-checked')).toBe('true');
    expect(farmOutAssigned.className).toContain('bg-[var(--status-info-bg)]');
    const assigned = screen.getByRole('radio', { name: 'Assigned' });
    fireEvent.click(assigned);
    expect(assigned.className).toContain('bg-[var(--status-success-bg)]');
    expect(statuses.filter((status) => status.getAttribute('aria-checked') === 'true')).toHaveLength(1);

    const statusHeading = screen.getByRole('heading', { name: 'Status' });
    const routeHeading = screen.getByRole('heading', { name: 'Route Information' });
    expect(statusHeading.compareDocumentPosition(routeHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('offers no Completed status on a new job', () => {
    render(<RouteItinerary status="Assigned" />);
    const statuses = within(screen.getByRole('radiogroup', { name: 'Status' })).getAllByRole('radio');
    expect(statuses.map((s) => s.textContent)).toEqual(['Unassigned', 'Assigned', 'Farm-Out Assigned']);
  });

  it('Edit Job: Completed is pickable once Assigned and undone by picking it again', () => {
    const onToggle = vi.fn();
    const { rerender } = render(<RouteItinerary status="Assigned" completion={{ completed: false, saved: false, canComplete: true, onToggle }} />);
    const group = screen.getByRole('radiogroup', { name: 'Status' });
    expect(within(group).getAllByRole('radio').map((s) => s.textContent)).toEqual(['Unassigned', 'Assigned', 'Farm-Out Assigned', 'Completed']);
    fireEvent.click(screen.getByRole('radio', { name: 'Completed' }));
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(<RouteItinerary status="Assigned" completion={{ completed: true, saved: false, canComplete: true, onToggle }} />);
    expect(screen.getByRole('radio', { name: 'Completed' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Assigned' }).getAttribute('aria-checked')).toBe('false');
    fireEvent.click(screen.getByRole('radio', { name: 'Assigned' }));
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it('Edit Job: Completed cannot be picked while Unassigned, and a Completed job stays Completed', () => {
    const onToggle = vi.fn();
    const { rerender } = render(<RouteItinerary status="Unassigned" completion={{ completed: false, saved: false, canComplete: false, onToggle }} />);
    const completed = screen.getByRole('radio', { name: 'Completed' });
    expect(completed.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(completed);
    expect(onToggle).not.toHaveBeenCalled();

    rerender(<RouteItinerary status="Assigned" completion={{ completed: true, saved: true, canComplete: true, onToggle }} />);
    expect(screen.getByRole('radio', { name: 'Completed' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Completed' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Assigned' }));
    expect(onToggle).not.toHaveBeenCalled();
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

  it('requires pickup date and time on a Disposal step while leaving drop-off time optional', () => {
    render(<RouteItinerary />);
    fireEvent.click(screen.getByRole('radio', { name: 'Disposal' }));

    expect(screen.getByLabelText('PU Date').hasAttribute('required')).toBe(true);
    expect(screen.getByLabelText('PU Time').hasAttribute('required')).toBe(true);
    expect(screen.getByLabelText('DO Time').hasAttribute('required')).toBe(false);
    fireEvent.change(screen.getByLabelText('Location Description'), { target: { value: 'Airport' } });
    expect(screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled')).toBe(true);
  });

  it('accepts 24-hour HHMM times and rejects invalid times on a Disposal step', () => {
    render(<RouteItinerary />);
    fireEvent.click(screen.getByRole('radio', { name: 'Disposal' }));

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
