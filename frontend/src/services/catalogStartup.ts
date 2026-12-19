import { QueryClient } from '@tanstack/query-core';
import { getTicketsCityId } from '@/utils/ticketsCity';
import { catalogQuery } from './catalogQuery';

// This entry can execute before the SPA bundle. React Query shares the same
// request with the page even when the response arrives before React mounts.
export const spaQueryClient = new QueryClient();
if (typeof window !== 'undefined' && /^\/(events|search)\/*$/.test(window.location.pathname)) {
  void spaQueryClient.prefetchQuery(catalogQuery(getTicketsCityId()));
}
