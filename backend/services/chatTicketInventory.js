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
      coalesce(nullif(trim(e.title_manual), ''), c.title) AS title, e.venue_manual AS venue
    FROM getbilet_events e
    LEFT JOIN LATERAL (
      SELECT coalesce(payload_json->>'Name', payload_json->>'name') AS title
      FROM getbilet_catalog_cache
      WHERE repertoire_external_id = e.getbilet_external_id
      ORDER BY synced_at DESC LIMIT 1
    ) c ON nullif(trim(e.title_manual), '') IS NULL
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
