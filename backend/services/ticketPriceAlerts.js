import crypto from 'node:crypto';
import { getRepertoireStorefrontAccess } from './repertoireStorefrontAccess.js';
import ticketPool from '../ticketDb.js';
import { getPublicOffersForRepertoire } from './getbiletOffersPublic.js';
import { sendTransactionalMail } from './mail/transporter.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const TICKET_ALERT_COOLDOWN_MS =
  Math.max(1, Number(process.env.TICKET_ALERT_COOLDOWN_HOURS) || 24) * 60 * 60 * 1000;

/** @param {unknown} payload */
export function parseOfferRows(payload) {
  const rd = payload && typeof payload === 'object' ? payload.ResultData : null;
  return Array.isArray(rd) ? rd.filter((r) => r && typeof r === 'object') : [];
}

/** @param {Record<string, unknown>} row */
export function seatCountForOfferRow(row) {
  const sl = row.SeatList ?? row.seatList ?? row.Seats;
  if (Array.isArray(sl)) return sl.length;
  if (typeof sl === 'string' && sl.trim()) {
    return sl.split(/[,\s]+/).filter(Boolean).length;
  }
  return 1;
}

/** @param {Record<string, unknown>} row */
export function unitPriceForOfferRow(row) {
  const p = Number(row.AgentPrice ?? row.NominalPrice ?? row.Price ?? 0);
  return Number.isFinite(p) && p > 0 ? p : null;
}

/**
 * @param {unknown} offersPayload
 * @param {{ session_dt?: string | null; zone_filter?: string | null; max_price_rub?: number | null }} alert
 */
export function computeOffersSnapshot(offersPayload, alert = {}) {
  let rows = parseOfferRows(offersPayload);
  const sessionDt = alert.session_dt?.trim();
  if (sessionDt) {
    rows = rows.filter((r) => String(r.EventDateTime ?? '') === sessionDt);
  }
  if (alert.futureOnly) {
    const nowMs = Date.now() - 3 * 60 * 60 * 1000; // допуск −3ч (MSK/лаг кэша)
    rows = rows.filter((r) => {
      const raw = String(r.EventDateTime ?? '').trim();
      if (!raw) return true;
      let iso = raw;
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(iso)) iso = `${iso}:00+03:00`;
      else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(iso)) iso = `${iso}+03:00`;
      const t = Date.parse(iso);
      return Number.isFinite(t) ? t >= nowMs : true;
    });
  }
  const zone = alert.zone_filter?.trim().toLowerCase();
  if (zone) {
    rows = rows.filter((r) => String(r.Sector ?? '').toLowerCase().includes(zone));
  }
  if (alert.requireSeats) {
    // Пустой SeatList:[] (часто OwnOffer-заглушки) не должен давать фейковый «от» в meta.
    rows = rows.filter((r) => seatCountForOfferRow(r) > 0);
  }

  const maxPrice =
    alert.max_price_rub != null && Number.isFinite(Number(alert.max_price_rub))
      ? Number(alert.max_price_rub)
      : null;

  let totalSeats = 0;
  let minPrice = null;
  let maxPriceSeen = null;
  let matchingOffers = 0;

  for (const row of rows) {
    const p = unitPriceForOfferRow(row);
    if (p == null) continue;
    if (maxPrice != null && p > maxPrice) continue;
    matchingOffers += 1;
    totalSeats += seatCountForOfferRow(row);
    if (minPrice == null || p < minPrice) minPrice = p;
    if (maxPriceSeen == null || p > maxPriceSeen) maxPriceSeen = p;
  }

  return {
    totalSeats,
    minPrice,
    maxPrice: maxPriceSeen,
    matchingOffers,
    checkedAt: new Date().toISOString(),
  };
}

/**
 * @param {ReturnType<typeof computeOffersSnapshot> | null | undefined} prev
 * @param {ReturnType<typeof computeOffersSnapshot>} curr
 * @param {{ max_price_rub?: number | null }} alert
 */
export function detectAlertReasons(prev, curr, alert = {}) {
  const reasons = [];
  const prevSeats = prev?.totalSeats ?? 0;
  if (prevSeats === 0 && curr.totalSeats > 0) {
    reasons.push('appeared');
  }

  const max = alert.max_price_rub != null ? Number(alert.max_price_rub) : null;
  if (max != null && Number.isFinite(max) && curr.minPrice != null && curr.minPrice <= max) {
    const prevMin = prev?.minPrice;
    if (prevMin == null || prevMin > max) {
      reasons.push('price_drop');
    }
  }

  return reasons;
}

function siteBaseUrl() {
  return (process.env.SITE_URL || process.env.FRONTEND_URL || 'https://biletvsem.com').replace(/\/$/, '');
}

function reasonLabel(reason) {
  if (reason === 'appeared') return 'Появились билеты';
  if (reason === 'price_drop') return 'Цена снизилась';
  return 'Обновление';
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** @param {Record<string, unknown>} alert @param {string[]} reasons @param {ReturnType<typeof computeOffersSnapshot>} snapshot */
export async function sendTicketPriceAlertEmail(alert, reasons, snapshot) {
  const site = siteBaseUrl();
  const path = alert.ticket_path?.trim().split(/[?#]/)[0];
  const ticketUrl = site + (/^\/ticket\/[a-zA-Z0-9_-]+$/.test(path)
    ? path : '/ticket/' + encodeURIComponent(alert.repertoire_id));
  const unsubscribeUrl = `${site}/api/bilet/price-alert/unsubscribe/${alert.unsubscribe_token}`;
  const title = alert.event_title?.trim() || 'Мероприятие';
  const reasonText = reasons.map(reasonLabel).join(' · ');
  const priceLine =
    snapshot.minPrice != null
      ? `от ${Math.round(snapshot.minPrice).toLocaleString('ru-RU')} ₽`
      : 'уточняется';

  const subject = `${reasonText}: ${title}`;
  const text = [
    reasonText,
    '',
    title,
    `Билеты ${priceLine}, доступно мест: ${snapshot.totalSeats}.`,
    '',
    `Купить: ${ticketUrl}`,
    '',
    `Отписаться: ${unsubscribeUrl}`,
  ].join('\n');

  const html = `<div style="font-family:system-ui,sans-serif;line-height:1.55;color:#111;max-width:520px">
  <p style="margin:0 0 8px;font-size:13px;color:#666">${escapeHtml(reasonText)}</p>
  <h2 style="margin:0 0 12px;font-size:20px">${escapeHtml(title)}</h2>
  <p style="margin:0 0 16px">Билеты <strong>${escapeHtml(priceLine)}</strong>, доступно мест: <strong>${snapshot.totalSeats}</strong>.</p>
  <p style="margin:0 0 20px"><a href="${escapeHtml(ticketUrl)}" style="display:inline-block;background:#ff4e18;color:#fff;text-decoration:none;padding:12px 20px;font-weight:700;border-radius:2px">Выбрать места</a></p>
  <p style="margin:0;font-size:12px;color:#888"><a href="${escapeHtml(unsubscribeUrl)}" style="color:#888">Отписаться от уведомлений</a></p>
</div>`;

  return sendTransactionalMail({
    to: String(alert.email),
    subject,
    text,
    html,
  });
}

export function normalizeAlertEmail(email) {
  const s = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(s)) throw new Error('Некорректный email');
  return s;
}

// Keep the shared SEO snapshot semantics unchanged. Only alert subscribers
// require a future start and explicit, saleable seats.
function alertSnapshot({ payload, meta }, filters) {
  if (!Array.isArray(payload?.ResultData) || payload.Success === false ||
      ['bypass_error', 'miss_pending', 'cache_only_miss'].includes(meta?.cache)) {
    throw new Error('Нет подтверждённых данных о билетах');
  }
  const now = Date.now();
  const available = parseOfferRows(payload).filter(row => {
    const seats = row.SeatList ?? row.seatList ?? row.Seats;
    if (!seats?.length || /^(true|1)$/i.test(String(row.IsSoldOut))) return false;
    const raw = String(row.EventDateTime ?? '').trim();
    const local = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw);
    return Date.parse(local ? raw + '+03:00' : raw) > now;
  });
  return computeOffersSnapshot({ ResultData: available }, { ...filters, requireSeats: true });
}

/**
 * @param {{
 *   email: string;
 *   repertoireId: string;
 *   eventTitle?: string;
 *   ticketPath?: string;
 *   maxPriceRub?: number | null;
 *   sessionDateTime?: string | null;
 *   zoneFilter?: string | null;
 * }} input
 */
export async function createTicketPriceAlert(input) {
  const email = normalizeAlertEmail(input.email);
  const repertoireId = String(input.repertoireId || '').trim();
  if (!repertoireId) throw new Error('repertoireId обязателен');

  let maxPriceRub = null;
  if (input.maxPriceRub != null && input.maxPriceRub !== '') {
    const n = Number(input.maxPriceRub);
    if (!Number.isFinite(n) || n <= 0) throw new Error('Некорректный бюджет');
    maxPriceRub = n;
  }

  const token = crypto.randomBytes(24).toString('hex');
  const session = input.sessionDateTime?.trim() || null;
  const zone = input.zoneFilter?.trim()?.toLowerCase().slice(0, 120) || null;
  const filters = { session_dt: session, zone_filter: zone, max_price_rub: maxPriceRub };
  const offers = await getPublicOffersForRepertoire(repertoireId, { forceRefresh: false });
  // An empty cache schedules a background fill. Preserve the request and let
  // the next successful check establish availability.
  const snapshot = offers.meta?.cache === 'miss_pending' ? null : alertSnapshot(offers, filters);

  const ins = await ticketPool.query(
    `INSERT INTO ticket_price_alerts (
      email, repertoire_id, event_title, ticket_path, max_price_rub,
      session_dt, zone_filter, last_snapshot_json, unsubscribe_token, active, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,TRUE,NOW())
    ON CONFLICT (lower(email), repertoire_id, coalesce(session_dt, ''),
      lower(coalesce(zone_filter, '')), coalesce(max_price_rub, -1))
    DO UPDATE SET
      active = TRUE, updated_at = NOW(),
      event_title = COALESCE(EXCLUDED.event_title, ticket_price_alerts.event_title),
      ticket_path = COALESCE(EXCLUDED.ticket_path, ticket_price_alerts.ticket_path),
      last_snapshot_json = CASE WHEN ticket_price_alerts.active
        THEN ticket_price_alerts.last_snapshot_json ELSE EXCLUDED.last_snapshot_json END,
      last_notified_at = CASE WHEN ticket_price_alerts.active THEN ticket_price_alerts.last_notified_at END,
      unsubscribe_token = CASE WHEN ticket_price_alerts.active
        THEN ticket_price_alerts.unsubscribe_token ELSE EXCLUDED.unsubscribe_token END
    RETURNING *`,
    [
      email,
      repertoireId,
      input.eventTitle?.trim()?.slice(0, 300) || null,
      input.ticketPath?.trim()?.slice(0, 500) || null,
      maxPriceRub,
      session, zone,
      JSON.stringify(snapshot),
      token,
    ],
  );

  return { alert: ins.rows[0], snapshot, created: ins.rows[0].unsubscribe_token === token };
}

export async function unsubscribeTicketPriceAlert(token) {
  const t = String(token || '').trim();
  if (!t) return false;
  const r = await ticketPool.query(
    `UPDATE ticket_price_alerts SET active = FALSE, updated_at = NOW()
     WHERE unsubscribe_token = $1 AND active = TRUE
     RETURNING id`,
    [t],
  );
  return r.rows.length > 0;
}

/** @param {{ forceRefresh?: boolean }} [opts] */
export async function processTicketPriceAlerts(opts = {}) {
  const forceRefresh = Boolean(opts.forceRefresh);
  const alertsRes = await ticketPool.query(
    `SELECT id, repertoire_id, updated_at::text AS version FROM ticket_price_alerts WHERE active = TRUE ORDER BY repertoire_id, id`,
  );
  const alerts = alertsRes.rows;
  if (alerts.length === 0) {
    return { checked: 0, notified: 0, errors: 0 };
  }

  /** @type {Map<string, Promise<any>>} */
  const offersByRep = new Map();
  let notified = 0;
  let errors = 0;

  for (const candidate of alerts) {
    let client;
    try {
      const rep = String(candidate.repertoire_id);
      if (!offersByRep.has(rep)) {
        offersByRep.set(rep, getRepertoireStorefrontAccess(rep).then(({ allowed }) =>
          allowed ? getPublicOffersForRepertoire(rep, { forceRefresh }) : null));
      }
      const offers = await offersByRep.get(rep);
      if (!offers) continue;
      client = await ticketPool.connect();
      await client.query('BEGIN');
      // Recheck after loading offers. Skip a concurrent sender, a new
      // subscription revision or an unsubscribe that completed meanwhile.
      const { rows: [alert] } = await client.query(
        `SELECT * FROM ticket_price_alerts WHERE id = $1 AND active AND updated_at = $2
         FOR UPDATE SKIP LOCKED`, [candidate.id, candidate.version]);
      if (!alert) {
        await client.query('ROLLBACK');
        continue;
      }
      const curr = alertSnapshot(offers, alert);
      const reasons = detectAlertReasons(alert.last_snapshot_json, curr, alert);
      if (reasons.length && curr.totalSeats > 0) {
        if (alert.last_notified_at &&
            Date.now() - new Date(alert.last_notified_at).getTime() < TICKET_ALERT_COOLDOWN_MS) {
          await client.query('ROLLBACK');
          continue;
        }
        const mail = await sendTicketPriceAlertEmail(alert, reasons, curr);
        if (!mail.ok) throw new Error('mail_failed');
        await client.query(
          `UPDATE ticket_price_alerts SET last_notified_at = NOW(), last_notify_reason = $2,
           notify_count = notify_count + 1, last_snapshot_json = $3::jsonb, updated_at = NOW()
           WHERE id = $1`, [alert.id, reasons.join(','), JSON.stringify(curr)]);
        await client.query('COMMIT');
        notified += 1;
      } else {
        await client.query(
          'UPDATE ticket_price_alerts SET last_snapshot_json = $2::jsonb, updated_at = NOW() WHERE id = $1',
          [alert.id, JSON.stringify(curr)]);
        await client.query('COMMIT');
      }
    } catch (e) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      errors += 1;
      console.error('[ticketPriceAlerts]', candidate.id, e?.code || 'check_failed');
    } finally {
      client?.release();
    }
  }

  return { checked: alerts.length, notified, errors };
}
