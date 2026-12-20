import { repertoireIdForTicketSlug } from './fanIdRequiredEvents';

export const NUTCRACKER_ID = 'novogodniy-balet-chaykovskogo-2026-12';
export const PREORDER_TERMS = 'Предзаказ по предоплате. Гарантируем выбранный уровень мест, например партер или амфитеатр. Ряд и номера мест узнаем только после успешного выкупа. Сам выкуп и места рядом заранее не гарантируем.';

export function isNutcrackerPage(path: string) {
  const slug = path.match(/^\/ticket\/([^/]+)/)?.[1];
  return slug === NUTCRACKER_ID || repertoireIdForTicketSlug(slug) === NUTCRACKER_ID;
}
