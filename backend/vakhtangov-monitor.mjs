/**
 * Вахтангов, один бот на biletvsem.
 * Продажа марта 2027: 25.12.2026 12:00 основная сцена.
 * Первыми Волшебная гора 26–27.03, затем Лир 09.03, Маскарад 13.03. Онегин на паузе.
 * Весь партер, все ряды. Пары от прохода (между 12 и 13) наружу.
 * Чёт/нечет и потолок 4 заказа из env игнорируются: второй сервер выключен.
 */
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { sendTransactionalMail } from './services/mail/transporter.js';
import {
  bookVakhtangovParterPairs,
  parseTlScript,
} from './services/vakhtangovTicketlandBooking.js';
import { registerPendingPayment } from './services/sniperPaymentTracker.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '.env') });

const LOG_FILE = path.join(__dirname, 'data', 'vakhtangov-sniper.log');
const RESULTS_FILE = path.join(__dirname, 'data', 'vakhtangov-results.json');
const STATE_FILE = path.join(__dirname, 'data', 'vakhtangov-hold-state.json');
const KNOWN_FILE = path.join(__dirname, 'data', 'vakhtangov-known-targets.json');
const AFISHA_URL = 'https://vakhtangov.ru/ticketland_afisha/data.json';

const NOTIFY = (process.env.VAKHTANGOV_NOTIFY_EMAIL
  || 'vladislav.leonenko@bk.ru,leonenkovlad2018@yandex.ru,gyrodin@mail.ru,iosif131999@gmail.com').trim();
const BCC = process.env.VAKHTANGOV_BCC || 'yaguda_io@mail.ru';
const INTERVAL_MS = Number(process.env.VAKHTANGOV_INTERVAL_MS || 5000);
const HOT_INTERVAL_MS = Number(process.env.VAKHTANGOV_HOT_INTERVAL_MS || 800);
/** До старта продаж ленту читаем редко: Ticketland не трогаем, JSON театра не долбим. */
const IDLE_MS = Number(process.env.VAKHTANGOV_IDLE_MS || 60_000);
const HOT_FROM_MS = Date.parse(process.env.VAKHTANGOV_HOT_FROM || '2026-12-25T11:50:00+03:00');
/** Если лента театра лежит или застряла с sales_on=false, после этого времени идём в Ticketland напрямую. */
const SALE_OPEN_MS = Date.parse(process.env.VAKHTANGOV_SALE_OPEN || '2026-12-25T12:00:00+03:00');
const DIRECT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const AUTO_BOOK = process.env.VAKHTANGOV_AUTO_BOOK !== '0';
const MAX_PAIRS = 3;
const REBOOK_AFTER_MS = Number(process.env.VAKHTANGOV_REBOOK_AFTER_MS || 1_200);
/** Пока холд жив, свои места не берём повторно. После этого срока место снова в охоте. */
const HOLD_MS = Number(process.env.VAKHTANGOV_HOLD_MS || 16 * 60_000);
/** Одно место ловим максимум дважды: первая бронь и одна перебронь. */
const MAX_CATCHES_PER_SEAT = 2;
/** Сколько заказов одной даты одновременно. */
const PER_SHOW = Math.max(1, Number(process.env.VAKHTANGOV_PER_SHOW || 2));
/** Весь партер: 2 пары на заказ, много заказов, пока пары не кончатся. Env MAX_ORDERS=4 больше не режет. */
const MAX_ORDERS = 150;
const ROW_PARITY = '';
const BOT_TAG = String(process.env.VAKHTANGOV_BOT_TAG || '').trim();
/** Сколько мартовских постановок бронировать одновременно. */
const PARALLEL = Math.max(1, Number(process.env.VAKHTANGOV_PARALLEL || 8));
const LOG_MAX = 2 * 1024 * 1024;

/**
 * Мартовские сеансы. priority 0 бронируется первым в каждом круге.
 * Волшебная гора 26–27.03 — основной акцент. Онегин 01.03 и 31.03 на паузе.
 */
const SALE_TARGETS = [
  { show: 'volshebnaya-gora-1', titleRe: /волшебная\s*гора/i, stage: 'main', datetime: '2027-03-26-19-00-00', label: 'Волшебная гора 26.03 19:00', priority: 0, slot: 0 },
  { show: 'volshebnaya-gora-1', titleRe: /волшебная\s*гора/i, stage: 'main', datetime: '2027-03-27-19-00-00', label: 'Волшебная гора 27.03 19:00', priority: 1, slot: 1 },
  { show: 'king_lear', titleRe: /лир/i, stage: 'main', datetime: '2027-03-09-19-00-00', label: 'Король Лир 09.03 19:00', priority: 2, slot: 2 },
  { show: 'maskarade', titleRe: /маскарад/i, stage: 'main', datetime: '2027-03-13-19-00-00', label: 'Маскарад 13.03 19:00', priority: 3, slot: 3 },
];

/** Доп. даты через env: VAKHTANGOV_EXTRA_TARGETS=main:2026-12-22-19-00-00:Лир,... */
function loadExtraTargets() {
  const raw = String(process.env.VAKHTANGOV_EXTRA_TARGETS || '').trim();
  if (!raw) return [];
  return raw.split(/[,;]+/).map((chunk) => {
    const [stage, datetime, label] = chunk.trim().split(':');
    if (!stage || !datetime) return null;
    return {
      show: 'extra',
      stage,
      datetime,
      label: label || `${stage} ${datetime}`,
      titleHint: label || '',
    };
  }).filter(Boolean);
}

function formatLabel(prefix, datetime) {
  // 2026-12-22-19-00-00 → 22.12 19:00
  const m = String(datetime || '').match(/^(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})/);
  if (!m) return `${prefix} ${datetime}`;
  return `${prefix} ${m[3]}.${m[2]} ${m[4]}:${m[5]}`;
}

function datetimeToMs(datetime) {
  const m = String(datetime || '').match(/^(\d{4})-(\d{2})-(\d{2})-(\d{2})-(\d{2})(?:-(\d{2}))?$/);
  if (!m) return 0;
  return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}+03:00`) || 0;
}

const SHOW_RES = [
  { show: 'volshebnaya-gora-1', titleRe: /волшебная\s*гора/i, priority: 8 },
  { show: 'maskarade', titleRe: /маскарад/i, priority: 11 },
  { show: 'king_lear', titleRe: /лир/i, priority: 12 },
];

/** Март 2027, основная сцена: Гора, Маскарад, Лир. Гора 26–27 первыми. Онегин не берём. */
function discoverTargets(afisha) {
  const out = [];
  const stages = afisha && typeof afisha === 'object' ? Object.entries(afisha) : [];
  for (const [stage, shows] of stages) {
    if (stage !== 'main') continue;
    if (!shows || typeof shows !== 'object' || Array.isArray(shows)) continue;
    for (const [datetime, info] of Object.entries(shows)) {
      if (!/^2027-03-\d{2}-/.test(datetime)) continue;
      const title = String(info?.title || '').trim();
      if (!title || !info?.script) continue;
      const spec = SHOW_RES.find((s) => s.titleRe.test(title));
      if (!spec) continue;
      if (out.some((x) => x.datetime === datetime)) continue;
      const pinned = SALE_TARGETS.find((t) => t.datetime === datetime && t.titleRe.test(title));
      out.push({
        show: spec.show,
        stage,
        datetime,
        label: pinned?.label || formatLabel(title, datetime),
        titleHint: title,
        anyParter: false,
        priority: pinned ? pinned.priority : spec.priority,
        slot: pinned ? pinned.slot : 0,
      });
    }
  }
  for (const t of loadExtraTargets()) {
    if (out.some((x) => x.stage === t.stage && x.datetime === t.datetime)) continue;
    out.push({ ...t, priority: 20, anyParter: false, slot: 0 });
  }
  out.sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9) || datetimeToMs(a.datetime) - datetimeToMs(b.datetime));
  return out;
}

const holds = new Map();
const seenOpen = new Set();
const bookingInFlight = new Map();
/** Даты, которые бот уже видел закрытыми. Чужой спектакль берём только после открытия при нас. */
const salesWasClosed = new Set();

function log(line) {
  const s = `${new Date().toISOString()} ${line}\n`;
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > LOG_MAX) {
      fs.renameSync(LOG_FILE, `${LOG_FILE}.1`);
    }
    fs.appendFileSync(LOG_FILE, s);
  } catch { /* ignore */ }
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`);
}

function loadState() {
  try {
    const j = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    for (const [k, h] of Object.entries(j?.holds || {})) holds.set(k, h);
  } catch { /* first */ }
  try {
    const list = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8'));
    const n = new Map();
    for (const rec of list) {
      if (rec.action !== 'book' && rec.action !== 'rebook') continue;
      const k = rec.datetime;
      if (!k) continue;
      n.set(k, (n.get(k) || 0) + 1);
    }
    for (const [k, count] of n) {
      const prev = holds.get(k) || {};
      if (count < MAX_ORDERS) {
        if (prev.done) holds.set(k, { ...prev, successCount: count, done: false, orderOk: true });
        continue;
      }
      holds.set(k, { ...prev, successCount: count, done: true, orderOk: true });
    }
    if (n.size) saveState();
  } catch { /* no results yet */ }
  backfillOrders();
}

function backfillOrders() {
  try {
    const list = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8'));
    for (const rec of list) {
      if (rec.action !== 'book' && rec.action !== 'rebook') continue;
      const k = rec.datetime;
      if (!k || !SALE_TARGETS.some((t) => t.datetime === k)) continue;
      const seats = (rec.result?.seats || []).map((s) => `${s.row}-${s.place}`);
      if (!seats.length) continue;
      const prev = holds.get(k) || {};
      const orders = Array.isArray(prev.orders) ? [...prev.orders] : [];
      const orderId = rec.result?.orderId || null;
      if (orderId && orders.some((o) => o.orderId === orderId)) continue;
      orders.push({ at: Date.parse(rec.at) || 0, seats, orderId });
      holds.set(k, { ...prev, orders });
    }
    saveState();
  } catch { /* no results */ }
}

function activeExclude(prev) {
  const now = Date.now();
  const orders = Array.isArray(prev?.orders) ? prev.orders : [];
  if (!orders.length) return Array.isArray(prev?.seats) ? [...prev.seats] : [];
  const counts = new Map();
  const live = new Set();
  for (const o of orders) {
    const seats = o.seats || [];
    for (const s of seats) counts.set(s, (counts.get(s) || 0) + 1);
    if (now - (Number(o.at) || 0) < HOLD_MS) {
      for (const s of seats) live.add(s);
    }
  }
  const keys = [];
  for (const [seat, n] of counts) {
    if (n >= MAX_CATCHES_PER_SEAT || live.has(seat)) keys.push(seat);
  }
  return keys;
}

function saveState() {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  const obj = {};
  for (const [k, h] of holds) obj[k] = h;
  fs.writeFileSync(STATE_FILE, JSON.stringify({ holds: obj, updatedAt: new Date().toISOString() }, null, 2));
}

function saveResult(rec) {
  fs.mkdirSync(path.dirname(RESULTS_FILE), { recursive: true });
  let list = [];
  try { list = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8')); } catch {}
  list.push(rec);
  if (list.length > 300) list = list.slice(-300);
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(list, null, 2));
}

loadState();

function fetchAfisha() {
  return new Promise((resolve, reject) => {
    const req = https.get(AFISHA_URL, {
      headers: {
        Accept: 'application/json',
        Referer: 'https://vakhtangov.ru/',
        'Cache-Control': 'no-cache',
      },
    }, (res) => {
      clearTimeout(connectTimer);
      req.setTimeout(8000);
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`afisha HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          const raw = JSON.parse(Buffer.concat(chunks).toString());
          const data = typeof raw.data === 'string' ? JSON.parse(raw.data) : raw.data;
          resolve(data || {});
        } catch (e) {
          reject(e);
        }
      });
    });
    // Мёртвый хост обрываем быстро. После заголовков тело может идти медленно.
    const connectTimer = setTimeout(() => req.destroy(new Error('afisha timeout')), 2000);
    req.on('error', (err) => {
      clearTimeout(connectTimer);
      reject(err);
    });
  });
}

function parseRevealMs(info) {
  const s = String(info?.reveal_dt || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return 0;
  return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+03:00`) || 0;
}

function resolveTarget(afisha, target) {
  const stage = afisha[target.stage] || {};
  const info = stage[target.datetime];
  if (!info) return null;
  const tl = parseTlScript(info.script);
  if (!tl.path || !tl.accessHash) return null;
  return {
    ...target,
    title: info.title || target.label,
    hasTickets: !!info.has_tickets,
    salesOn: !!info.sales_on,
    path: tl.path,
    accessHash: tl.accessHash,
    performanceId: tl.performanceId,
    revealMs: parseRevealMs(info) || SALE_OPEN_MS,
  };
}

/** Последние пути Ticketland. Если vakhtangov.ru лёг в секунду старта, бронь идёт по ним. */
const knownFeb = new Map();

function loadKnown() {
  try {
    const list = JSON.parse(fs.readFileSync(KNOWN_FILE, 'utf8'));
    const allowed = new Set(SALE_TARGETS.map((t) => t.datetime));
    let pruned = false;
    for (const ev of list) {
      if (!ev?.datetime || !ev.path || !ev.accessHash || ev.anyParter) continue;
      if (!allowed.has(ev.datetime)) {
        pruned = true;
        continue;
      }
      knownFeb.set(ev.datetime, ev);
    }
    if (pruned) saveKnown();
  } catch { /* first run */ }
}

function saveKnown() {
  try {
    fs.mkdirSync(path.dirname(KNOWN_FILE), { recursive: true });
    fs.writeFileSync(KNOWN_FILE, JSON.stringify([...knownFeb.values()]));
  } catch { /* ignore */ }
}

function rememberFeb(ev) {
  if (!ev || ev.anyParter || !ev.path || !ev.accessHash) return;
  const prev = knownFeb.get(ev.datetime);
  const next = {
    datetime: ev.datetime,
    label: ev.label,
    show: ev.show,
    slot: ev.slot ?? 0,
    priority: ev.priority ?? 0,
    path: ev.path,
    accessHash: ev.accessHash,
    performanceId: ev.performanceId,
    revealMs: ev.revealMs || SALE_OPEN_MS,
    anyParter: false,
  };
  if (prev && prev.path === next.path && prev.accessHash === next.accessHash && prev.revealMs === next.revealMs) return;
  knownFeb.set(ev.datetime, next);
  saveKnown();
}

function directAllowed(ev) {
  if (!ev || ev.anyParter) return false;
  const start = Number(ev.revealMs) || SALE_OPEN_MS;
  const now = Date.now();
  return now >= start && now < start + DIRECT_WINDOW_MS;
}

function asDirect(ev) {
  return { ...ev, hasTickets: true, salesOn: true, direct: true, anyParter: false };
}

loadKnown();

async function notifyBook(subject, text) {
  return sendTransactionalMail({ to: NOTIFY, subject, text, bcc: BCC });
}

function shouldBook(key) {
  if (!AUTO_BOOK || (bookingInFlight.get(key) || 0) >= PER_SHOW) return false;
  const h = holds.get(key);
  if (!h) return true;
  if (h.done) return false;
  const successCount = Number(h.successCount || (h.orderOk || h.orderId ? 1 : 0));
  if (successCount >= MAX_ORDERS) return false;
  if (Date.now() < (h.cooldownUntil || 0)) return false;
  // Повтор только после успешной брони и истечения cooldown.
  if (successCount >= 1 && !h.orderOk) return false;
  return true;
}

function keepProgress(prev, patch) {
  return {
    ...(prev || {}),
    ...patch,
    successCount: prev?.successCount,
    done: prev?.done,
    orderId: patch.orderId || prev?.orderId,
    orderOk: prev?.orderOk === true ? true : (patch.orderOk ?? prev?.orderOk),
  };
}

async function tryBook(ev) {
  const key = ev.datetime;
  if (!shouldBook(key)) return;
  if (!ev.hasTickets || !ev.salesOn) {
    log(`skip ${ev.label}: hasTickets=${ev.hasTickets} salesOn=${ev.salesOn}`);
    return;
  }

  const wave = bookingInFlight.get(key) || 0;
  bookingInFlight.set(key, wave + 1);
  try {
    const prev = holds.get(key);
    const prevSuccess = Number(prev?.successCount || (prev?.orderOk ? 1 : 0));
    const isRebook = prevSuccess >= 1;
    const excludeSeatKeys = activeExclude(prev);
    const zone = 'весь партер, все ряды, от прохода';
    log(
      `${isRebook ? 'rebook' : 'book'} ${ev.label} path=${ev.path} pairs<=${MAX_PAIRS}` +
        ` zone=${zone}` +
        (excludeSeatKeys.length ? ` exclude=[${excludeSeatKeys.join(',')}]` : '') +
        ` wave=${wave} successWas=${prevSuccess}/${MAX_ORDERS}`,
    );
    const result = await Promise.race([
      bookVakhtangovParterPairs(
        { path: ev.path, accessHash: ev.accessHash, label: ev.label },
        {
          maxPairs: MAX_PAIRS,
          pairOffset: wave * MAX_PAIRS,
          excludeSeatKeys,
          contactIndex: (prevSuccess + wave) * 4 + Number(ev.slot || 0),
          rows: '*',
          placeMin: 1,
          placeMax: 400,
          aisleAfter: 12,
          rowParity: '',
          sectionsPrefer: '^партер$',
        },
      ),
      new Promise((_, reject) => setTimeout(() => reject(new Error('book timeout 120s')), 120_000)),
    ]);

    if (result.ok && result.paymentUrl) {
      const takenNow = (result.seats || []).map((s) => `${s.row}-${s.place}`);
      const fresh = holds.get(key) || {};
      const seenSeats = new Set(fresh.seats || []);
      for (const o of fresh.orders || []) {
        for (const s of o.seats || []) seenSeats.add(s);
      }
      const isRecatch = takenNow.some((s) => seenSeats.has(s));
      const mergedSeats = [...new Set([...(fresh.seats || []), ...excludeSeatKeys, ...takenNow])];
      const orders = Array.isArray(fresh.orders) ? [...fresh.orders] : [];
      orders.push({ at: Date.now(), seats: takenNow, orderId: result.orderId || null });
      const successCount = Number(fresh.successCount || (fresh.orderOk ? 1 : 0)) + 1;
      const done = successCount >= MAX_ORDERS;
      holds.set(key, {
        ...fresh,
        orderOk: true,
        successCount,
        rebookCount: Math.max(0, successCount - 1),
        done,
        bookedAt: Date.now(),
        cooldownUntil: done ? 0 : Date.now() + REBOOK_AFTER_MS,
        seats: mergedSeats,
        orders,
        prevSeats: excludeSeatKeys.length ? excludeSeatKeys : null,
        paymentUrl: result.paymentUrl,
        orderId: result.orderId || fresh.orderId || null,
      });
      saveState();
      saveResult({
        platform: 'vakhtangov-ticketland',
        action: isRebook ? 'rebook' : 'book',
        label: ev.label,
        show: ev.show,
        datetime: ev.datetime,
        at: new Date().toISOString(),
        result,
      });
      const seats = result.seats || [];
      // Пары в начало письма — до длинных URL, иначе в Gmail mobile их не видно.
      const pairLines = [];
      for (let i = 0; i + 1 < seats.length; i += 2) {
        const a = seats[i];
        const b = seats[i + 1];
        const sect = a.section || b.section || 'Партер';
        const price = Number(a.price) || Number(b.price) || 0;
        pairLines.push(
          `МЕСТА: ${sect}, ряд ${a.row}, места ${a.place}–${b.place} · ${price}₽ × 2 = ${price * 2}₽`,
        );
      }
      if (!pairLines.length && seats.length) {
        for (const s of seats) {
          pairLines.push(`МЕСТО: ${s.section || 'Партер'}, ряд ${s.row}, место ${s.place} — ${s.price}₽`);
        }
      }
      const seatShort = seats.length
        ? seats.map((s) => `р${s.row}м${s.place}`).join('+')
        : 'места?';
      const who = BOT_TAG ? `Вахтангов ${BOT_TAG}` : 'Вахтангов';
      const text = [
        isRecatch ? `🔁 ${who} — ПОВТОРНАЯ бронь (партер, пара)` : `✅ ${who} — бронь (партер, пара)`,
        `Спектакль: ${ev.label}`,
        `попытка: ${successCount}/${MAX_ORDERS}${done ? ' · дальше стоп' : ' · дальше к краям'}`,
        ...pairLines,
        `сумма: ${result.amount ?? '—'}₽`,
        result.orderId ? `orderId: ${result.orderId}` : null,
        `ОПЛАТА: ${result.paymentUrl}`,
        result.payPage ? `страница заказа: ${result.payPage}` : null,
        `покупатель: ${result.buyer?.name} <${result.buyer?.email}> ${result.buyer?.phone}`,
        `страница: https://vakhtangov.ru/show/${ev.show}/`,
      ]
        .filter(Boolean)
        .join('\n');
      log(
        `OK ${ev.label} #${successCount}/${MAX_ORDERS}${done ? ' DONE' : ''} seats=${seats.map((s) => `${s.row}-${s.place}`).join(',')} order=${result.orderId || '—'} pay=${result.paymentUrl}`,
      );
      if (result.orderId) {
        try {
          registerPendingPayment({
            platform: 'vakhtangov-ticketland',
            orderId: result.orderId,
            paymentUrl: result.paymentUrl || null,
            label: ev.label,
            amount: result.amount ?? null,
            tickets: seats.length,
            seats: pairLines.map((x) => x.replace(/^МЕСТА:\s*/, '')).join(' | ')
              || seats.map((s) => `р${s.row}м${s.place}`).join('+'),
            buyers: result.buyer || null,
            trackUntilMs: Date.now() + 45 * 60_000,
          });
        } catch (e) {
          log(`pay-track register fail: ${e.message}`);
        }
      }
      const whoShort = BOT_TAG ? `Вахтангов ${BOT_TAG}` : 'Вахтангов';
      await notifyBook(
        `${isRecatch ? '🔁' : '✅'} ${whoShort}: ${ev.label} · ${seatShort}${done ? ' · стоп' : ''}`,
        text,
      ).catch((e) => log(`mail fail: ${e.message}`));
      return;
    }

    log(`fail ${ev.label}: ${result.reason}${result.freeWindow ? ` window=[${result.freeWindow}]` : ''}`);
    const failCooldown =
      result.reason === 'performance_http' || result.reason === 'select_failed'
        ? 2_000
        : result.reason === 'no_parter_pairs' || result.reason === 'sold_out'
        ? 8_000
        : result.reason === 'order_create_failed' || result.reason === 'no_payment_url'
          ? 20_000
          : 4_000;
    const prevHold = holds.get(key);
    holds.set(key, keepProgress(prevHold, {
      lastFailReason: result.reason,
      emptyStreak: (prevHold?.emptyStreak || 0) + 1,
      cooldownUntil: Date.now() + failCooldown,
    }));
    saveState();
    saveResult({
      platform: 'vakhtangov-ticketland',
      action: 'book_fail',
      label: ev.label,
      datetime: ev.datetime,
      at: new Date().toISOString(),
      reason: result.reason,
      detail: result,
    });
  } catch (err) {
    log(`error ${ev.label}: ${err instanceof Error ? err.message : err}`);
    const prevHold = holds.get(key);
    const msg = err instanceof Error ? err.message : String(err);
    const is404 = /performance HTTP 404|performance_http/.test(msg);
    const is503 = /503|hallmap/.test(msg);
    holds.set(key, keepProgress(prevHold, {
      lastFailReason: 'exception',
      cooldownUntil: Date.now() + (is503 ? 3_000 : is404 ? 8_000 : 6_000),
    }));
    saveState();
  } finally {
    bookingInFlight.set(key, Math.max(0, (bookingInFlight.get(key) || 1) - 1));
  }
}

function fanOut(list) {
  const out = [];
  for (const ev of list) {
    for (let i = 0; i < PER_SHOW; i++) out.push(ev);
  }
  return out;
}

async function runPool(list, limit) {
  const queue = [...list];
  const workers = Math.min(Math.max(1, limit), queue.length || 1);
  if (!queue.length) return;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (queue.length) {
      const ev = queue.shift();
      if (!ev) return;
      await tryBook(ev);
    }
  }));
}

log(
  `start${BOT_TAG ? ` bot=${BOT_TAG}` : ''} sale=${SALE_TARGETS.map((t) => t.label).join(' | ')} idle=${IDLE_MS} hot=${HOT_INTERVAL_MS} from=${new Date(HOT_FROM_MS).toISOString()}` +
  ` pairs/order=${MAX_PAIRS} orders/show=${MAX_ORDERS} gap=${REBOOK_AFTER_MS}ms auto=${AUTO_BOOK}` +
  ` zone=весь партер все ряды aisle=12|13 parity=off parallel=${PARALLEL} perShow=${PER_SHOW}` +
  ` directAfter=${new Date(SALE_OPEN_MS).toISOString()}`,
);
log('order: март Гора 26–27 первыми, затем Лир 09, Маскарад 13; Онегин на паузе; чужие спектакли нет');

let lastIdleLog = 0;
let lastTargetsSig = '';
let lastDirectLog = 0;

function logDirect(reason, list) {
  if (!list.length || Date.now() - lastDirectLog < 30_000) return;
  lastDirectLog = Date.now();
  log(`${reason}: ${list.map((e) => e.label).join(', ')}`);
}

while (true) {
  let anyHot = false;
  try {
    const afisha = await fetchAfisha();
    const targets = discoverTargets(afisha);
    const sig = targets.map((t) => `${t.stage}:${t.datetime}`).join(',');
    if (sig !== lastTargetsSig) {
      lastTargetsSig = sig;
      log(targets.length
        ? `targets from feed (${targets.length}): ${targets.map((t) => t.label).join(', ')}`
        : `targets from feed: 0 (ждём Гора/Маскарад/Лир в ticketland_afisha)`);
    }
    const jobs = [];
    const forced = [];
    for (const t of targets) {
      const ev = resolveTarget(afisha, t);
      if (!ev) continue;
      rememberFeb(ev);
      if (!ev.salesOn) salesWasClosed.add(ev.datetime);
      if (!ev.anyParter && (ev.salesOn || directAllowed(ev))) anyHot = true;
      if (!seenOpen.has(ev.datetime)) {
        seenOpen.add(ev.datetime);
        log(`OPEN ${ev.label} title="${ev.title}" has=${ev.hasTickets} sales=${ev.salesOn} p=${ev.performanceId}`);
      }
      if (!ev.anyParter && !ev.salesOn && directAllowed(ev)) {
        forced.push(asDirect(ev));
        continue;
      }
      if (!(ev.hasTickets && ev.salesOn)) continue;
      if (ev.anyParter && !salesWasClosed.has(ev.datetime)) continue;
      jobs.push(ev);
    }
    const seenDt = new Set(targets.map((t) => t.datetime));
    for (const saved of knownFeb.values()) {
      if (seenDt.has(saved.datetime) || !directAllowed(saved)) continue;
      forced.push(asDirect(saved));
    }
    if (forced.length) logDirect('лента без цели, Ticketland напрямую', forced);
    if (!targets.length && !forced.length) {
      if (Date.now() - lastIdleLog > 10 * 60 * 1000) {
        lastIdleLog = Date.now();
        log(`в ленте нет целей продажи: ${SALE_TARGETS.map((t) => t.label).join(', ')}`);
      }
    } else {
      await runPool(fanOut([...forced, ...jobs]), PARALLEL);
    }
  } catch (err) {
    log(`poll: ${err instanceof Error ? err.message : err}`);
    const direct = [...knownFeb.values()]
      .filter(directAllowed)
      .sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9))
      .map(asDirect);
    if (direct.length) {
      anyHot = true;
      logDirect('лента недоступна, Ticketland напрямую', direct);
      await runPool(fanOut(direct), PARALLEL);
    }
  }
  const hot = anyHot || Date.now() >= HOT_FROM_MS;
  await new Promise((r) => setTimeout(r, hot ? HOT_INTERVAL_MS : IDLE_MS));
}
