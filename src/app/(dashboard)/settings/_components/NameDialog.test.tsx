// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import NameDialog from './NameDialog';

afterEach(cleanup);

function renderDialog(props: Partial<React.ComponentProps<typeof NameDialog>> = {}) {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  render(
    <NameDialog
      open
      onClose={onClose}
      title="Add workshop"
      label="Workshop name"
      minLength={2}
      primaryLabel="Add workshop"
      saving={false}
      onSubmit={onSubmit}
      {...props}
    />,
  );
  const field = screen.getByLabelText(/Workshop name|Name/) as HTMLInputElement;
  const primary = () => screen.getByRole('button', { name: props.primaryLabel ?? 'Add workshop' }) as HTMLButtonElement;
  return { onSubmit, onClose, field, primary };
}

describe('NameDialog', () => {
  it('adds: disabled until a name is typed, then submits it trimmed', () => {
    const { field, primary, onSubmit } = renderDialog();
    expect(primary().disabled).toBe(true);
    expect(screen.getByText('Enter a name')).toBeTruthy();
    fireEvent.change(field, { target: { value: '  VICOM  ' } });
    expect(primary().disabled).toBe(false);
    fireEvent.click(primary());
    expect(onSubmit).toHaveBeenCalledWith('VICOM');
  });

  it('edits: opens with the current name and saves only a change', () => {
    const { field, primary, onSubmit } = renderDialog({ title: 'Rename workshop', initial: 'VICOM', primaryLabel: 'Save changes' });
    expect(field.value).toBe('VICOM');
    expect(primary().disabled).toBe(true);
    fireEvent.change(field, { target: { value: 'VICOM (SIN MING)' } });
    fireEvent.click(primary());
    expect(onSubmit).toHaveBeenCalledWith('VICOM (SIN MING)');
  });

  it('uppercases as you type when the list stores uppercase names', () => {
    const { field } = renderDialog({ label: 'Name', uppercase: true });
    fireEvent.change(field, { target: { value: 'jane tan' } });
    expect(field.value).toBe('JANE TAN');
  });

  it('asks before discarding a typed name', () => {
    const { field, onClose } = renderDialog();
    fireEvent.change(field, { target: { value: 'VICOM' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Discard changes?' })).toBeTruthy();
  });

  it('shows a save error from the server', () => {
    renderDialog({ error: 'Workshop already exists' });
    expect(screen.getByText('Workshop already exists')).toBeTruthy();
  });
});
