/**
 * Монитор старта продаж + авто-бронирование (24/7, автономный).
 *
 * Поллит сессии и как только открываются продажи — бронирует пары соседних мест
 * для покупателей, сохраняет результат в data/sniper-results.json и шлёт письмо
 * со всеми ссылками на оплату (несколько получателей + BCC).
 *
 * Пример (напрямую по sessionId):
 *   node sniper-monitor.mjs --session 135037141 --session 135088882 \
 *     --contacts-file sniper-contacts.json \
 *     --notify-email "a@bk.ru,b@yandex.ru,info@prime-coder.ru" --bcc yaguda_io@mail.ru
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import {
  resolveEventSessions,
  getSessionAvailability,
  bookSeatsViaApi,
  renewPayment,
  getPayment,
  MXAT_APP_KEY,
} from './services/afishaApiBooking.js';
import { sendTransactionalMail, isMailConfigured } from './services/mail/transporter.js';
import { registerPendingPayment } from './services/sniperPaymentTracker.js';
import { MHT_KABALA_PREFERENCE } from './utils/findBestSeatsInHall.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '.env') });
const RESULTS_FILE = path.join(__dirname, 'data', 'sniper-results.json');
const BLACKLIST_FILE = path.join(__dirname, 'data', 'sniper-contacts-blacklist.json');

function loadBlacklist() {
  try { return new Set(JSON.parse(fs.readFileSync(BLACKLIST_FILE, 'utf-8'))); } catch { return new Set(); }
}
function saveBlacklist(set) {
  fs.mkdirSync(path.dirname(BLACKLIST_FILE), { recursive: true });
  fs.writeFileSync(BLACKLIST_FILE, JSON.stringify([...set], null, 2));
}
let contactBlacklist = loadBlacklist();


function parseArgs(argv) {
  // Днём — раз в 30с (Афиша режет чаще). Ночь режется отдельно (см. isNightMsk).
  const args = { sessions: [], interval: 30000, appKey: MXAT_APP_KEY, concurrency: 2, maxTries: 3, contactsFile: 'sniper-contacts.json', excludeMonth: 'сентябр', spectacle: 'Кабала святош' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], n = argv[i + 1];
    if (a === '--url') args.url = n, i++;
    else if (a === '--session') args.sessions.push(n), i++;
    else if (a === '--contacts-file') args.contactsFile = n, i++;
    else if (a === '--results-file') args.resultsFile = n, i++;
    else if (a === '--notify-email') args.notifyEmail = n, i++;
    else if (a === '--bcc') args.bcc = n, i++;
    else if (a === '--interval') args.interval = Number(n), i++;
    else if (a === '--pairs') args.pairs = Number(n), i++;
    else if (a === '--concurrency') args.concurrency = Number(n), i++;
    else if (a === '--max-tries') args.maxTries = Number(n), i++;
    else if (a === '--app-key') args.appKey = n, i++;
    else if (a === '--exclude-month') args.excludeMonth = n, i++;
    else if (a === '--exclude-dates') args.excludeDates = String(n).split(',').map((s) => s.trim()).filter(Boolean), i++;
    else if (a === '--spectacle') args.spectacle = n, i++;
    else if (a === '--parter-rows') args.parterRows = String(n).split('-').map((x) => Number(x.trim())), i++;
    else if (a === '--only-parter') args.onlyParter = true;
    else if (a === '--contacts-slice') args.contactsSlice = String(n).split(':').map((x) => Number(x.trim())), i++;
    else if (a === '--poll-phase') args.pollPhase = Number(n) === 1 ? 1 : 0, i++;
  }
  return args;
}

const FAST_POLL_MS = 2000;
const FAST_POLL_FROM_SEC = 11 * 3600 + 58 * 60;
const FAST_POLL_TO_SEC = 12 * 3600 + 10 * 60;
/** Ночь МСК: выкладки нет — не трогаем API. */
const NIGHT_FROM_SEC = 23 * 3600;
const NIGHT_TO_SEC = 9 * 3600;
const NIGHT_SLEEP_MS = 10 * 60 * 1000;
const RATE_LIMIT_BACKOFF_MS = 120_000;

function mskSecondsOfDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Moscow',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const n = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  return n('hour') * 3600 + n('minute') * 60 + n('second');
}

function isNightMsk(now = new Date()) {
  const sec = mskSecondsOfDay(now);
  return sec >= NIGHT_FROM_SEC || sec < NIGHT_TO_SEC;
}

/** С 11:58 до 12:10 — чаще (старт продаж), иначе null → обычный дневной interval. */
function fastPollWait(phase) {
  const sec = mskSecondsOfDay();
  if (sec < FAST_POLL_FROM_SEC || sec >= FAST_POLL_TO_SEC) return null;
  const offset = phase === 1 ? FAST_POLL_MS / 2 : 0;
  const mod = (Date.now() - offset) % FAST_POLL_MS;
  return mod === 0 ? FAST_POLL_MS : FAST_POLL_MS - mod;
}

function loadContacts(file) {
  const p = path.resolve(__dirname, file);
  const data = JSON.parse(fs.readFileSync(p, 'utf-8'));
  if (!Array.isArray(data) || !data.length) throw new Error(`Нет контактов в ${p}`);
  return data
    .map((c) => ({ name: String(c.name || '').trim(), email: String(c.email || '').trim(), phone: String(c.phone || '').trim() }))
    .filter((c) => c.name && c.email && !contactBlacklist.has(c.email));
}

// «2026-09-18T19:00:00» (время МХТ/Москвы без зоны) → «пт, 18 сентября · 19:00».
function formatRuDate(iso) {
  if (!iso) return '';
  const raw = String(iso).trim();
  const withZone = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw) ? `${raw}+03:00` : raw;
  const d = new Date(withZone);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('ru-RU', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Moscow',
    hour12: false,
  });
}

function saveResults(record) {
  fs.mkdirSync(path.dirname(RESULTS_FILE), { recursive: true });
  let list = [];
  try { list = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf-8')); } catch {}
  list.push(record);
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(list, null, 2));
}

function markHoldCancelled(rec, r) {
  r.status = 'cancelled';
  const sid = String(rec.sessionId);
  const set = bookedSeatIdsBySession.get(sid);
  let allowRebook = false;
  for (const id of r.seatIds || []) {
    const n = seatBookCount.get(`${sid}:${id}`) || 1;
    if (n >= 2) {
      if (!bookedSeatIdsBySession.has(sid)) bookedSeatIdsBySession.set(sid, new Set());
      bookedSeatIdsBySession.get(sid).add(id);
    } else {
      allowRebook = true;
      set?.delete(id);
    }
  }
  if ((bookedPairs.get(sid) || 0) > 0) bookedPairs.set(sid, (bookedPairs.get(sid) || 1) - 1);
  console.log(`[renew] ${r.orderId}: заказ отменён/истёк — ${allowRebook ? 'одна перебронь ещё разрешена' : 'лимит переброни (1) исчерпан, места больше не берём'}.`);
}

// Продление броней. POST /payments повторно часто отвечает 400, хотя холд жив.
// Сначала GET: отменяем только если Афиша сама сказала cancelled/expired.
// Пока окно больше 25 минут — ссылку из письма не трогаем.
const RENEW_EVERY_MS = 5 * 60 * 1000;
const RENEW_WHEN_REMAIN_UNDER_S = 25 * 60;

async function renewReservations(appKey) {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf-8')); } catch { return; }
  if (!Array.isArray(list) || !list.length) return;
  let changed = false;
  for (const rec of list) {
    for (const r of rec.results || []) {
      if (!r.orderId) continue;
      if (r.status === 'success' || r.status === 'cancelled') continue;
      let payment = null;
      try {
        payment = await getPayment(r.orderId, appKey);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.log(`[renew] ${r.orderId}: не прочитал платёж (${msg.slice(0, 80)}) — повторю`);
        await new Promise((res) => setTimeout(res, 250));
        continue;
      }
      const st = String(payment?.status || '').toLowerCase();
      if (st === 'success' || st === 'paid') {
        r.status = 'success';
        changed = true;
        console.log(`[renew] ${r.orderId}: оплачен`);
        continue;
      }
      if (st === 'cancelled' || st === 'canceled' || st === 'expired') {
        markHoldCancelled(rec, r);
        changed = true;
        await new Promise((res) => setTimeout(res, 250));
        continue;
      }
      if (payment?.payUrl) r.paymentUrl = payment.payUrl;
      if (payment?.qrCode) r.qrCode = payment.qrCode;
      r.status = payment?.status || r.status;
      r.remainingTime = payment?.remainingTime;
      changed = true;
      const remain = Number(payment?.remainingTime);
      if (Number.isFinite(remain) && remain > RENEW_WHEN_REMAIN_UNDER_S) {
        await new Promise((res) => setTimeout(res, 100));
        continue;
      }
      try {
        const p = await renewPayment(r.orderId, appKey);
        if (p?.payUrl) r.paymentUrl = p.payUrl;
        if (p?.status) r.status = p.status;
        if (p?.remainingTime != null) r.remainingTime = p.remainingTime;
        if (p?.qrCode) r.qrCode = p.qrCode;
        console.log(`[renew] ${r.orderId}: бронь продлена, окно оплаты ${r.remainingTime}с`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.log(`[renew] ${r.orderId}: продлить не вышло (${msg.slice(0, 80)}), холд не помечаю отменённым`);
      }
      await new Promise((res) => setTimeout(res, 250));
    }
  }
  if (changed) fs.writeFileSync(RESULTS_FILE, JSON.stringify(list, null, 2));
}

async function notifyEmail(record, notifyEmail, bcc) {
  const recipients = String(notifyEmail || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  if (!recipients.length) return { ok: false, reason: 'no_email' };
  const lines = record.results.map((r) => `${r.name || '—'} (${r.email || '—'})${r.phone ? ' · ' + r.phone : ''} | ${r.seats} | ${r.totalPrice} ₽ | ${r.paymentUrl}`);
  const errLines = record.errors.map((e) => `${e.email || e.name}: ${e.error}`);
  const text = [
    `Сессия: ${record.sessionId}${record.date ? ` · ${formatRuDate(record.date)}` : ''}`,
    `Забронировано: ${record.results.length} заказов`,
    '',
    'Ссылки на оплату:',
    ...lines.map((l) => '  ' + l),
    ...(errLines.length ? ['', 'Не удалось:', ...errLines.map((l) => '  ' + l)] : []),
    '',
    'Сгенерировано снипером biletvsem.',
  ].join('\n');
  return sendTransactionalMail({
    to: recipients.join(', '),
    subject: `🔥 Кабала святош: забронировано ${record.results.length} заказов`,
    text,
    bcc,
  });
}

const args = parseArgs(process.argv);
let contacts = loadContacts(args.contactsFile);
if (Array.isArray(args.contactsSlice) && args.contactsSlice.length === 2) {
  const [from, to] = args.contactsSlice;
  contacts = contacts.slice(from, to);
}
console.log(`Контактов: ${contacts.length} (пар к брони: ${args.pairs ?? contacts.length})`);
if (!isMailConfigured()) console.warn('⚠️  Почта не настроена (EMAIL_HOST/USER/PASS). Письмо не уйдёт — но ссылки будут в data/sniper-results.json.');

let targetSessions = args.sessions;
if (args.url && targetSessions.length === 0) {
  console.log(`Резолвлю сессии: ${args.url}`);
  const { sessions, appKey } = await resolveEventSessions(args.url, args.appKey);
  args.appKey = appKey;
  console.log('Сессии события:');
  for (const s of sessions) console.log(`  ${s.sessionId} | ${s.date} | ${s.status}`);
  // Исключаем месяцы (по умолчанию сентябрь).
  const excl = String(args.excludeMonth || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
  let kept = sessions.filter((s) => !excl.some((m) => (s.date || '').toLowerCase().includes(m)));
  // Исключаем конкретные даты декабря (--exclude-dates 21).
  if (args.excludeDates?.length) {
    kept = kept.filter((s) => {
      const d = (s.date || '').toLowerCase();
      if (!d.includes('декабр')) return true; // не декабрь — оставляем
      return !args.excludeDates.some((t) => d.includes(t.toLowerCase()));
    });
  }
  for (const s of sessions) {
    if (!kept.includes(s)) console.log(`  ⏭️ исключаю: ${s.sessionId} | ${s.date}`);
  }
  targetSessions = kept.map((s) => s.sessionId);
  if (!targetSessions.length) {
    console.error('Нет целевых сессий после фильтрации. Проверь даты на странице события.');
    process.exit(1);
  }
  console.log('Целевые сессии:', targetSessions.join(', '));
}
if (!targetSessions.length) {
  console.error('Укажите --url или --session <id>.');
  process.exit(1);
}

// Целевые сессии: "sessionId[:pairs]" → сколько пар бронировать на каждую.
const defaultPairs = args.pairs ?? contacts.length;
const sessionTargets = new Map();
const sessionContacts = new Map();
let contactCursor = 0;
for (const raw of targetSessions) {
  const [id, cnt] = String(raw).split(':');
  if (!id) continue;
  const pairs = cnt ? Number(cnt) : defaultPairs;
  sessionTargets.set(id, pairs);
  // каждой сессии — свой непересекающийся срез контактов (первые 20 пар → первые 20 контактов и т.д.)
  sessionContacts.set(id, contacts.slice(contactCursor, contactCursor + pairs));
  contactCursor += pairs;
}
targetSessions = [...sessionTargets.keys()];

// Идемпотентность при рестарте PM2: сколько пар уже забронировано на каждой сессии.
const bookedPairs = new Map();
try {
  const prev = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf-8'));
  for (const rec of prev) {
    const sid = String(rec.sessionId);
    const active = (rec.results || []).filter((r) => r.status !== 'cancelled').length;
    bookedPairs.set(sid, (bookedPairs.get(sid) || 0) + active);
  }
  if (bookedPairs.size) console.log('Уже забронировано ранее:', [...bookedPairs].map(([k, v]) => `${k}(${v} пар)`).join(', '));
} catch {}
console.log('\nЦели:');
for (const sid of targetSessions) console.log(`  ${sid} → ${sessionTargets.get(sid)} пар (забронировано: ${bookedPairs.get(sid) || 0})`);
console.log(`\nМониторинг старт. День: ${args.interval}мс, ночь 23:00–09:00 МСК — сон. Concurrency ${args.concurrency}. Приоритет: МХТ.\n`);

// Место: 1 бронь + 1 перебронь, дальше skip навсегда (и после рестарта тоже).
const bookedSeatIdsBySession = new Map();
const seatBookCount = new Map();
try {
  const prev = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf-8'));
  for (const rec of prev) {
    const sid = String(rec.sessionId);
    for (const r of rec.results || []) {
      const cancelled = r.status === 'cancelled';
      for (const id of r.seatIds || []) {
        const k = `${sid}:${id}`;
        const n = (seatBookCount.get(k) || 0) + 1;
        seatBookCount.set(k, n);
        if (!cancelled || n >= 2) {
          if (!bookedSeatIdsBySession.has(sid)) bookedSeatIdsBySession.set(sid, new Set());
          bookedSeatIdsBySession.get(sid).add(id);
        }
      }
    }
  }
} catch {}
const lastNoPairAt = new Map();
const lastHuntLog = new Map();
const lastCaptchaAlert = new Map();
const lastClosedLog = new Map();
const seatPreference = MHT_KABALA_PREFERENCE
  .filter((p) => !args.onlyParter || (String(p.level).includes('партер') && !String(p.level).includes('ложа')))
  .map((p) => (
    Array.isArray(args.parterRows) && args.parterRows.length === 2
    && String(p.level).includes('партер') && !String(p.level).includes('ложа')
      ? { ...p, rows: args.parterRows }
      : p
  ));
let lastRenewAt = 0;

console.log(`Мониторинг лучших мест по всем переданным датам, края не берём.${args.parterRows ? ` Партер ряды ${args.parterRows.join('-')}.` : ''} Быстрый опрос 11:58–12:10 (${FAST_POLL_MS}мс), фаза ${args.pollPhase === 1 ? 1 : 0}.`);
let rateLimitUntil = 0;
let lastNightLog = 0;
while (true) {
  if (isNightMsk()) {
    if (Date.now() - lastNightLog > 30 * 60_000) {
      lastNightLog = Date.now();
      const t = new Date().toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow', hour12: false });
      console.log(`[${t}] 🌙 ночь МСК (23:00–09:00) — API не трогаем, сон ${NIGHT_SLEEP_MS / 60000} мин`);
    }
    await new Promise((r) => setTimeout(r, NIGHT_SLEEP_MS));
    continue;
  }
  if (Date.now() < rateLimitUntil) {
    const left = Math.ceil((rateLimitUntil - Date.now()) / 1000);
    const t = new Date().toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow', hour12: false });
    console.log(`[${t}] ⏸ backoff лимита Афиши ещё ${left}с`);
    await new Promise((r) => setTimeout(r, Math.min(30_000, rateLimitUntil - Date.now())));
    continue;
  }
  const quotaLeft = (id) => (sessionTargets.get(id) || 0) - (bookedPairs.get(id) || 0) > 0;
  const turn = targetSessions.filter((id) => quotaLeft(id));
  let hotWork = false;
  let hitRateLimit = false;
  for (const sid of turn) {
    const target = sessionTargets.get(sid);
    const booked = bookedPairs.get(sid) || 0;
    const remaining = target - booked;

    const a = await getSessionAvailability(sid, args.appKey);
    const t = new Date().toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow', hour12: false });
    const isHot = true;
    if (remaining <= 0) continue;
    const huntingBest = true;

    if (a.availableCount > 0) {
      if (Date.now() - (lastHuntLog.get(sid) || 0) > 60_000) {
        lastHuntLog.set(sid, Date.now());
        console.log(`[${t}] 🔥 ${sid}: доступно ${a.availableCount} мест (${a.minPrice}₽). Бронирую ещё ${remaining} пар(ы)...`);
      }
      let seatSet = bookedSeatIdsBySession.get(sid);
      if (!seatSet) { seatSet = new Set(); bookedSeatIdsBySession.set(sid, seatSet); }
      const cs = sessionContacts.get(sid);
      const pool = cs && cs.length ? cs : contacts;
      const sessionContactsList = pool.filter((c) => c?.email && !contactBlacklist.has(c.email));
      if (!sessionContactsList.length) {
        console.log(`[${t}] ${sid}: все контакты в чёрном списке, бронь пропущена`);
        continue;
      }
      if (isHot) hotWork = true;
      const { results, errors } = await bookSeatsViaApi({
        sessionId: sid,
        appKey: args.appKey,
        pairCount: remaining,
        contacts: sessionContactsList,
        concurrency: args.concurrency,
        maxTries: args.maxTries,
        preference: seatPreference,
        preferOnly: huntingBest,
        skipSeatIds: seatSet,
      });
      if (results.length || errors.length) {
        bookedPairs.set(sid, booked + results.length);
        for (const r of results) {
          for (const id of r.seatIds || []) {
            const k = `${sid}:${id}`;
            seatBookCount.set(k, (seatBookCount.get(k) || 0) + 1);
            seatSet.add(id);
          }
          if (r.orderId) {
            try {
              registerPendingPayment({
                platform: 'afisha',
                orderId: r.orderId,
                paymentUrl: r.paymentUrl || null,
                label: formatRuDate(a.time) || sid,
                eventId: sid,
                amount: r.totalPrice ?? null,
                tickets: (r.seatIds || []).length || 2,
                seats: r.seats || null,
                trackUntilMs: Date.now() + 6 * 3600_000,
              });
            } catch { /* ledger best-effort */ }
          }
        }
        const record = { sessionId: sid, date: a.time, label: formatRuDate(a.time), spectacle: args.spectacle, bookedAt: new Date().toISOString(), results, errors };
        saveResults(record);
        console.log(`\n✅ ${sid}: +${results.length} заказов (всего ${bookedPairs.get(sid)}/${target} пар), ошибок ${errors.length}.`);
        for (const r of results) console.log(`   ${r.name} (${r.email}) | ${r.seats} | ${r.totalPrice} ₽ | ${r.paymentUrl}`);
        for (const e of errors) {
          console.log(`   ❌ ${e.name || e.email}: ${e.error}`);
          if (/VALIDATION_FAILED|не может быть оформлен|заблокирован|blacklisted/i.test(String(e.error))) {
            const email = e.email || String(e.error).match(/[\w.-]+@[\w.-]+\.\w+/)?.[0];
            if (email && !contactBlacklist.has(email)) {
              contactBlacklist.add(email);
              saveBlacklist(contactBlacklist);
              console.log(`   🚫 ${email} занесён в чёрный список (Afisha/Yandex блок).`);
            }
          }
        }
        const mail = await notifyEmail(record, args.notifyEmail || contacts[0].email, args.bcc || 'yaguda_io@mail.ru');
        console.log(`📧 Письмо: ${mail.ok ? `отправлено (${mail.via})` : 'не отправлено — ' + (mail.reason || 'нет')}`);
        console.log('Ссылки сохранены в data/sniper-results.json\n');
      } else if (Date.now() - (lastNoPairAt.get(sid) || 0) > 60000) {
        console.log(`[${t}] ${sid}: доступно ${a.availableCount} мест, но новых свободных пар нет — жду выкладки (осталось ${remaining} пар).`);
        lastNoPairAt.set(sid, Date.now());
      }
    } else if (a.captchaBlocked) {
      hitRateLimit = true;
      if (Date.now() - (lastCaptchaAlert.get(sid) || 0) > 180000) {
        lastCaptchaAlert.set(sid, Date.now());
        console.log(`[${t}] 🔴 ${sid}: КАПЧА/429 (${a.error}) | осталось ${remaining} пар`);
      }
      break; // не жжём остальные сессии тем же IP
    } else if (Date.now() - (lastClosedLog.get(sid) || 0) > 60_000) {
      lastClosedLog.set(sid, Date.now());
      console.log(`[${t}] ${sid}: закрыто (${a.availableCount} мест)${a.error ? ' — ' + a.error : ''} | осталось ${remaining} пар`);
    }
  }
  if (hitRateLimit) {
    rateLimitUntil = Date.now() + RATE_LIMIT_BACKOFF_MS;
    await new Promise((r) => setTimeout(r, RATE_LIMIT_BACKOFF_MS));
    continue;
  }
  // Продление активных броней — только днём, чтобы не кормить 429 ночью/в backoff.
  if (Date.now() - lastRenewAt > RENEW_EVERY_MS) {
    lastRenewAt = Date.now();
    await renewReservations(args.appKey);
  }
  // День: args.interval (30с). Окно старта продаж 11:58–12:10 — чаще.
  const fastWait = hotWork ? null : fastPollWait(args.pollPhase === 1 ? 1 : 0);
  const closedWait = fastWait == null ? Math.max(args.interval, 30_000) : fastWait;
  await new Promise((r) => setTimeout(r, hotWork ? 200 : closedWait));
}
