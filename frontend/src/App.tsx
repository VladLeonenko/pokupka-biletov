import { lazy, Suspense, useMemo, useState } from 'react';
const AppLayout = lazy(() => import('@/components/layout/AppLayout').then(m => ({ default: m.AppLayout })));
import { AppRoutes } from '@/routes/AppRoutes';
import { ToastProvider } from '@/components/common/ToastProvider';
import { AdminThemeSync, ThemeModeProvider } from '@/theme/ThemeModeProvider';
const ChatWidget = lazy(() => import('@/components/chat/ChatWidget').then(m => ({ default: m.ChatWidget })));
import { CookieConsentProvider } from '@/components/privacy/CookieConsentProvider';
import { HeaderFooterInjector } from '@/components/public/HeaderFooterInjector';
const Header = lazy(() => import('@/components/public/Header').then(m => ({ default: m.Header })));
const Footer = lazy(() => import('@/components/public/Footer').then(m => ({ default: m.Footer })));
import { TicketsHeader } from '@/components/tickets/TicketsHeader';
import { TicketsFooter } from '@/components/tickets/TicketsFooter';
import { applyTicketsTheme, restoreDefaultPublicTheme } from '@/utils/ticketsTheme';
import '@/styles/tickets-theme.css';
import { HiddenPromoCodeInjector } from '@/components/public/HiddenPromoCodeInjector';
import { ReferralCapture } from '@/components/public/ReferralCapture';
import { GlobalFormValidator } from '@/components/common/GlobalFormValidator';
import { FaviconNotificationTracker } from '@/components/common/FaviconNotificationTracker';
// import { GlobalPreloader } from '@/components/common/GlobalPreloader'; // Закомментировано - preloader не работает
import { useLocation, Navigate } from 'react-router-dom';
import { useEffect, useRef } from 'react';
import { hitMailRuCounter, setMailRuUserId } from '@/utils/mailRuCounter';
import { hitYandexMetrika } from '@/utils/yandexMetrika';
import { hasAnalyticalConsent } from '@/hooks/useCookieConsent';
import { useAuth } from '@/auth/AuthProvider';
import { useCacheVersionWatcher } from '@/hooks/useCacheVersionWatcher';
import { useCursor } from '@/hooks/useCursor';
import { matchesTicketsChromePath, useTicketsChromeForced } from '@/utils/ticketsChrome';
import { RouteSeoDefaults } from '@/components/common/RouteSeoDefaults';
import { TicketCartProvider } from '@/context/TicketCartContext';
import { TicketCartStickyBar } from '@/components/tickets/TicketCartStickyBar';
import { BolshoiPromoPopup as SitePromoPopup } from '@/components/tickets/BolshoiPromoPopup';

function PublicChat() {
  const { pathname } = useLocation();
  const catalog = /^\/(events|search)\/*$/.test(pathname);
  const [ready, setReady] = useState(!catalog);
  useEffect(() => {
    if (ready) return;
    if (!catalog) { setReady(true); return; }
    const timer = window.setTimeout(() => setReady(true), 1500);
    return () => window.clearTimeout(timer);
  }, [catalog, ready]);
  return ready || !catalog ? <ChatWidget /> : null;
}

export default function App({ catalogMounted = false }: { catalogMounted?: boolean }) {
  const location = useLocation();
  const { token, user } = useAuth();
  const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
  const isAdminRoute = normalizedPath.startsWith('/admin');
  const isLoginPage = /^\/(admin\/login|auth\/login)$/i.test(normalizedPath);
  const shouldUseAdminLayout = isAdminRoute && !isLoginPage && !!token && ['admin', 'sales_manager'].includes(user?.role ?? '');

  /** Сейчас включается только страницей 404 — на ней без чата. */
  const forcedTicketsChrome = useTicketsChromeForced();
  const pathTicketsChrome = useMemo(
    () => matchesTicketsChromePath(location.pathname),
    [location.pathname]
  );
  const useTicketsChrome = pathTicketsChrome || forcedTicketsChrome;

  useCacheVersionWatcher();
  useCursor(normalizedPath, useTicketsChrome);

  // If user tries to access admin routes without auth, redirect to login
  // Except for the login page itself
  // ВАЖНО: Проверяем только admin роуты, публичные доступны всем
  // Используем useMemo для предотвращения бесконечных редиректов
  const shouldRedirectToLogin = isAdminRoute && !isLoginPage && !token;
  
  if (shouldRedirectToLogin) {
    return <Navigate to="/admin/login" replace />;
  }
  
  // Если пользователь авторизован и заходит на корень, редиректим в админку
  // НЕ редиректим - пусть публичная страница доступна
  
  // Устанавливаем data-атрибут для админ панели для стилей
  useEffect(() => {
    if (shouldUseAdminLayout || (isAdminRoute && !isLoginPage)) {
      document.body.setAttribute('data-admin', 'true');
    } else {
      document.body.removeAttribute('data-admin');
    }
    return () => {
      document.body.removeAttribute('data-admin');
    };
  }, [shouldUseAdminLayout, isAdminRoute, isLoginPage]);

  useEffect(() => {
    if (isAdminRoute && !isLoginPage) return;
    if (useTicketsChrome) {
      applyTicketsTheme();
    } else {
      restoreDefaultPublicTheme();
    }
  }, [isAdminRoute, isLoginPage, useTicketsChrome]);

  // Первый просмотр шлёт счётчик из index.html. Дальше — hit на смене маршрута, без баннера.
  // Top.Mail.Ru по-прежнему только после согласия на аналитику.
  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const url = `${window.location.origin}${location.pathname}${location.search || ''}`;
    hitYandexMetrika(url);
    if (!hasAnalyticalConsent()) return;
    hitMailRuCounter(url, user?.id);
  }, [location.pathname, location.search, user?.id]);

  useEffect(() => {
    if (user?.id && hasAnalyticalConsent()) {
      setMailRuUserId(user.id);
    }
  }, [user?.id]);

  return (
    <ThemeModeProvider>
      <AdminThemeSync />
      <TicketCartProvider>
      <ToastProvider>
        {!catalogMounted && <RouteSeoDefaults />}
        {/* Глобальное отслеживание уведомлений и обновление фавиконки */}
        <FaviconNotificationTracker />
        {/* Глобальная валидация форм с toast-уведомлениями для всех страниц */}
        <GlobalFormValidator />
        {/* <GlobalPreloader /> */} {/* Закомментировано - preloader не работает */}
        {shouldUseAdminLayout ? (
          <Suspense fallback={null}>
            <AppLayout>
              <AppRoutes />
            </AppLayout>
          </Suspense>
        ) : isAdminRoute && !isLoginPage ? (
          <AppRoutes />
        ) : (
          <>
            <style>{`
              /* Убираем padding для MUI контейнеров на странице портфолио */
              .css-1qqvtnl {
                padding-top: 0 !important;
                padding-bottom: 0 !important;
              }
              
              .css-1gwheji {
                padding-top: 0 !important;
              }
            `}</style>
            {catalogMounted ? null : useTicketsChrome ? <TicketsHeader /> : <Suspense fallback={null}><Header /></Suspense>}
            <ReferralCapture />
            {/* Скрытые промокоды на сайте */}
            <HiddenPromoCodeInjector />
            {/* Глобальная валидация форм с toast-уведомлениями */}
            <GlobalFormValidator />
            {!catalogMounted && <AppRoutes />}
            {useTicketsChrome ? <TicketsFooter /> : <Suspense fallback={null}><Footer /></Suspense>}
            {useTicketsChrome ? <TicketCartStickyBar /> : null}
            {/* HeaderFooterInjector для legacy HTML страниц (PublicPageView) */}
            <HeaderFooterInjector />
            {/* Промо-попап 10% (кроме Большого) — один раз, ~12с от входа */}
            {useTicketsChrome ? <SitePromoPopup /> : null}
            {/* Виджеты чата — lazy load, не блокируют первый рендер */}
            {forcedTicketsChrome ? null : (
              <Suspense fallback={null}>
                <PublicChat />
              </Suspense>
            )}
            {/* Cookie Consent Modal */}
            <CookieConsentProvider />
          </>
        )}
      </ToastProvider>
      </TicketCartProvider>
    </ThemeModeProvider>
  );
}


