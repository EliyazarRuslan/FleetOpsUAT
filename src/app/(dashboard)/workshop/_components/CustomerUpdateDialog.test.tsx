// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import CustomerUpdateDialog from './CustomerUpdateDialog';

afterEach(cleanup);

const job = {
  id: 'w1', workshopName: 'BORNEO MOTORS', status: 'ONGOING', estimatedReadyAt: null, notes: 'Brake pads',
  vehicle: { vehicleNumber: 'SNC1A' },
};

describe('CustomerUpdateDialog', () => {
  it('previews the message and sends only on confirm', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    const onClose = vi.fn();
    render(<CustomerUpdateDialog job={job} onClose={onClose} />);

    const preview = screen.getByLabelText('Message preview');
    expect(preview.textContent).toContain('Vehicle: SNC1A');
    expect(preview.textContent).toContain('Status: Repair in progress');
    expect(preview.textContent).toContain('Notes: Brake pads');
    expect(open).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
    expect(open).toHaveBeenCalledWith(expect.stringContaining('https://wa.me/?text='), '_blank', 'noopener,noreferrer');
    expect(onClose).toHaveBeenCalled();
    open.mockRestore();
    fetchMock.mockRestore();
  });
});
