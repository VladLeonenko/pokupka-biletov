import { Component, lazy, Suspense, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClientProvider, useIsFetching, type QueryClient } from '@tanstack/react-query';
import { AuthProvider } from '@/auth/AuthProvider';
import { RouteSeoDefaults } from '@/components/common/RouteSeoDefaults';
import { ScrollToTop } from '@/components/common/ScrollToTop';
import { TicketsHeader } from '@/components/tickets/TicketsHeader';
import { EventsSearchPage } from '@/pages/public/EventsSearchPage';
import { searchDestination } from '@/pages/public/SearchPage';
import { applyTicketsTheme } from '@/utils/ticketsTheme';
import { NavigationExporter } from './NavigationExporter';
import { isCatalogPage } from '@/services/catalogStartup';
import './styles/catalogBase.css';

const Shell = lazy(async () => {
  const [{ default: App }, { ErrorBoundary }] = await Promise.all([
    import('./App'), import('@/components/common/ErrorBoundary'),
  ]);
  return { default: ({ catalog }: { catalog: boolean }) => (
    <ErrorBoundary><App catalogMounted={catalog} /></ErrorBoundary>
  ) };
});

// On a catalog render error, let the regular SPA and its error boundary handle the route.
class CatalogBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <Suspense fallback={null}><Shell catalog={false} /></Suspense>
      : this.props.children;
  }
}

function CatalogRoot() {
  const { pathname } = useLocation();
  const catalog = isCatalogPage(pathname);
  const pending = useIsFetching({ queryKey: ['bilet-events-lite-public'] });
  const [ready, setReady] = useState(false);

  // Change the theme in the same commit that replaces the SSR content.
  useLayoutEffect(() => {
    if (!catalog) return;
    applyTicketsTheme();
    document.body.dataset.catalogEntry = 'true';
    return () => { delete document.body.dataset.catalogEntry; };
  }, [catalog]);

  // Keep the actual page mounted. Waiting for unrelated providers, MUI and
  // the route table delayed both JSON processing and the first interactive grid.
  useEffect(() => {
    if (ready) return;
    if (!catalog) { setReady(true); return; }
    const timer = window.setTimeout(() => setReady(true), pending ? 1500 : 80);
    return () => window.clearTimeout(timer);
  }, [ready, catalog, pending]);

  return (
    <>
      {catalog && <>
        <RouteSeoDefaults />
        <TicketsHeader />
        <Routes>
          <Route path="/events" element={<EventsSearchPage />} />
          <Route path="/events/genre/:genreSlug" element={<EventsSearchPage />} />
        </Routes>
      </>}
      {(ready || !catalog) && (
        <Suspense fallback={catalog ? null : <main style={{ minHeight: '100vh' }}>Загрузка…</main>}>
          <Shell catalog={catalog} />
        </Suspense>
      )}
    </>
  );
}

export function bootstrapCatalog(element: HTMLElement, client: QueryClient) {
  if (/^\/search\/*$/.test(window.location.pathname)) {
    const target = searchDestination(new URLSearchParams(window.location.search));
    window.history.replaceState(window.history.state, '', target);
  }
  createRoot(element).render(
    <QueryClientProvider client={client}>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <ScrollToTop />
        <AuthProvider>
          <CatalogBoundary><CatalogRoot /></CatalogBoundary>
          <NavigationExporter />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>,
  );
}
