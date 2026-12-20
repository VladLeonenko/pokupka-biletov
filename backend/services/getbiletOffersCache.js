/**
 * Кэш GetOfferListByRepertoireId в PostgreSQL: быстрый ответ с диска + фоновое обновление (SWR).
 */
import ticketPool from '../ticketDb.js';
import { isManualRepertoireKey } from '../utils/repertoireRouteKey.js';
import { restV2GetOfferListByRepertoireId } from './getbiletRestV2.js';
import { scheduleCompetitorSnapshot } from './getbiletCompetitorPrices.js';

const DEMO_REPERTOIRE_ID = process.env.TBANK_DEMO_REPERTOIRE_ID?.trim() || 'tbank-demo-event';

function isDemoRepertoireId(repertoireId) {
  return String(repertoireId || '').trim() === DEMO_REPERTOIRE_ID;
}

async function isDbManualRepertoireKey(repertoireId) {
  if (!isManualRepertoireKey(repertoireId)) return false;
  try {
    const r = await ticketPool.query(
      `SELECT 1 FROM getbilet_events WHERE getbilet_external_id = $1 LIMIT 1`,
      [repertoireId],
    );
    return r.rows.length > 0;
  } catch {
    return false;
  }
}

async function isOffersCacheOnlyRepertoire(repertoireId) {
  const rid = String(repertoireId || '').trim();
  if (!rid) return false;
  try {
    const r = await ticketPool.query(
      `SELECT 1 FROM getbilet_events
       WHERE getbilet_external_id = $1
         AND position($2 in coalesce(notes_internal, '')) > 0
       LIMIT 1`,
      [rid, 'OFFERS_CACHE_ONLY'],
    );
    return r.rows.length > 0;
  } catch {
    return false;
  }
}

/** @type {Map<string, Promise<unknown>>} */
const inflight = new Map();

function cacheEnabled() {
  const v = (process.env.GETBILET_OFFERS_CACHE || '1').trim().toLowerCase();
  return v !== '0' && v !== 'false' && v !== 'off';
}

function softTtlMs() {
  const n = parseInt(process.env.GETBILET_OFFERS_CACHE_SOFT_SEC || '45', 10);
  return Math.max(5, n) * 1000;
}

function inflightKey(repertoireId) {
  return `offers:${repertoireId}`;
}

/**
 * @param {string} repertoireId
 * @param {unknown} data
 */
async function upsert(repertoireId, data) {
  await ticketPool.query(
    `INSERT INTO getbilet_repertoire_offers_cache (repertoire_external_id, payload_json, fetched_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (repertoire_external_id) DO UPDATE SET
       payload_json = EXCLUDED.payload_json,
       fetched_at = NOW()`,
    [repertoireId, JSON.stringify(data)],
  );
  scheduleCompetitorSnapshot(repertoireId, data);
}

/**
 * Один исходящий запрос на репертуар (дедуп при параллельных GET).
 * @param {string} repertoireId
 */
async function fetchUpsert(repertoireId) {
  if (await isDbManualRepertoireKey(repertoireId)) {
    const r = await ticketPool.query(
      `SELECT payload_json FROM getbilet_repertoire_offers_cache WHERE repertoire_external_id = $1`,
      [repertoireId],
    );
    return r.rows[0]?.payload_json ?? EMPTY_OFFERS;
  }
  if (isDemoRepertoireId(repertoireId)) {
    const r = await ticketPool.query(
      `SELECT payload_json FROM getbilet_repertoire_offers_cache WHERE repertoire_external_id = $1`,
      [repertoireId],
    );
    return r.rows[0]?.payload_json ?? { Success: true, Method: 'GetOfferListByRepertoireId', ResultData: [] };
  }
  if (await isOffersCacheOnlyRepertoire(repertoireId)) {
    const r = await ticketPool.query(
      `SELECT payload_json FROM getbilet_repertoire_offers_cache WHERE repertoire_external_id = $1`,
      [repertoireId],
    );
    let data = r.rows[0]?.payload_json ?? null;
    if (!data) {
      data = { Success: true, Method: 'GetOfferListByRepertoireId', ResultData: [] };
      try {
        await upsert(repertoireId, data);
      } catch (e) {
        console.error('[getbilet] offers cache-only upsert:', repertoireId, e instanceof Error ? e.message : e);
      }
    }
    return data;
  }
  const k = inflightKey(repertoireId);
  if (inflight.has(k)) return inflight.get(k);
  const p = (async () => {
    try {
      const data = await restV2GetOfferListByRepertoireId(repertoireId);
      try {
        await upsert(repertoireId, data);
      } catch (e) {
        console.error(
          '[getbilet] offers cache upsert failed (ответ GetBilet отдан без записи в БД):',
          repertoireId,
          e instanceof Error ? e.message : e
        );
      }
      return data;
    } catch (e) {
      console.error('[getbilet] offers live fetch failed:', repertoireId, e instanceof Error ? e.message : e);
      const r = await ticketPool.query(
        `SELECT payload_json FROM getbilet_repertoire_offers_cache WHERE repertoire_external_id = $1`,
        [repertoireId],
      );
      if (r.rows[0]?.payload_json) return r.rows[0].payload_json;
      return EMPTY_OFFERS;
    }
  })().finally(() => {
    inflight.delete(k);
  });
  inflight.set(k, p);
  return p;
}

// Wait only for the existing refresh budget. A fallback payload from fetchUpsert
// is not proof of freshness. Re-read the stored timestamp before trusting it.
async function refreshedPageRow(repertoireId) {
  let timer;
  try {
    return await Promise.race([
      fetchUpsert(repertoireId).then(async () => {
        const { rows } = await ticketPool.query(
          'SELECT payload_json, fetched_at FROM getbilet_repertoire_offers_cache WHERE repertoire_external_id = $1',
          [repertoireId],
        );
        const row = rows[0];
        const stamp = new Date(row?.fetched_at).getTime();
        const ageMs = Date.now() - stamp;
        if (row?.payload_json && ageMs >= 0 && ageMs < softTtlMs()) {
          return { data: row.payload_json, meta: { cache: 'hit', ageMs, expiresAt: stamp + softTtlMs() } };
        }
        return null;
      }),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 650); }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function scheduleBackgroundRefresh(repertoireId) {
  void isDbManualRepertoireKey(repertoireId).then((manual) => {
    if (manual) return;
    fetchUpsert(repertoireId).catch((e) => {
      console.error('[getbilet] offers cache background refresh:', repertoireId, e instanceof Error ? e.message : e);
    });
  });
}

const EMPTY_OFFERS = { Success: true, Method: 'GetOfferListByRepertoireId', ResultData: [] };

/**
 * @param {string} repertoireId
 */
export async function invalidateOffersCache(repertoireId) {
  await ticketPool.query(`DELETE FROM getbilet_repertoire_offers_cache WHERE repertoire_external_id = $1`, [
    repertoireId,
  ]);
}

/**
 * @param {string} repertoireId
 * @param {{ forceRefresh?: boolean, cacheOnly?: boolean }} [opts]
 * @returns {Promise<{ data: unknown, meta: { cache: string, ageMs?: number } }>}
 */
export async function getOfferListByRepertoireIdCached(repertoireId, opts = {}) {
  const forceRefresh = Boolean(opts.forceRefresh);
  const cacheOnly = Boolean(opts.cacheOnly);

  if (isDemoRepertoireId(repertoireId)) {
    const r = await ticketPool.query(
      `SELECT payload_json, fetched_at FROM getbilet_repertoire_offers_cache WHERE repertoire_external_id = $1`,
      [repertoireId],
    );
    const row = r.rows[0];
    if (row?.payload_json) {
      return { data: row.payload_json, meta: { cache: 'demo', ageMs: Date.now() - new Date(row.fetched_at).getTime() } };
    }
    const empty = { Success: true, Method: 'GetOfferListByRepertoireId', ResultData: [] };
    return { data: empty, meta: { cache: 'demo_empty' } };
  }

  if (!cacheEnabled()) {
    if (cacheOnly || (await isDbManualRepertoireKey(repertoireId))) {
      const r = await ticketPool.query(
        `SELECT payload_json FROM getbilet_repertoire_offers_cache WHERE repertoire_external_id = $1`,
        [repertoireId],
      );
      return {
        data: r.rows[0]?.payload_json ?? EMPTY_OFFERS,
        meta: { cache: cacheOnly ? 'cache_only' : 'manual_bypass' },
      };
    }
    try {
      const data = await restV2GetOfferListByRepertoireId(repertoireId);
      return { data, meta: { cache: 'bypass' } };
    } catch (e) {
      console.error('[getbilet] offers bypass failed:', repertoireId, e instanceof Error ? e.message : e);
      return { data: EMPTY_OFFERS, meta: { cache: 'bypass_error' } };
    }
  }

  let row;
  try {
    const r = await ticketPool.query(
      `SELECT payload_json, fetched_at FROM getbilet_repertoire_offers_cache WHERE repertoire_external_id = $1`,
      [repertoireId],
    );
    row = r.rows[0];
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === '42P01') {
      const data = await restV2GetOfferListByRepertoireId(repertoireId);
      return { data, meta: { cache: 'no_table' } };
    }
    throw e;
  }

  if (forceRefresh) {
    if (await isDbManualRepertoireKey(repertoireId)) {
      return { data: row?.payload_json ?? EMPTY_OFFERS, meta: { cache: 'manual_force' } };
    }
    const data = await fetchUpsert(repertoireId);
    return { data, meta: { cache: 'force' } };
  }

  if (!row) {
    if (cacheOnly || (await isDbManualRepertoireKey(repertoireId))) {
      return { data: EMPTY_OFFERS, meta: { cache: cacheOnly ? 'cache_only_miss' : 'manual_miss' } };
    }
    /** Не держать /page на таймауте GetBilet (25с). Чаша сразу, офферы — следующим poll. */
    scheduleBackgroundRefresh(repertoireId);
    return { data: EMPTY_OFFERS, meta: { cache: 'miss_pending' } };
  }

  const ageMs = Date.now() - new Date(row.fetched_at).getTime();
  if (ageMs < softTtlMs()) {
    return { data: row.payload_json, meta: { cache: 'hit', ageMs, expiresAt: new Date(row.fetched_at).getTime() + softTtlMs() } };
  }

  if (await isDbManualRepertoireKey(repertoireId)) {
    return { data: row.payload_json, meta: { cache: 'manual_stale', ageMs } };
  }

  if (opts.waitForPage && !cacheOnly) {
    const refreshed = await refreshedPageRow(repertoireId);
    if (refreshed) return refreshed;
  } else {
    scheduleBackgroundRefresh(repertoireId);
  }
  return { data: row.payload_json, meta: { cache: 'stale', ageMs } };
}
