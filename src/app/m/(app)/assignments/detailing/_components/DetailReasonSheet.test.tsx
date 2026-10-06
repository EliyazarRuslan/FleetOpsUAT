/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import DetailReasonSheet from './DetailReasonSheet';

afterEach(cleanup);

const renderSheet = (props: Partial<React.ComponentProps<typeof DetailReasonSheet>> = {}) => {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  render(<DetailReasonSheet open count={3} initial="" onCancel={onCancel} onSave={onSave} {...props} />);
  return { onSave, onCancel };
};

describe('DetailReasonSheet', () => {
  it('keeps Save disabled until the reason has 10 characters, then passes it trimmed', () => {
    const { onSave } = renderSheet();
    expect(screen.getByRole('dialog', { name: /extra details/i })).toBeInTheDocument();
    expect(screen.getByText(/you entered 3 details/i)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: /^save$/i });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/what were the extra details/i), { target: { value: 'too shor' } });
    expect(screen.getByText('2 more characters needed')).toBeInTheDocument();
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/what were the extra details/i), { target: { value: '  3 sub jobs done  ' } });
    expect(screen.getByText('15/500')).toBeInTheDocument();
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith('3 sub jobs done');
  });

  it('starts from the existing reason when editing', () => {
    renderSheet({ initial: 'customer added a second car' });
    expect(screen.getByLabelText(/what were the extra details/i)).toHaveValue('customer added a second car');
    expect(screen.getByRole('button', { name: /^save$/i })).toBeEnabled();
  });

  it('cancel calls onCancel without saving', () => {
    const { onSave, onCancel } = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('renders nothing when closed', () => {
    const { container } = render(<DetailReasonSheet open={false} count={2} initial="" onCancel={() => {}} onSave={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
