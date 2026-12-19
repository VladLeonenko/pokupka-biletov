import createEmotionServer from '@emotion/server/create-instance';
import { QueryClient } from '@tanstack/react-query';
import { CoverPreload, type Cover } from './coverPreload';
import { seedTicketsQueries, type Preloaded } from './seedTicketsQueryClient';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { createEmotionCache } from '@/ssr/createEmotionCache';
import {
  PublicTicketsShell,
  homeRoutes,
  ticketRoutes,
} from '@/ssr/PublicTicketsShell';
import { HomePage } from '@/pages/public/HomePage';
import { TicketCheckoutPage } from '@/pages/public/TicketCheckoutPage';
import {
  PRELOADED_TICKETS_STATE_ID,
  REACT_SSR_HOME_ATTR,
  REACT_SSR_TICKET_ATTR,
  reactSsrKindFromPath,
  ticketSlugFromPath,
  type ReactSsrKind,
} from '@/ssr/reactSsrTickets';

export type TicketsSsrInput = {
  url: string;
  kind: ReactSsrKind;
  querySeed?: Preloaded['querySeed'];
  baseUrl?: string;
};

export type TicketsSsrResult = {
  html: string;
  css: string;
  stateScript: string;
  rootAttr: string;
  coverPreload: string;
};

function buildQueryClient(input: TicketsSsrInput): QueryClient {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: false },
    },
  });
  seedTicketsQueries(qc, input.querySeed, input.url);
  return qc;
}

/**
 * Node entry: React+MUI money pages → HTML + critical Emotion CSS.
 * Sync imports OK here (separate SSR bundle); client hydrate loads one page only.
 */
export function renderTicketsPage(input: TicketsSsrInput): TicketsSsrResult {
  const cache = createEmotionCache();
  const { extractCriticalToChunks, constructStyleTagsFromChunks } = createEmotionServer(cache);
  const queryClient = buildQueryClient(input);
  const location = input.url.startsWith('/') ? input.url : `/${input.url}`;
  const kind = input.kind || reactSsrKindFromPath(location) || 'home';
  const routes = kind === 'ticket' ? ticketRoutes(TicketCheckoutPage) : homeRoutes(HomePage);

  let cover: Cover | undefined;
  const collectCover = (value: Cover) => { cover ??= value; };
  let html: string;
  try {
    html = renderToString(
      <StaticRouter location={location}>
        <CoverPreload.Provider value={collectCover}>
          <PublicTicketsShell emotionCache={cache} queryClient={queryClient} routes={routes} />
        </CoverPreload.Provider>
      </StaticRouter>,
    );
  } finally {
    // Per-request queries can set finite gcTime even on the server.
    queryClient.clear();
  }

  const emotionChunks = extractCriticalToChunks(html);
  const css = constructStyleTagsFromChunks(emotionChunks);

  const preloaded = {
    kind,
    url: `${(input.baseUrl || 'https://biletvsem.com').replace(/\/$/, '')}${location}`,
    querySeed: input.querySeed || null,
    slug: kind === 'ticket' ? ticketSlugFromPath(location) : null,
  };

  const stateScript = `<script type="application/json" id="${PRELOADED_TICKETS_STATE_ID}">${JSON.stringify(
    preloaded,
  ).replace(/</g, '\\u003c')}</script>`;

  const rootAttr =
    kind === 'ticket'
      ? `${REACT_SSR_TICKET_ATTR}="${ticketSlugFromPath(location) || '1'}"`
      : `${REACT_SSR_HOME_ATTR}="1"`;

  return {
    html,
    css,
    stateScript,
    rootAttr,
    coverPreload: cover ? renderToStaticMarkup(
      <link rel="preload" as="image" fetchPriority="high"
        href={cover.srcSet ? undefined : cover.src}
        imageSrcSet={cover.srcSet} imageSizes={cover.srcSet ? cover.sizes : undefined} />
    ) : '',
  };
}
