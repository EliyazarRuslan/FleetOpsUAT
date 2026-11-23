import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ upload: vi.fn(), detailed: vi.fn() }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotos: m.upload, uploadOrQueuePhotosDetailed: m.detailed }));

import { uploadDetailingPhotos, uploadDetailingPhotosDetailed, uploadReadingPhoto } from './uploadDetailingPhotos';

const PHOTO = { file: new File([], 'p.jpg'), previewUrl: 'blob:', kind: 'image' as const };

beforeEach(() => {
  vi.clearAllMocks();
  m.upload.mockResolvedValue(['/uploads/x.jpg']);
  m.detailed.mockResolvedValue({ urls: ['/uploads/x.jpg'], queued: 0, rejected: [] });
});

describe('job photo uploads', () => {
  it('name the job and the group of the form, so a photo that uploads late still reaches its place', async () => {
    await uploadDetailingPhotos([PHOTO], 'tok', ' smd6240j ', 'job-7', 'replacement');
    expect(m.upload).toHaveBeenCalledWith([PHOTO], 'tok', { vehicleNumber: 'SMD6240J', jobId: 'job-7', photoGroup: 'replacement' });
    await uploadDetailingPhotosDetailed([PHOTO], 'tok', 'SMZ2632Y', 'job-7', 'visit');
    expect(m.detailed).toHaveBeenCalledWith([PHOTO], 'tok', { vehicleNumber: 'SMZ2632Y', jobId: 'job-7', photoGroup: 'visit' });
  });

  it('send no group for a photo the job form does not own (a receipt), or without a job', async () => {
    await uploadDetailingPhotos([PHOTO], 'tok', 'SMZ2632Y', 'job-7');
    expect(m.upload).toHaveBeenLastCalledWith([PHOTO], 'tok', { vehicleNumber: 'SMZ2632Y', jobId: 'job-7' });
    await uploadDetailingPhotos([PHOTO], 'tok', '', ' ', 'visit');
    expect(m.upload).toHaveBeenLastCalledWith([PHOTO], 'tok', {});
  });

  it('a dashboard photo keeps its reading tag and takes no group', async () => {
    await uploadReadingPhoto(PHOTO, 'tok', 'SMZ2632Y', 'job-7', 'rd_1');
    expect(m.detailed).toHaveBeenCalledWith([PHOTO], 'tok', { readingKey: 'rd_1', vehicleNumber: 'SMZ2632Y', jobId: 'job-7' });
  });
});
