import { BILET_EVENTS_LITE_LIMIT, biletEventsLiteQueryKey, fetchBiletEventsLite } from './catalogTransport';

// A prefetch and the mounted catalog must refer to the same city even if
// the selection changes while /meta is in flight.
export function catalogQuery(city: string) {
  return {
    queryKey: [...biletEventsLiteQueryKey(city), 'catalog'] as const,
    queryFn: () => fetchBiletEventsLite(BILET_EVENTS_LITE_LIMIT, city, 'catalog'),
    staleTime: 120_000,
    gcTime: 30 * 60_000,
    retry: 1,
  };
}
