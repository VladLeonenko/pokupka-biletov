import ticketPool from '../ticketDb.js';
import { getRepertoirePublicContext } from './repertoirePublicContext.js';
import { getPublicOffersForRepertoire } from './getbiletOffersPublic.js';
import {
  isBlockedRepertoireId,
  isBlockedRepertoireSlug,
  isTbankDemoRepertoireId,
  assertRepertoireStorefrontAccess,
} from './repertoireStorefrontAccess.js';

export async function publishedEvents() {
  const { rows } = await ticketPool.query(`
    SELECT e.getbilet_external_id::text AS id,
      coalesce(nullif(trim(e.public_slug), ''), e.getbilet_external_id::text) AS slug,
      coalesce(nullif(trim(e.title_manual), ''), c.title) AS title, coalesce(nullif(trim(e.venue_manual), ''), c.venue) AS venue,
      coalesce(nullif(trim(e.venue_address_manual), ''), c.address) AS address,
      e.card_subtitle_manual AS subtitle, e.description_pack_json::jsonb->'eventMeta' AS facts,
      e.description_pack_json::jsonb->>'heroKicker' AS genre,
      e.description_pack_json::jsonb->>'heroLead' AS intro,
      e.description_pack_json::jsonb->>'heroSubline' AS subline,
      c.age, c.kind,
      ARRAY(SELECT DISTINCT coalesce(o->>'EventDateTime',o->>'eventDateTime',o->>'BeginDateTime')
        FROM getbilet_repertoire_offers_cache dates
        CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(dates.payload_json::jsonb->'ResultData')='array'
          THEN dates.payload_json::jsonb->'ResultData' ELSE '[]'::jsonb END) o
        WHERE dates.repertoire_external_id=e.getbilet_external_id) AS sessions
    FROM getbilet_events e
    LEFT JOIN LATERAL (
      SELECT coalesce(payload_json->>'Name', payload_json->>'name') AS title,
        payload_json->>'PlaceName' AS venue, payload_json->>'PlaceAddress' AS address,
        payload_json->>'Age' AS age, payload_json->>'GenreName' AS kind
      FROM getbilet_catalog_cache
      WHERE repertoire_external_id = e.getbilet_external_id
      ORDER BY synced_at DESC LIMIT 1
    ) c ON true
    WHERE e.is_published AND NOT coalesce(e.storefront_hidden, false)
    ORDER BY e.updated_at DESC`);
  return rows.filter(
    (e) =>
      e.id &&
      e.title &&
      !isBlockedRepertoireId(e.id) &&
      !isTbankDemoRepertoireId(e.id) &&
      !isBlockedRepertoireSlug(e.slug),
  );
}

// Only share in-flight reads. A subsequent customer confirmation needs a new check.
const pending = new Map();
export async function liveInventory(id) {
  if (pending.has(id)) return pending.get(id);
  if (pending.size >= 4) throw Error('Busy');
  const load = async () => {
    await assertRepertoireStorefrontAccess(id);
    // Some supplier failures return the previous payload even for forceRefresh.
    const started = Date.now();
    const [context, offers] = await Promise.all([
      getRepertoirePublicContext(id, { omitStageSvgMarkup: true, fastPath: true, skipCache: true }),
      getPublicOffersForRepertoire(id, { forceRefresh: true }),
    ]);
    if (offers.meta?.cache === 'force') {
      const { rowCount } = await ticketPool.query(
        `
        SELECT 1 FROM getbilet_repertoire_offers_cache c
        JOIN getbilet_events e ON e.getbilet_external_id=c.repertoire_external_id
        WHERE c.repertoire_external_id=$1 AND c.fetched_at >= to_timestamp($2::double precision / 1000)
          AND position('OFFERS_CACHE_ONLY' in coalesce(e.notes_internal,''))=0`,
        [id, started],
      );
      if (!rowCount) throw Error('Freshness not verified');
    }
    return { context, payload: offers.payload, meta: offers.meta };
  };
  const task = load().finally(() => pending.delete(id));
  pending.set(id, task);
  return task;
}
