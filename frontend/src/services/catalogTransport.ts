import { getApiBase } from '@/utils/apiBase';
import { getTicketsCityId } from '@/utils/ticketsCity';

export type BiletMeta = {
  protocol: string;
  cityIdRequired: boolean;
  restV2?: boolean;
};

let metaCache: Promise<BiletMeta> | null = null;

/** Согласование с backend/.env без ручного VITE_GETBILET_PROTOCOL. */
export function getBiletMeta(): Promise<BiletMeta> {
  // Menu, catalog and venues can mount before the first response arrives.
  if (!metaCache) {
    const pending = loadBiletMeta();
    metaCache = pending;
    pending.catch(() => {
      if (metaCache === pending) metaCache = null;
    });
  }
  return metaCache;
}

async function loadBiletMeta(): Promise<BiletMeta> {
  const base = getApiBase();
  try {
    const res = await fetch(`${base}/api/bilet/meta`, { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const j = (await res.json()) as Record<string, unknown>;
      return {
        protocol: typeof j.protocol === 'string' ? j.protocol : 'bil24_json',
        cityIdRequired: Boolean(j.cityIdRequired),
        restV2: Boolean(j.restV2),
      };
    }
  } catch {
    /* старый бэкенд */
  }
  const v = import.meta.env.VITE_GETBILET_PROTOCOL?.trim().toLowerCase();
  const restV2 = v === 'rest_v2' || v === 'restv2';
  return {
    protocol: restV2 ? 'rest_v2' : 'bil24_json',
    cityIdRequired: !restV2,
    restV2,
  };
}

export function clearBiletMetaCache() {
  metaCache = null;
}

/**
 * Если VITE_GETBILET_PROTOCOL совпадает с бэкендом — не делаем лишний GET /api/bilet/meta
 * перед /events и /venues.
 */
function biletMetaFromViteEnv(): BiletMeta | null {
  const v = import.meta.env.VITE_GETBILET_PROTOCOL?.trim().toLowerCase();
  if (!v) return null;
  if (v === 'rest_v2' || v === 'restv2') {
    return { protocol: 'rest_v2', cityIdRequired: false, restV2: true };
  }
  if (v === 'rest') {
    return { protocol: 'rest', cityIdRequired: false, restV2: false };
  }
  if (v === 'bil24_json' || v === 'bil24') {
    return { protocol: 'bil24_json', cityIdRequired: true, restV2: false };
  }
  return null;
}

export async function resolveBiletMetaForFetch(): Promise<BiletMeta> {
  const fromEnv = biletMetaFromViteEnv();
  if (fromEnv) return fromEnv;
  return getBiletMeta();
}

/** Общий лимит/ключ — главная и /events шарят react-query кэш. */
export const BILET_EVENTS_LITE_LIMIT = 2000;
export function biletEventsLiteQueryKey(cityIdValue: string) {
  return ['bilet-events-lite-public', cityIdValue] as const;
}

export async function fetchBiletEventsLite(limit = BILET_EVENTS_LITE_LIMIT, city = getTicketsCityId(), view?: 'catalog'): Promise<unknown> {
  const base = getApiBase();
  const meta = await resolveBiletMetaForFetch();
  const params = new URLSearchParams();
  params.set('limit', String(Math.max(1, Math.min(limit, 2500))));
  if (view) params.set('view', view);
  if (meta.cityIdRequired) {
    params.set('cityId', city);
  }
  const res = await fetch(`${base}/api/bilet/events-lite?${params.toString()}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `HTTP ${res.status}`);
  }
  return res.json();
}
