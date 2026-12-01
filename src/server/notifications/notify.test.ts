import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({
  insertNotification: vi.fn(),
  listSubscriptions: vi.fn(),
  countUnread: vi.fn(),
  deleteSubscription: vi.fn(),
  markDelivered: vi.fn(),
}));
const send = vi.hoisted(() => vi.fn());

vi.mock('./store', async () => {
  const actual = await vi.importActual<typeof import('./store')>('./store');
  return { ...actual, ...store };
});
vi.mock('web-push', () => ({ default: { sendNotification: send } }));
vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(), getPool: vi.fn(), sql: {} }));

const { notifyMobileUser } = await import('./notify');

const ALERT = { kind: 'JOB_ASSIGNED' as const, title: 'New job · SMQ2659T', body: 'Camry', url: '/m/assignments/detailing?id=j1', dedupeKey: 'DETAILING:j1:1' };
const SUB = (n: number) => ({ id: n, endpoint: `https://fcm.googleapis.com/fcm/send/dev${n}`, p256dh: 'p'.repeat(20), auth: 'a'.repeat(10) });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.VAPID_PUBLIC_KEY = 'pub';
  process.env.VAPID_PRIVATE_KEY = 'priv';
  process.env.VAPID_SUBJECT = 'mailto:ops@example.com';
  store.insertNotification.mockResolvedValue(41);
  store.countUnread.mockResolvedValue(3);
  store.deleteSubscription.mockResolvedValue(undefined);
  store.markDelivered.mockResolvedValue(undefined);
});

describe('notifyMobileUser', () => {
  it('stores the alert and pushes it to every phone with the unread badge', async () => {
    store.listSubscriptions.mockResolvedValue([SUB(1), SUB(2)]);
    send.mockResolvedValue({});
    const res = await notifyMobileUser('u1', ALERT);
    expect(res).toEqual({ stored: true, pushed: 2 });
    expect(send).toHaveBeenCalledTimes(2);
    const payload = JSON.parse(send.mock.calls[0][1]);
    expect(payload).toEqual({ title: ALERT.title, body: 'Camry', url: ALERT.url, tag: 'DETAILING:j1:1', badge: 3 });
    expect(store.markDelivered).toHaveBeenCalledWith(1);
  });

  it('a repeat within the dedupe window rings nothing', async () => {
    store.insertNotification.mockResolvedValue(null);
    const res = await notifyMobileUser('u1', ALERT);
    expect(res).toEqual({ stored: false, pushed: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it('removes a phone the push service says is gone (410), keeps the others', async () => {
    store.listSubscriptions.mockResolvedValue([SUB(1), SUB(2)]);
    send.mockRejectedValueOnce(Object.assign(new Error('Gone'), { statusCode: 410 })).mockResolvedValueOnce({});
    const res = await notifyMobileUser('u1', ALERT);
    expect(res.pushed).toBe(1);
    expect(store.deleteSubscription).toHaveBeenCalledWith(SUB(1).endpoint);
  });

  it('never sends to a stored endpoint outside the push services; prunes it instead', async () => {
    store.listSubscriptions.mockResolvedValue([{ ...SUB(1), endpoint: 'https://10.88.0.69/x' }]);
    const res = await notifyMobileUser('u1', ALERT);
    expect(send).not.toHaveBeenCalled();
    expect(res.pushed).toBe(0);
    expect(store.deleteSubscription).toHaveBeenCalledWith('https://10.88.0.69/x');
  });

  it('without VAPID keys the alert is only stored', async () => {
    delete process.env.VAPID_PRIVATE_KEY;
    const res = await notifyMobileUser('u1', ALERT);
    expect(res).toEqual({ stored: true, pushed: 0 });
    expect(store.listSubscriptions).not.toHaveBeenCalled();
  });

  it('before the migration (error 208) it logs and stores nothing', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.insertNotification.mockRejectedValue(Object.assign(new Error("Invalid object name 'fc_mobile_notifications'."), { number: 208 }));
    await expect(notifyMobileUser('u1', ALERT)).resolves.toEqual({ stored: false, pushed: 0 });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
