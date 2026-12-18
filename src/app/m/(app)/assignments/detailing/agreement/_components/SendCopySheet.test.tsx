/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SendCopySheet from './SendCopySheet';

afterEach(cleanup);

const send = () => screen.getByRole('button', { name: 'Send copy' });

describe('SendCopySheet', () => {
  it('sends the prefilled addresses, lower-cased and de-duplicated', () => {
    const onSend = vi.fn();
    render(<SendCopySheet open initialEmails={['Lim@Example.com', 'lim@example.com']} onCancel={vi.fn()} onSend={onSend} />);
    fireEvent.click(send());
    expect(onSend).toHaveBeenCalledWith(['lim@example.com']);
  });

  it('refuses a blank or invalid address and says so', () => {
    const onSend = vi.fn();
    render(<SendCopySheet open initialEmails={[]} onCancel={vi.fn()} onSend={onSend} />);
    fireEvent.click(send());
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'not-an-email' } });
    fireEvent.click(send());
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getAllByText(/email/i).length).toBeGreaterThan(1);
  });

  it('adds rows up to three', () => {
    render(<SendCopySheet open initialEmails={['a@x.com']} onCancel={vi.fn()} onSend={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add another' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add another' }));
    expect(screen.getAllByRole('textbox')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: '+ Add another' })).not.toBeInTheDocument();
  });

  it('shows the server error, and stays open while sending', () => {
    const onCancel = vi.fn();
    render(<SendCopySheet open busy initialEmails={['a@x.com']} error="Mail server down" onCancel={onCancel} onSend={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Mail server down');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();
  });
});
