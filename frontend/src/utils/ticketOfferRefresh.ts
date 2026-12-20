/** Only these responses have a supplier refresh running in the background. */
export function refreshPending(cache?: string) {
  return cache === 'stale' || cache === 'miss_pending';
}

export function needsOfferConfirmation(cache?: string) {
  return refreshPending(cache) || cache === 'error' || cache === 'manual_stale' ||
    cache === 'manual_miss' || cache === 'cache_only_stale' || cache === 'cache_only_miss';
}

// Allow a slow supplier call to finish without polling indefinitely on outages.
// The caller cancels the sequence on a fresh response, session change or unmount.
export function followOfferRefresh(refetch: () => Promise<unknown>) {
  const delays = [800, 1600, 3200, 6400, 14000];
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout>;
  function schedule(index: number) {
    if (cancelled || index >= delays.length) return;
    timer = setTimeout(async () => {
      try {
        await refetch();
      } catch {
        // React Query owns the network error state. Never start overlapping requests.
      }
      schedule(index + 1);
    }, delays[index]);
  }
  schedule(0);
  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}
