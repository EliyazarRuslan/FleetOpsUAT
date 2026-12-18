// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import FileDropPanel, { acceptsFile } from './FileDropPanel';

afterEach(cleanup);

const pdf = (name = 'a.pdf') => new File(['%PDF-'], name, { type: 'application/pdf' });
const png = (name = 'b.png') => new File(['x'], name, { type: 'image/png' });
const drag = (files: File[] = []) => ({ dataTransfer: { types: ['Files'], files, dropEffect: 'none' } });

function setup(props: Partial<Parameters<typeof FileDropPanel>[0]> = {}) {
  const onFiles = vi.fn();
  render(<FileDropPanel accept="application/pdf,image/*" title="Drop files here" hint="PDF or photos" onFiles={onFiles} {...props} />);
  const panel = screen.getByText('Drop files here').closest('[data-drag]') as HTMLElement;
  return { onFiles, panel };
}

describe('FileDropPanel', () => {
  it('passes every dropped file on', () => {
    const { onFiles, panel } = setup();
    const files = [pdf(), png()];
    fireEvent.drop(panel, drag(files));
    expect(onFiles).toHaveBeenCalledWith(files);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('stays in the dragging state until every nested dragenter has left', () => {
    const { panel } = setup();
    fireEvent.dragEnter(panel, drag());
    fireEvent.dragEnter(panel, drag());
    expect(panel).toHaveAttribute('data-drag', 'true');
    fireEvent.dragLeave(panel, drag());
    expect(panel).toHaveAttribute('data-drag', 'true');
    fireEvent.dragLeave(panel, drag());
    expect(panel).toHaveAttribute('data-drag', 'false');
  });

  it('clears the dragging state on drop', () => {
    const { panel } = setup();
    fireEvent.dragEnter(panel, drag());
    fireEvent.drop(panel, drag([pdf()]));
    expect(panel).toHaveAttribute('data-drag', 'false');
  });

  it('ignores drags that carry no files', () => {
    const { panel } = setup();
    fireEvent.dragEnter(panel, { dataTransfer: { types: ['text/plain'] } });
    expect(panel).toHaveAttribute('data-drag', 'false');
  });

  it('opens the file dialog from a real Browse button', () => {
    setup();
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Browse files' }));
    expect(click).toHaveBeenCalled();
  });

  it('reflects multiple and accept on the input and passes picked files on', () => {
    const { onFiles } = setup({ multiple: false });
    const input = document.querySelector('input[type=file]') as HTMLInputElement;
    expect(input.multiple).toBe(false);
    expect(input.accept).toBe('application/pdf,image/*');
    fireEvent.change(input, { target: { files: [pdf()] } });
    expect(onFiles).toHaveBeenCalledWith([expect.objectContaining({ name: 'a.pdf' })]);
  });

  it('skips files outside accept and past maxFiles, says so on screen and reports them', () => {
    const onReject = vi.fn();
    const { onFiles, panel } = setup({ accept: 'application/pdf', maxFiles: 1, onReject });
    fireEvent.drop(panel, drag([png(), pdf('one.pdf'), pdf('two.pdf')]));
    expect(onFiles).toHaveBeenCalledWith([expect.objectContaining({ name: 'one.pdf' })]);
    expect(screen.getByRole('status')).toHaveTextContent('Skipped 2 files: 1 unsupported, 1 over the 1 file limit.');
    expect(onReject).toHaveBeenCalledWith([expect.objectContaining({ name: 'b.png' }), expect.objectContaining({ name: 'two.pdf' })]);
  });

  it('does not call onFiles when every file is rejected', () => {
    const { onFiles, panel } = setup({ accept: 'application/pdf' });
    fireEvent.drop(panel, drag([png()]));
    expect(onFiles).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Skipped 1 file: 1 unsupported.');
  });

  it('reports a repeated File past the cap', () => {
    const onReject = vi.fn();
    const { panel } = setup({ multiple: false, onReject });
    const same = pdf();
    fireEvent.drop(panel, drag([same, same]));
    expect(onReject).toHaveBeenCalledWith([same]);
  });

  it('keeps one file when multiple is off', () => {
    const { onFiles, panel } = setup({ multiple: false });
    fireEvent.drop(panel, drag([pdf('one.pdf'), pdf('two.pdf')]));
    expect(onFiles).toHaveBeenCalledWith([expect.objectContaining({ name: 'one.pdf' })]);
  });

  it('claims the drag even while disabled, so a drop never opens the file in the tab', () => {
    const { panel } = setup({ disabled: true });
    const event = new Event('dragover', { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { types: ['Files'], dropEffect: 'copy' } });
    panel.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect((event as unknown as { dataTransfer: { dropEffect: string } }).dataTransfer.dropEffect).toBe('none');
  });

  it('does nothing while disabled', () => {
    const { onFiles, panel } = setup({ disabled: true });
    fireEvent.dragEnter(panel, drag());
    fireEvent.drop(panel, drag([pdf()]));
    expect(panel).toHaveAttribute('data-drag', 'false');
    expect(onFiles).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Browse files' })).toBeDisabled();
  });
});

describe('acceptsFile', () => {
  it.each([
    ['application/pdf', pdf(), true],
    ['image/*', png(), true],
    ['image/*', pdf(), false],
    ['.PDF', new File(['x'], 'scan.pdf'), true],
    ['', png(), true],
  ])('%s', (accept, file, expected) => {
    expect(acceptsFile(file, accept)).toBe(expected);
  });
});
