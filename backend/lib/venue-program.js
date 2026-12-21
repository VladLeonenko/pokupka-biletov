import { canonicalizeVenueSlug, venueSlugFromName } from '../utils/venueSlug.js';

// Venues checked against the public catalogue. Keep other landing pages unchanged.
const venues = new Set([
  'satirikon', 'megasport', 'klub-still', 'tsdkzh', 'kz-zaryade',
  'muzykalnyy-teatr-im-stanislavskogo-i-nemirovicha-danchenko',
  'moskovskaya-gosudarstvennaya-akademicheskaya-filarmoniya',
  'teatr-im-vahtangova', 'sovremennik', 'teatr-natsiy', 'mht-im-chehova',
  'masterskaya-petra-fomenko', 'bdt-im-g-a-tovstonogova', 'malyy-teatr',
  'ramt', 'teatr-kukol-obraztsova', 'teatr-im-pushkina', 'okolo-doma-stanislavskogo',
  'moskovskiy-teatr-operetty', 'teatr-im-lensoveta', 'gelikon-opera',
]);

export function indexPrograms(actions) {
  const index = new Map();
  for (const row of actions) {
    const slug = row?.publicSlug;
    const title = row?.title?.trim();
    if (!title || !/^[a-z0-9][a-z0-9_-]*$/.test(slug || '') || /щелкунчик/i.test(title)) continue;
    const key = canonicalizeVenueSlug(venueSlugFromName(row.PlaceName));
    if (!venues.has(key)) continue;
    if (!index.has(key)) index.set(key, new Map());
    const path = '/ticket/' + slug;
    index.get(key).set(path, { path, title, id: row.repertoireId });
  }
  return index;
}

export function appendProgram(events, program) {
  if (!program?.size) return events;
  const paths = new Set(events.map(e => e.path));
  const ids = new Set(events.map(e => e.id));
  const extra = [...program.values()].filter(e => !paths.has(e.path) && !ids.has(e.id));
  return events.concat(extra);
}

// One in-flight request across venues. The lite endpoint already filters past dates
// and private events. On a timeout SSR keeps the original database links.
let pending;
let cache;
let expires = 0;
export async function venueProgram(key) {
  if (!venues.has(key)) return;
  if (Date.now() >= expires) {
    pending ??= (async () => {
      const base = process.env.API_INTERNAL_URL || 'http://127.0.0.1:3000';
      const params = new URLSearchParams({ limit: '2000', view: 'catalog' });
      const city = process.env.VITE_GETBILET_CITY_ID || process.env.GETBILET_CITY_ID;
      if (city) params.set('cityId', city);
      const response = await fetch(base + '/api/bilet/events-lite?' + params, {
        signal: AbortSignal.timeout(1200),
      });
      if (!response.ok) throw new Error('catalog unavailable');
      cache = indexPrograms((await response.json()).actions);
      expires = Date.now() + 60000;
    })().catch(() => {
      cache = undefined;
      expires = Date.now() + 10000;
    }).finally(() => { pending = undefined; });
    await pending;
  }
  return cache?.get(key);
}
