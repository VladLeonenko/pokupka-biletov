import { repertoireIdForTicketSlug } from './fanIdRequiredEvents';

export const NUTCRACKER_ID = 'novogodniy-balet-chaykovskogo-2026-12';
export const PREORDER_TERMS = 'Предзаказ по предоплате. Места станут известны только в случае успешного выкупа. Билеты, сектор, ряд и места рядом не гарантированы.';

export function isNutcrackerPage(path: string) {
  const slug = path.match(/^\/ticket\/([^/]+)/)?.[1];
  return slug === NUTCRACKER_ID || repertoireIdForTicketSlug(slug) === NUTCRACKER_ID;
}
