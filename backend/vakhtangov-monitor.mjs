/**
 * Вахтангов sniper — Онегин / Маскарад / Король Лир.
 * Цели подтягиваются из ticketland_afisha по title (не хардкод дат).
 * Сектора: VAKHTANGOV_SECTIONS (default партер), fallback — VAKHTANGOV_ALLOW_ANY_SECTION=1.
 * Контакты: sniper-contacts.json. Почта — только при успехе.
 */
import fs from 'node:fs';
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
const AFISHA_URL = 'https://vakhtangov.ru/ticketland_afisha/data.json';

const NOTIFY = (process.env.VAKHTANGOV_NOTIFY_EMAIL
  || 'vladislav.leonenko@bk.ru,leonenkovlad2018@yandex.ru,gyrodin@mail.ru,iosif131999@gmail.com').trim();
const BCC = process.env.VAKHTANGOV_BCC || 'yaguda_io@mail.ru';
const INTERVAL_MS = Number(process.env.VAKHTANGOV_INTERVAL_MS || 5000);
const HOT_INTERVAL_MS = Number(process.env.VAKHTANGOV_HOT_INTERVAL_MS || 800);
const AUTO_BOOK = process.env.VAKHTANGOV_AUTO_BOOK !== '0';
const MAX_PAIRS = Number(process.env.VAKHTANGOV_MAX_PAIRS || 1);
const REBOOK_AFTER_MS = Number(process.env.VAKHTANGOV_REBOOK_AFTER_MS || 20 * 60 * 1000);
/** Сколько успешных повторов после первой брони (1 = всего 2 успеха на сеанс). */
const MAX_REBOOKS = Math.max(0, Number(process.env.VAKHTANGOV_MAX_REBOOKS ?? 1));
const LOG_MAX = 2 * 1024 * 1024;

/**
 * Паттерны спектаклей. Даты НЕ хардкодим — берём всё, что есть в ленте под titleRe.
 * stages: пусто = все сцены; иначе whitelist (main/new/studia/…).
 */
const SHOW_MATCHERS = [
  { show: 'onegin', titleRe: /онегин/i, labelPrefix: 'Онегин', stages: ['main'] },
  { show: 'maskarade', titleRe: /маскарад/i, labelPrefix: 'Маскарад', stages: ['main'] },
  { show: 'king_lear', titleRe: /король\s*лир|(^|\s)лир(\s|$)/i, labelPrefix: 'Король Лир', stages: ['main'] },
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

/** Собрать живые цели из афиши по title + опциональный хардкод EXTRA. */
function discoverTargets(afisha) {
  const out = [];
  const seen = new Set();
  const now = Date.now() - 3 * 3600_000; // ещё ловим «сегодня вечером»
  for (const matcher of SHOW_MATCHERS) {
    const stageFilter = matcher.stages?.length ? new Set(matcher.stages) : null;
    for (const [stage, events] of Object.entries(afisha || {})) {
      if (!events || typeof events !== 'object') continue;
      if (stageFilter && !stageFilter.has(stage)) continue;
      for (const [datetime, info] of Object.entries(events)) {
        const title = String(info?.title || '');
        if (!matcher.titleRe.test(title)) continue;
        if (datetimeToMs(datetime) && datetimeToMs(datetime) < now) continue;
        const key = `${stage}|${datetime}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          show: matcher.show,
          titleHint: matcher.labelPrefix,
          stage,
          datetime,
          label: formatLabel(matcher.labelPrefix, datetime),
        });
      }
    }
  }
  for (const t of loadExtraTargets()) {
    const key = `${t.stage}|${t.datetime}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  out.sort((a, b) => datetimeToMs(a.datetime) - datetimeToMs(b.datetime));
  return out;
}

const holds = new Map();
const seenOpen = new Set();
const bookingInFlight = new Set();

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
      if (count < 1 + MAX_REBOOKS) continue;
      const prev = holds.get(k) || {};
      holds.set(k, { ...prev, successCount: count, done: true, orderOk: true });
    }
    if (n.size) saveState();
  } catch { /* no results yet */ }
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

async function fetchAfisha() {
  const res = await fetch(AFISHA_URL, {
    headers: { Accept: 'application/json', Referer: 'https://vakhtangov.ru/' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`afisha HTTP ${res.status}`);
  const raw = await res.json();
  const data = typeof raw.data === 'string' ? JSON.parse(raw.data) : raw.data;
  return data || {};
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
  };
}

async function notifyBook(subject, text) {
  return sendTransactionalMail({ to: NOTIFY, subject, text, bcc: BCC });
}

function shouldBook(key) {
  if (!AUTO_BOOK || bookingInFlight.has(key)) return false;
  const h = holds.get(key);
  if (!h) return true;
  // Уже исчерпали: 1-я бронь + MAX_REBOOKS повторов — больше не трогаем сеанс.
  if (h.done) return false;
  const successCount = Number(h.successCount || (h.orderOk || h.orderId ? 1 : 0));
  if (successCount >= 1 + MAX_REBOOKS) return false;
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

  bookingInFlight.add(key);
  try {
    const prev = holds.get(key);
    const prevSuccess = Number(prev?.successCount || (prev?.orderOk ? 1 : 0));
    const isRebook = prevSuccess >= 1;
    const excludeSeatKeys = isRebook ? (prev?.seats || []) : [];
    log(
      `${isRebook ? 'rebook' : 'book'} ${ev.label} path=${ev.path} pairs<=${MAX_PAIRS}` +
        (excludeSeatKeys.length ? ` exclude=[${excludeSeatKeys.join(',')}]` : '') +
        ` successWas=${prevSuccess}/${1 + MAX_REBOOKS}`,
    );
    const result = await Promise.race([
      bookVakhtangovParterPairs(
        { path: ev.path, accessHash: ev.accessHash, label: ev.label },
        { maxPairs: MAX_PAIRS, excludeSeatKeys },
      ),
      new Promise((_, reject) => setTimeout(() => reject(new Error('book timeout 120s')), 120_000)),
    ]);

    if (result.ok && result.paymentUrl) {
      const successCount = prevSuccess + 1;
      const done = successCount >= 1 + MAX_REBOOKS;
      holds.set(key, {
        orderOk: true,
        successCount,
        rebookCount: Math.max(0, successCount - 1),
        done,
        bookedAt: Date.now(),
        // после финальной брони cooldown не нужен — done стопит навсегда
        cooldownUntil: done ? 0 : Date.now() + REBOOK_AFTER_MS,
        seats: (result.seats || []).map((s) => `${s.row}-${s.place}`),
        prevSeats: excludeSeatKeys.length ? excludeSeatKeys : (prev?.seats || null),
        paymentUrl: result.paymentUrl,
        orderId: result.orderId || null,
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
      const text = [
        isRebook ? '🔁 Вахтангов — ПОВТОРНАЯ бронь (партер, пара)' : '✅ Вахтангов — бронь (партер, пара)',
        `Спектакль: ${ev.label}`,
        `попытка: ${successCount}/${1 + MAX_REBOOKS}${done ? ' · дальше стоп' : ''}`,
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
        `OK ${ev.label} #${successCount}/${1 + MAX_REBOOKS}${done ? ' DONE' : ''} seats=${seats.map((s) => `${s.row}-${s.place}`).join(',')} order=${result.orderId || '—'} pay=${result.paymentUrl}`,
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
      await notifyBook(
        `${isRebook ? '🔁' : '✅'} Вахтангов: ${ev.label} · ${seatShort}${done ? ' · стоп' : ''}`,
        text,
      ).catch((e) => log(`mail fail: ${e.message}`));
      return;
    }

    log(`fail ${ev.label}: ${result.reason}`);
    const failCooldown =
      result.reason === 'performance_http'
        ? 15 * 60_000
        : result.reason === 'no_parter_pairs' || result.reason === 'sold_out'
        ? 20_000
        : result.reason === 'order_create_failed' || result.reason === 'no_payment_url'
          ? 45_000
          : 15_000;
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
    const is404 = /performance HTTP 404|performance_http/.test(err instanceof Error ? err.message : String(err));
    holds.set(key, keepProgress(prevHold, {
      lastFailReason: 'exception',
      cooldownUntil: Date.now() + (is404 ? 15 * 60_000 : 30_000),
    }));
    saveState();
  } finally {
    bookingInFlight.delete(key);
  }
}

log(
  `start matchers=${SHOW_MATCHERS.map((m) => m.show).join('|')} interval=${INTERVAL_MS}/${HOT_INTERVAL_MS}` +
  ` pairs=${MAX_PAIRS} rebooks=${MAX_REBOOKS} auto=${AUTO_BOOK}` +
  ` sections=${process.env.VAKHTANGOV_SECTIONS || 'партер'} anySection=${process.env.VAKHTANGOV_ALLOW_ANY_SECTION === '1' ? 1 : 0}`,
);
log('mail: only on successful book; targets←afisha title match; contacts←sniper-contacts.json');

let lastIdleLog = 0;
let lastTargetsSig = '';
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
        : `targets from feed: 0 (ждём Онегин/Маскарад/Лир в ticketland_afisha)`);
    }
    const jobs = [];
    for (const t of targets) {
      const ev = resolveTarget(afisha, t);
      if (!ev) continue;
      anyHot = true;
      if (!seenOpen.has(ev.datetime)) {
        seenOpen.add(ev.datetime);
        log(`OPEN ${ev.label} title="${ev.title}" has=${ev.hasTickets} sales=${ev.salesOn} p=${ev.performanceId}`);
      }
      if (ev.hasTickets && ev.salesOn) jobs.push(ev);
    }
    if (!targets.length) {
      if (Date.now() - lastIdleLog > 10 * 60 * 1000) {
        lastIdleLog = Date.now();
        log(`в ленте Ticketland нет Онегин/Маскарад/Лир (matchers active, ждём появление дат)`);
      }
    } else {
      for (const ev of jobs) await tryBook(ev);
    }
  } catch (err) {
    log(`poll: ${err instanceof Error ? err.message : err}`);
  }
  await new Promise((r) => setTimeout(r, anyHot ? HOT_INTERVAL_MS : INTERVAL_MS));
}
