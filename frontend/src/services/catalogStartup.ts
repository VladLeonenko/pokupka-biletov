import { QueryClient } from '@tanstack/query-core';
import { getTicketsCityId } from '@/utils/ticketsCity';
import { catalogQuery } from './catalogQuery';

// This entry can execute before the SPA bundle. React Query shares the same
// request with the page even when the response arrives before React mounts.
export function isCatalogPage(path: string) {
  return /^\/events(?:\/genre\/(?:teatr|koncert|sport))?\/*$/.test(path);
}

export function isCatalogEntry(path: string) {
  return isCatalogPage(path) || /^\/search\/*$/.test(path);
}

export const spaQueryClient = new QueryClient();
if (typeof window !== 'undefined' && isCatalogEntry(window.location.pathname)) {
  void spaQueryClient.prefetchQuery(catalogQuery(getTicketsCityId()));
}
