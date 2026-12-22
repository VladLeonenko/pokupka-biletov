import type { PropsWithChildren } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { FocusLayout } from '../focus/FocusLayout';

type NavItem = { label: string; path: string; group: string; roles: string[] };

const NAV_ITEMS: NavItem[] = [
  { label: 'Обзор', path: '/admin', group: 'Главное', roles: ['admin', 'sales_manager'] },
  { label: 'Аналитика продаж', path: '/admin/sales-analytics', group: 'Главное', roles: ['admin'] },

  { label: 'GetBilet: мероприятия', path: '/admin/getbilet/events', group: 'Билеты', roles: ['admin', 'sales_manager'] },
  { label: 'GetBilet: схемы залов', path: '/admin/getbilet/stage-maps', group: 'Билеты', roles: ['admin', 'sales_manager'] },
  { label: 'GetBilet: наценка', path: '/admin/getbilet/markup', group: 'Билеты', roles: ['admin', 'sales_manager'] },
  { label: 'Цены конкурентов (Афиша…)', path: '/admin/getbilet/competitor-prices', group: 'Билеты', roles: ['admin', 'sales_manager'] },
  { label: 'GetBilet: промокоды', path: '/admin/getbilet/promos', group: 'Билеты', roles: ['admin', 'sales_manager'] },
  { label: 'Промо-попап (−Большой)', path: '/admin/getbilet/promo-popup', group: 'Билеты', roles: ['admin', 'sales_manager'] },
  { label: 'Медиаплан рекламы', path: '/admin/ads-mediaplan', group: 'Билеты', roles: ['admin', 'sales_manager'] },
  { label: 'Витрина билетов (контент)', path: '/admin/tickets-vitrine', group: 'Билеты', roles: ['admin', 'sales_manager'] },
  { label: 'Снайпер мест', path: '/admin/sniper', group: 'Билеты', roles: ['admin'] },

  { label: 'Заказы', path: '/admin/orders', group: 'Продажи', roles: ['admin', 'sales_manager'] },
  { label: 'Реферальные агенты', path: '/admin/referral', group: 'Продажи', roles: ['admin', 'sales_manager'] },
  { label: 'Чаты', path: '/admin/chat', group: 'Продажи', roles: ['admin', 'sales_manager'] },

  { label: 'Админы', path: '/admin/admins', group: 'Система', roles: ['admin'] },
];

export function AppLayout({ children }: PropsWithChildren) {
  const { token, user } = useAuth();
  if (!token || !user) return null;
  const items = NAV_ITEMS.filter(item => item.roles.includes(user.role));
  return <FocusLayout user={user} items={items}>{children}</FocusLayout>;
}
