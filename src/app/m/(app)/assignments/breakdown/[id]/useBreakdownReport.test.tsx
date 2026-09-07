/** @vitest-environment jsdom */
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rejectedPhotoMessage, type PickedPhoto, type RejectedPhoto } from '@/lib/mobile/photoUpload';
import { INITIAL_BREAKDOWN_STATE } from '@/components/mobile/breakdown/types';
import { useBreakdownReport } from './useBreakdownReport';

const replaceMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

const submitOrQueueMock = vi.fn();
vi.mock('@/lib/offline/submitOrQueue', () => ({
  submitOrQueue: (...args: unknown[]) => submitOrQueueMock(...args),
}));

const clearStableClientIdMock = vi.fn();
vi.mock('@/lib/offline/clientId', () => ({
  clearStableClientId: (...args: unknown[]) => clearStableClientIdMock(...args),
}));

const uploadOrQueuePhotosDetailedMock = vi.fn();
const uploadBreakdownPhotosDetailedMock = vi.fn();
vi.mock('@/lib/mobile/photoUpload', async () => {
  const actual = await vi.importActual<typeof import('@/lib/mobile/photoUpload')>('@/lib/mobile/photoUpload');
  return {
    ...actual,
    uploadOrQueuePhotosDetailed: (...args: unknown[]) => uploadOrQueuePhotosDetailedMock(...args),
    uploadBreakdownPhotosDetailed: (...args: unknown[]) => uploadBreakdownPhotosDetailedMock(...args),
  };
});

const getMobileTokenMock = vi.fn();
vi.mock('@/lib/mobile/client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/mobile/client')>('@/lib/mobile/client');
  return {
    ...actual,
    getMobileToken: () => getMobileTokenMock(),
  };
});

const setFlashMock = vi.fn();
vi.mock('@/lib/mobile/flash', () => ({
  setFlash: (...args: unknown[]) => setFlashMock(...args),
}));

const NO_REJECTIONS = { urls: ['https://example.com/a.jpg'], queued: 0, rejected: [] };

function makeRejected(status: number): RejectedPhoto[] {
  const photo: PickedPhoto = {
    file: new File(['x'], 'photo.jpg', { type: 'image/jpeg' }),
    previewUrl: 'blob:photo',
    kind: 'image',
  };
  return [{ photo, status }];
}

function renderBreakdownReport(photos: PickedPhoto[] = []) {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const onLocked = vi.fn();
  const onSubmitError = vi.fn();
  const utils = renderHook(
    () =>
      useBreakdownReport({
        assignmentId: 'job-1',
        clientReportId: 'client-report-1',
        state: INITIAL_BREAKDOWN_STATE,
        photos,
        onLocked,
        onSubmitError,
      }),
    { wrapper },
  );
  return { ...utils, onLocked, onSubmitError };
}

beforeEach(() => {
  replaceMock.mockReset();
  submitOrQueueMock.mockReset();
  clearStableClientIdMock.mockReset();
  uploadOrQueuePhotosDetailedMock.mockReset().mockResolvedValue(NO_REJECTIONS);
  uploadBreakdownPhotosDetailedMock.mockReset().mockResolvedValue(NO_REJECTIONS);
  getMobileTokenMock.mockReset().mockReturnValue('tok-1');
  setFlashMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const onePhoto: PickedPhoto[] = [
  { file: new File(['x'], 'p.jpg', { type: 'image/jpeg' }), previewUrl: 'blob:p', kind: 'image' },
];

describe('useBreakdownReport — rejectedPhotoFlash threading', () => {
  it('queued path with rejected photos flashes the warning before navigating, and keeps the stable client id', async () => {
    submitOrQueueMock.mockResolvedValue({ status: 'queued' });
    const rejected = makeRejected(413);
    uploadOrQueuePhotosDetailedMock.mockResolvedValue({ urls: [], queued: 0, rejected });

    const { result } = renderBreakdownReport(onePhoto);
    act(() => {
      result.current.mutate();
    });

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/m/assignments'));

    expect(setFlashMock).toHaveBeenCalledWith(rejectedPhotoMessage(rejected), 'warning');
    // Queued (not sent) — the stable client id must survive for a later replay.
    expect(clearStableClientIdMock).not.toHaveBeenCalled();
  });

  it('sent path with rejected photos flashes the warning before navigating, and clears the stable client id', async () => {
    submitOrQueueMock.mockResolvedValue({
      status: 'sent',
      data: { id: 'report-9', assignmentId: 'job-1', status: 'SUBMITTED', createdAt: '2026-01-01T00:00:00.000Z' },
    });
    const rejected = makeRejected(415);
    uploadBreakdownPhotosDetailedMock.mockResolvedValue({ urls: [], queued: 0, rejected });

    const { result } = renderBreakdownReport(onePhoto);
    act(() => {
      result.current.mutate();
    });

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/m/assignments'));

    expect(setFlashMock).toHaveBeenCalledWith(rejectedPhotoMessage(rejected), 'warning');
    expect(clearStableClientIdMock).toHaveBeenCalledWith('breakdown:job-1');
  });

  it('does not call setFlash when no photos were rejected', async () => {
    submitOrQueueMock.mockResolvedValue({
      status: 'sent',
      data: { id: 'report-9', assignmentId: 'job-1', status: 'SUBMITTED', createdAt: '2026-01-01T00:00:00.000Z' },
    });

    const { result } = renderBreakdownReport(onePhoto);
    act(() => {
      result.current.mutate();
    });

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/m/assignments'));

    expect(setFlashMock).not.toHaveBeenCalled();
    expect(clearStableClientIdMock).toHaveBeenCalledWith('breakdown:job-1');
  });

  it('does not call setFlash and does not clear the client id when the report itself is queued with no photos', async () => {
    submitOrQueueMock.mockResolvedValue({ status: 'queued' });

    const { result } = renderBreakdownReport([]);
    act(() => {
      result.current.mutate();
    });

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/m/assignments'));

    expect(setFlashMock).not.toHaveBeenCalled();
    expect(clearStableClientIdMock).not.toHaveBeenCalled();
  });
});
