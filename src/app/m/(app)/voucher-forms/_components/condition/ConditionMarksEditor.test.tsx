/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ConditionMarksEditor, { useConditionEditor } from './ConditionMarksEditor';
import { UNDO_WINDOW_MS } from './UndoToast';
import { useMarkPhotos } from './useMarkPhotos';
import { installPointerEvent, mark, stubSvgBox, uuid } from './conditionTestUtils';
import type { MarkView } from './markModel';

vi.mock('@/lib/offline/queue', () => ({ discardQueued: vi.fn(async () => undefined) }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: vi.fn() }));
vi.mock('@/lib/mobile/client', async (orig) => ({ ...(await orig<object>()), getMobileToken: () => 'tok' }));

beforeAll(() => {
  installPointerEvent();
  stubSvgBox(400, 200);
  URL.createObjectURL = vi.fn(() => 'blob:local');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Harness({ initial }: { initial: MarkView[] }) {
  const editor = useConditionEditor({ conditionId: uuid(99), initialMarks: initial });
  return (
    <>
      <ConditionMarksEditor diagramType="CAR" editor={editor} />
      <output data-testid="missing">{editor.missingPhotoIds.join(',')}</output>
      <output data-testid="count">{editor.marks.marks.length}</output>
    </>
  );
}

const svg = () => document.querySelector('svg[role="img"]') as SVGSVGElement;
const tapAt = (x: number, y: number) => {
  fireEvent.pointerDown(svg(), { pointerId: 1, clientX: x, clientY: y });
  fireEvent.pointerUp(svg(), { pointerId: 1, clientX: x, clientY: y });
};

describe('ConditionMarksEditor', () => {
  it('drops a fresh mark closed without saving', () => {
    render(<Harness initial={[]} />);
    tapAt(180, 124);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('count')).toHaveTextContent('0');
  });

  it('keyboard path: Add mark → Save puts focus on the new pin; Close returns it to the opener', async () => {
    vi.useFakeTimers();
    render(<Harness initial={[]} />);
    const add = screen.getByRole('button', { name: 'Add mark on Left view' });
    add.focus();
    fireEvent.click(add);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    act(() => {
      vi.runAllTimers();
    });
    expect(document.activeElement).toBe(add);
    add.focus();
    fireEvent.click(add);
    fireEvent.click(screen.getByRole('button', { name: 'Save mark' }));
    act(() => {
      vi.runAllTimers();
    });
    expect(document.activeElement).toHaveAttribute('data-pin');
  });

  it('saving a MAJOR without photo keeps it and exposes it as missing a photo', () => {
    render(<Harness initial={[]} />);
    tapAt(180, 124);
    fireEvent.click(screen.getByRole('radio', { name: /Major/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save · needs photo' }));
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    expect(screen.getByTestId('missing').textContent).toMatch(/[0-9a-f-]{36}/);
    expect(screen.getByText('Needs photo')).toBeInTheDocument();
  });

  it('delete shows an undo toast for 5 s; Undo restores the mark', () => {
    vi.useFakeTimers();
    render(<Harness initial={[mark(1), mark(2, { x: 0.7 })]} />);
    fireEvent.click(screen.getByRole('button', { name: /^1 · / }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    expect(screen.getByText('Mark 1 deleted')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByTestId('count')).toHaveTextContent('2');
    expect(screen.getByRole('button', { name: /^1 · Front door/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^2 · / }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    act(() => {
      vi.advanceTimersByTime(UNDO_WINDOW_MS);
    });
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('a baseline mark resolves from the sheet', () => {
    render(<Harness initial={[mark(1, { status: 'PRE_EXISTING', fromBaseline: true })]} />);
    fireEvent.click(screen.getByRole('button', { name: /^1 · / }));
    fireEvent.click(screen.getByRole('button', { name: /Repaired/ }));
    expect(screen.getByRole('button', { name: /^1 · .* · Repaired/ })).toBeInTheDocument();
  });
});

describe('useMarkPhotos', () => {
  const picked = { file: new File(['x'], 'a.jpg', { type: 'image/jpeg' }), previewUrl: 'blob:p', kind: 'image' as const };

  it('tags uploads and tracks waiting / uploaded / refused', async () => {
    const upload = vi
      .fn()
      .mockResolvedValueOnce({ urls: [], queued: 1, rejected: [] })
      .mockResolvedValueOnce({ urls: ['/uploads/a.jpg'], queued: 0, rejected: [] })
      .mockResolvedValueOnce({ urls: [], queued: 0, rejected: [{ photo: picked, status: 413 }] });
    const discard = vi.fn(async () => undefined);
    const { result } = renderHook(() => useMarkPhotos({ conditionId: uuid(99), upload, discard }));
    await act(() => result.current.add(uuid(1), [picked]));
    await act(() => result.current.add(uuid(2), [picked]));
    await act(() => result.current.add(uuid(3), [picked]));
    expect(upload).toHaveBeenCalledWith(
      [picked],
      'tok',
      { category: 'vehicle-condition', conditionId: uuid(99), markId: uuid(1), kind: 'MARK' },
      { clientPhotoIds: [result.current.photos[0].clientPhotoId] },
    );
    expect(result.current.photos.map((p) => p.state)).toEqual(['waiting', 'uploaded', 'refused']);
    expect([...result.current.photoMarkIds].sort()).toEqual([uuid(1), uuid(2)]);

    const waitingId = result.current.photos[0].clientPhotoId;
    const uploadedId = result.current.photos[1].clientPhotoId;
    act(() => result.current.remove(waitingId));
    expect(discard).toHaveBeenCalledWith(waitingId);
    act(() => result.current.remove(uploadedId));
    expect(discard).toHaveBeenCalledTimes(1);
    expect(result.current.forMark(uuid(2))).toEqual([]);
  });
});
