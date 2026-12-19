import type { QueryClient } from '@tanstack/react-query';
import { PRELOADED_TICKETS_STATE_ID } from '@/ssr/reactSsrTickets';

import { repertoirePageKey } from '@/utils/repertoirePageKey';

export type Preloaded = {
  url: string;
  kind: 'home' | 'ticket';
  querySeed?: {
    resolveSlug?: { slug: string; data: unknown };
    repertoirePage?: { repertoireId: string; data: unknown };
    home?: { cityId: string; data: unknown };
    vitrine?: unknown;
  } | null;
};

export function seedQueryClientFromDom(qc: QueryClient) {
  const el = document.getElementById(PRELOADED_TICKETS_STATE_ID);
  if (!el?.textContent) return;
  let preloaded: Preloaded;
  try {
    preloaded = JSON.parse(el.textContent) as Preloaded;
  } catch {
    return;
  }
  seedTicketsQueries(qc, preloaded.querySeed, preloaded.url);
}

export function seedTicketsQueries(qc: QueryClient, seed: Preloaded['querySeed'], url: string) {
  if (!seed) return;
  if (seed.resolveSlug?.slug) {
    qc.setQueryData(['bilet-resolve-slug', seed.resolveSlug.slug], seed.resolveSlug.data);
  }
  if (seed.repertoirePage?.repertoireId) {
    const session = new URL(url, 'https://biletvsem.com').searchParams.get('eventDateTime');
    // Keep the calendar even when the server omits SeatList. The page always
    // refetches availability on mount and treats this snapshot as loading.
    qc.setQueryData(repertoirePageKey(seed.repertoirePage.repertoireId, session), seed.repertoirePage.data);
  }
  if (seed.home) {
    qc.setQueryData(['bilet-home-public', seed.home.cityId], seed.home.data);
  }
  if (seed.vitrine != null) {
    qc.setQueryData(['tickets-vitrine'], seed.vitrine);
  }
}
