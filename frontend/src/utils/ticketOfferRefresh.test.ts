import { afterEach, expect, test, vi } from 'vitest';
import { followOfferRefresh, needsOfferConfirmation, refreshPending } from './ticketOfferRefresh';

afterEach(() => { vi.useRealTimers(); });

test('only automatic stale and pending refreshes need a follow-up read', () => {
  for (const source of ['stale', 'miss_pending']) expect(refreshPending(source)).toBe(true);
  for (const source of ['manual_stale','manual_miss','cache_only_stale','cache_only_miss','error']) {
    expect(refreshPending(source)).toBe(false);
    expect(needsOfferConfirmation(source)).toBe(true);
  }
  expect(refreshPending('hit')).toBe(false);
  expect(needsOfferConfirmation('hit')).toBe(false);
});

test('outage is bounded, including rejected fetches', async () => {
  vi.useFakeTimers();
  const read = vi.fn().mockRejectedValue(new Error('offline'));
  followOfferRefresh(read);
  await vi.advanceTimersByTimeAsync(799);
  expect(read).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(120000);
  expect(read).toHaveBeenCalledTimes(5);
  expect(vi.getTimerCount()).toBe(0);
});

test('switching a session during a slow request prevents another read', async () => {
  vi.useFakeTimers();
  let resolve!: () => void;
  const read = vi.fn(() => new Promise<void>(done => { resolve = done; }));
  const cancel = followOfferRefresh(read);
  await vi.advanceTimersByTimeAsync(10000);
  expect(read).toHaveBeenCalledTimes(1);
  cancel();
  resolve();
  await vi.advanceTimersByTimeAsync(60000);
  expect(read).toHaveBeenCalledTimes(1);
});

test('a fresh result cancels the scheduled read', async () => {
  vi.useFakeTimers();
  const read = vi.fn().mockResolvedValue({});
  const cancel = followOfferRefresh(read);
  await vi.advanceTimersByTimeAsync(800);
  cancel();
  await vi.advanceTimersByTimeAsync(60000);
  expect(read).toHaveBeenCalledTimes(1);
});
