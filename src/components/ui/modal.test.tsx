// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import Modal from './modal';
import ModalFooter from './ModalFooter';
import { modalTitle } from './dialogClose';

afterEach(cleanup);

function renderModal(props: Partial<React.ComponentProps<typeof Modal>> = {}) {
  const onClose = vi.fn();
  const onSave = vi.fn();
  render(
    <Modal
      open
      onClose={onClose}
      title="Edit job · SBA1234A"
      footer={<ModalFooter primaryLabel="Save" onPrimary={onSave} />}
      {...props}
    >
      <input aria-label="Plate" />
    </Modal>,
  );
  return { onClose, onSave };
}

const backdropOf = (dialog: HTMLElement) => dialog.parentElement as HTMLElement;

describe('Modal standard', () => {
  it('names the dialog from its title', () => {
    renderModal();
    expect(screen.getByRole('dialog', { name: 'Edit job · SBA1234A' })).toBeTruthy();
  });

  it('focuses the first field, not the X', () => {
    renderModal();
    expect(document.activeElement).toBe(screen.getByLabelText('Plate'));
  });

  it('closes on Escape', () => {
    const { onClose } = renderModal();
    fireEvent.keyDown(screen.getByLabelText('Plate'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a backdrop click', () => {
    const { onClose } = renderModal();
    fireEvent.click(backdropOf(screen.getByRole('dialog')));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has one close control in the header (the X) and Cancel left of the primary', () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByRole('button', { name: /close/i })).toHaveLength(1);
    const footer = dialog.querySelector('[data-modal-footer]') as HTMLElement;
    const labels = within(footer).getAllByRole('button').map((b) => b.textContent);
    expect(labels).toEqual(['Cancel', 'Save']);
  });

  it('footer Cancel closes a clean modal', () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Modal dirty guard', () => {
  it('asks before closing on Escape and stays open on "Keep editing"', () => {
    const { onClose } = renderModal({ dirty: true });
    fireEvent.keyDown(screen.getByLabelText('Plate'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    const confirm = screen.getByRole('dialog', { name: 'Discard changes?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep editing' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull();
  });

  it('Escape on the confirmation closes only the confirmation', () => {
    const { onClose } = renderModal({ dirty: true });
    fireEvent.keyDown(screen.getByLabelText('Plate'), { key: 'Escape' });
    const confirm = screen.getByRole('dialog', { name: 'Discard changes?' });
    fireEvent.keyDown(within(confirm).getByRole('button', { name: 'Keep editing' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull();
  });

  it('closes after "Discard" from a backdrop click', () => {
    const { onClose } = renderModal({ dirty: true });
    fireEvent.click(backdropOf(screen.getByRole('dialog', { name: 'Edit job · SBA1234A' })));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('guards the footer Cancel and the X too', () => {
    const { onClose } = renderModal({ dirty: true });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog', { name: 'Discard changes?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('dialog', { name: 'Discard changes?' })).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('modalTitle', () => {
  it('formats "Verb noun · PLATE"', () => {
    expect(modalTitle('Edit job', 'sba1234a')).toBe('Edit job · SBA1234A');
  });
  it('drops the plate when unknown', () => {
    expect(modalTitle('Log accident', null)).toBe('Log accident');
    expect(modalTitle('Log accident', '  ')).toBe('Log accident');
  });
});
