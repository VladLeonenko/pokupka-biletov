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
  bookOneOrder,
  renewPayment,
  getPayment,
  getHallJson,
  nspkUrlFromPayment,
  isAfishaRateLimitedMessage,
  pickAfishaProxy,
  afishaCallOpts,
  checkAfishaAuth,
  MXAT_APP_KEY,
} from './services/afishaApiBooking.js';
import { sendTransactionalMail, isMailConfigured } from './services/mail/transporter.js';
import { registerPendingPayment } from './services/sniperPaymentTracker.js';
import { notifyOps } from './services/sniperOpsNotify.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '.env') });
let RESULTS_FILE = path.join(__dirname, 'data', 'sniper-results.json');
const BLACKLIST_FILE = path.join(__dirname, 'data', 'sniper-contacts-blacklist.json');

function loadBlacklist() {
  try { return new Set(JSON.parse(fs.readFileSync(BLACKLIST_FILE, 'utf-8'))); } catch { return new Set(); }
}
function saveBlacklist(set) {
  fs.mkdirSync(path.dirname(BLACKLIST_FILE), { recursive: true });
  fs.writeFileSync(BLACKLIST_FILE, JSON.stringify([...set], null, 2));
}
let contactBlacklist = loadBlacklist();


/** `--pairs 0` и `sessionId:0` — без потолка. Иначе бот замолкает после N пар. */
function pairTarget(raw, fallback) {
  const n = raw == null || raw === '' ? Number(fallback) : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return Infinity;
  return n;
}

function formatPairsLeft(n) {
  return Number.isFinite(n) ? String(n) : '∞';
}

function parseArgs(argv) {
  // Днём — раз в 30с (Афиша режет чаще). Ночь режется отдельно (см. isNightMsk).
  const args = { sessions: [], shows: new Map(), interval: 30000, appKey: MXAT_APP_KEY, concurrency: 2, maxTries: 3, contactsFile: 'sniper-contacts.json', excludeMonth: 'сентябр', spectacle: 'Кабала святош' };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i], n = argv[i + 1];
    if (a === '--url') args.url = n, i++;
    else if (a === '--session') args.sessions.push(n), i++;
    else if (a === '--show') {
      const raw = String(n || '');
      const colon = raw.indexOf(':');
      if (colon > 0) args.shows.set(raw.slice(0, colon), raw.slice(colon + 1));
      i++;
    }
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
    else if (a === '--direct') args.direct = true;
  }
  return args;
}

function spectacleFor(sid) {
  return args.shows.get(String(sid)) || args.spectacle;
}

/** Охота за сбросом чужих холдов: 6с, не 2с (ловим 429) и не 30с (не успеваем). */
const HUNT_POLL_MS = 6000;
const FAST_POLL_MS = HUNT_POLL_MS;
const FAST_POLL_FROM_SEC = 11 * 3600 + 58 * 60;
const FAST_POLL_TO_SEC = 13 * 3600 + 30 * 60;
/** Ночь МСК: выкладки нет — не трогаем API. */
const NIGHT_FROM_SEC = 23 * 3600;
const NIGHT_TO_SEC = 9 * 3600;
const NIGHT_SLEEP_MS = 10 * 60 * 1000;
const RATE_LIMIT_BACKOFF_MS = 6_000;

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

/** С 11:58 до 13:30 МСК — опрос охоты (6с), иначе null → дневной interval. */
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

let saveChain = Promise.resolve();
function mutateResults(mutator) {
  saveChain = saveChain.then(() => {
    fs.mkdirSync(path.dirname(RESULTS_FILE), { recursive: true });
    let list = [];
    try { list = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf-8')); } catch {}
    mutator(list);
    const tmp = `${RESULTS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
    fs.renameSync(tmp, RESULTS_FILE);
  });
  return saveChain;
}
function saveResults(record) {
  return mutateResults((list) => { list.push(record); });
}

const keptDespiteRemoteCancel = new Set();
function markHoldCancelled(rec, r) {
  // Чужой статус на Афише не повод снимать нашу бронь или открывать место заново.
  const sid = String(rec.sessionId);
  if (!bookedSeatIdsBySession.has(sid)) bookedSeatIdsBySession.set(sid, new Set());
  for (const id of r.seatIds || []) bookedSeatIdsBySession.get(sid).add(id);
  const key = String(r.orderId || '');
  if (keptDespiteRemoteCancel.has(key)) return;
  keptDespiteRemoteCancel.add(key);
  console.log(`[renew] ${r.orderId}: на Афише отменён/истёк — локально не снимаем и не перебронируем.`);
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
  const touched = new Set();
  for (const rec of list) {
    for (const r of rec.results || []) {
      if (!r.orderId) continue;
      if (r.rebookPending) continue;
      if (r.status === 'success' || r.status === 'cancelled') continue;
      const remainKnown = Number(r.remainingTime);
      const hasQr = /qr\.nspk\.ru/i.test(String(r.paymentUrl || ''));
      if (!hasQr && Number.isFinite(remainKnown) && remainKnown <= 0) continue;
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
      if (isLivePayable(r)) {
        if (st === 'success' || st === 'paid') {
          r.status = 'success';
          touched.add(String(r.orderId));
          console.log(`[renew] ${r.orderId}: оплачен`);
        } else {
          const kept = nspkUrlFromPayment(payment);
          if (kept) r.paymentUrl = kept;
          if (payment?.qrCode) r.qrCode = payment.qrCode;
          if (payment?.remainingTime != null) r.remainingTime = payment.remainingTime;
          touched.add(String(r.orderId));
        }
        await new Promise((res) => setTimeout(res, 100));
        continue;
      }
      if (st === 'success' || st === 'paid') {
        r.status = 'success';
        touched.add(String(r.orderId));
        console.log(`[renew] ${r.orderId}: оплачен`);
        continue;
      }
      if (st === 'cancelled' || st === 'canceled' || st === 'expired') {
        markHoldCancelled(rec, r);
        await new Promise((res) => setTimeout(res, 250));
        continue;
      }
      const got = nspkUrlFromPayment(payment);
      if (got) r.paymentUrl = got;
      if (payment?.qrCode) r.qrCode = payment.qrCode;
      r.status = payment?.status || r.status;
      r.remainingTime = payment?.remainingTime;
      touched.add(String(r.orderId));
      const remain = Number(payment?.remainingTime);
      if (Number.isFinite(remain) && remain > RENEW_WHEN_REMAIN_UNDER_S) {
        await new Promise((res) => setTimeout(res, 100));
        continue;
      }
      // Повторный POST на inProcess не обновляет банковский таймер — только тот же QR.
      if (/qr\.nspk\.ru/i.test(String(r.paymentUrl || ''))) {
        await new Promise((res) => setTimeout(res, 100));
        continue;
      }
      try {
        const p = await renewPayment(r.orderId, appKey);
        const renewed = nspkUrlFromPayment(p);
        if (renewed) r.paymentUrl = renewed;
        if (p?.status) r.status = p.status;
        if (p?.remainingTime != null) r.remainingTime = p.remainingTime;
        if (p?.qrCode) r.qrCode = p.qrCode;
        touched.add(String(r.orderId));
        console.log(`[renew] ${r.orderId}: бронь продлена, окно оплаты ${r.remainingTime}с`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.log(`[renew] ${r.orderId}: продлить не вышло (${msg.slice(0, 80)}), холд не помечаю отменённым`);
      }
      await new Promise((res) => setTimeout(res, 250));
    }
  }
  if (!touched.size) return;
  const patches = new Map();
  for (const rec of list) {
    for (const r of rec.results || []) {
      if (!touched.has(String(r.orderId || ''))) continue;
      patches.set(String(r.orderId), {
        status: r.status,
        paymentUrl: r.paymentUrl,
        remainingTime: r.remainingTime,
        qrCode: r.qrCode,
      });
    }
  }
  await mutateResults((fresh) => {
    for (const rec of fresh) {
      for (const r of rec.results || []) {
        const p = patches.get(String(r.orderId || ''));
        if (!p) continue;
        if (p.status != null) r.status = p.status;
        if (p.paymentUrl) r.paymentUrl = p.paymentUrl;
        if (p.remainingTime != null) r.remainingTime = p.remainingTime;
        if (p.qrCode) r.qrCode = p.qrCode;
      }
    }
  });
}

async function notifyEmail(record, notifyEmail, bcc) {
  const recipients = String(notifyEmail || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
  if (!recipients.length) return { ok: false, reason: 'no_email' };
  // Только qr.nspk.ru. afisha.ru/w/checkout — не оплата, через минуты «время истекло».
  const payable = (record.results || []).filter((r) => /qr\.nspk\.ru/i.test(String(r.paymentUrl || '')));
  if (!payable.length) return { ok: false, reason: 'no_qr_links' };
  const holds = (record.results || []).filter((r) => !/qr\.nspk\.ru/i.test(String(r.paymentUrl || '')));
  const lines = payable.map((r) => `${r.seats} | ${r.totalPrice} ₽ | ${r.name || '—'} (${r.email || '—'})${r.phone ? ' · ' + r.phone : ''}\n  ${r.paymentUrl}`);
  const errLines = (record.errors || []).map((e) => `${e.email || e.name}: ${e.error}`);
  const holdLines = holds.map((r) => `${r.seats} | ${r.name || '—'} | orderId ${r.orderId || '—'} (QR не открылся)`);
  const text = [
    `Сессия: ${record.sessionId}${record.date ? ` · ${formatRuDate(record.date)}` : ''}`,
    `Ссылки на оплату (СБП): ${payable.length}`,
    '',
    ...lines,
    ...(holdLines.length ? ['', 'Холд без QR (не слать клиенту):', ...holdLines.map((l) => '  ' + l)] : []),
    ...(errLines.length ? ['', 'Не удалось:', ...errLines.map((l) => '  ' + l)] : []),
    '',
    'Сгенерировано снипером biletvsem.',
  ].join('\n');
  return sendTransactionalMail({
    to: recipients.join(', '),
    subject: `🔥 ${record.spectacle || 'Снайпер'}: ${payable.length} ссылок на оплату`,
    text,
    bcc,
  });
}

function loadAfishaProxies() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'bolshoi-sniper.json'), 'utf8'));
    return (cfg.afishaProxies || []).filter((p) => typeof p === 'string' && /^socks5:\/\//.test(p) && !/USER:PASS|HOST:PORT/.test(p));
  } catch {
    return [];
  }
}

const args = parseArgs(process.argv);
if (args.resultsFile) RESULTS_FILE = path.resolve(__dirname, args.resultsFile);
const afishaProxies = args.direct ? [] : loadAfishaProxies();
let contacts = loadContacts(args.contactsFile);
if (Array.isArray(args.contactsSlice) && args.contactsSlice.length === 2) {
  const [from, to] = args.contactsSlice;
  contacts = contacts.slice(from, to);
}
console.log(`Контактов: ${contacts.length} (пар к брони: ${formatPairsLeft(pairTarget(args.pairs, contacts.length))})`);
if (!isMailConfigured()) console.warn('⚠️  Почта не настроена (EMAIL_HOST/USER/PASS). Письмо не уйдёт — но ссылки будут в data/sniper-results.json.');
{
  const auth = await checkAfishaAuth(args.appKey);
  console.log(auth.ok
    ? 'Афиша: сессия аккаунта есть, оплата должна открыться'
    : 'Афиша: аккаунта нет — POST /payments отвечает authorizationRequired, QR не будет');
}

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
const defaultPairs = pairTarget(args.pairs, contacts.length);
const sessionTargets = new Map();
const sessionContacts = new Map();
for (const raw of targetSessions) {
  const [id, cnt] = String(raw).split(':');
  if (!id) continue;
  const pairs = pairTarget(cnt, defaultPairs);
  sessionTargets.set(id, pairs);
  // Один и тот же пул на каждую дату: 26.02 и 27.02 бронируются параллельно, не деля покупателей.
  sessionContacts.set(id, contacts);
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
for (const sid of targetSessions) console.log(`  ${sid} → ${formatPairsLeft(sessionTargets.get(sid))} пар (забронировано: ${bookedPairs.get(sid) || 0})`);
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
let lastRenewAt = Date.now() - RENEW_EVERY_MS + 90_000;

function seatKey(sid, ids) {
  return `${sid}:${[...ids].map(String).sort().join(',')}`;
}
function isLivePayable(r) {
  const url = String(r.paymentUrl || '');
  const st = String(r.status || '');
  return /qr\.nspk\.ru/i.test(url) && /inProcess|paid|success/i.test(st);
}
function loadRebookTargets() {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf-8')); } catch { return []; }
  const live = new Set();
  for (const rec of list) {
    const sid = String(rec.sessionId);
    for (const r of rec.results || []) {
      if (!isLivePayable(r)) continue;
      for (const id of r.seatIds || []) live.add(`${sid}:${id}`);
    }
  }
  const byKey = new Map();
  for (const rec of list) {
    const sid = String(rec.sessionId);
    if (!sessionTargets.has(sid)) continue;
    for (const r of rec.results || []) {
      if (!r.rebookPending) continue;
      const ids = (r.seatIds || []).map(String);
      if (ids.length < 2) continue;
      if (ids.some((id) => live.has(`${sid}:${id}`))) continue;
      byKey.set(seatKey(sid, ids), {
        sessionId: sid,
        seatIds: ids,
        contact: { name: r.name || '', email: r.email || '', phone: r.phone || '' },
        seats: r.seats || '',
      });
    }
  }
  return [...byKey.values()];
}
function pairForSeatIds(hall, seatIds) {
  const want = new Set(seatIds.map(String));
  const found = [];
  for (const level of hall?.levels || []) {
    for (const row of level.rows || []) {
      for (const seat of row.seats || []) {
        if (want.has(String(seat.id))) found.push({ level, row, seat });
      }
    }
  }
  if (found.length !== want.size) return { state: 'missing' };
  if (!found.every((f) => f.seat.isAvailable)) return { state: 'held' };
  const level = found[0].level;
  const row = found[0].row;
  if (found.some((f) => f.level.id !== level.id || f.row.number !== row.number)) return { state: 'split' };
  const seats = found.map((f) => {
    const st = level.seatTypes?.find((x) => x.id === f.seat.seatTypeId);
    const price = Number(st?.ticketTypes?.[0]?.price || 0);
    return { id: f.seat.id, number: f.seat.number, price };
  });
  return {
    state: 'free',
    pair: {
      levelId: level.id,
      levelName: level.name,
      row: row.number,
      seats,
      totalPrice: seats.reduce((sum, s) => sum + s.price, 0),
    },
  };
}
async function loadHallSnapshot(sid) {
  try {
    const hall = await getHallJson(sid, args.appKey, afishaCallOpts(pickAfishaProxy(afishaProxies)));
    const available = (hall.levels || []).flatMap((l) => (l.rows || []).flatMap((r) => r.seats || [])).filter((s) => s.isAvailable);
    return {
      hall,
      availableCount: available.length,
      minPrice: hall.session?.minPrice,
      time: hall.session?.time,
      captchaBlocked: false,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { hall: null, availableCount: 0, error: msg, captchaBlocked: isAfishaRateLimitedMessage(msg), time: null };
  }
}
async function mapPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function pump() {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await worker(items[i], i);
    }
  }
  const n = Math.max(1, Math.min(concurrency, items.length || 1));
  await Promise.all(Array.from({ length: items.length ? n : 0 }, pump));
  return results;
}
const rebookTargets = loadRebookTargets();
const lastRebookFail = new Map();
async function tryRebookPending(sid, hall) {
  const ready = [];
  for (const t of rebookTargets) {
    if (t.sessionId !== sid) continue;
    const built = pairForSeatIds(hall, t.seatIds);
    if (built.state === 'free') ready.push({ t, pair: built.pair });
  }
  if (!ready.length) return null;
  const outcomes = await mapPool(ready, Math.min(3, args.concurrency || 3), async ({ t, pair }) => {
    try {
      const r = await bookOneOrder(hall, [pair], sid, args.appKey, t.contact, undefined);
      return { ok: true, t, result: { ...r, name: t.contact.name, email: t.contact.email, phone: t.contact.phone } };
    } catch (e) {
      return { ok: false, t, error: e instanceof Error ? e.message : String(e) };
    }
  });
  const won = outcomes.filter((o) => o.ok);
  let rate = false;
  for (const o of outcomes) {
    if (o.ok) {
      const idx = rebookTargets.indexOf(o.t);
      if (idx >= 0) rebookTargets.splice(idx, 1);
      let seatSet = bookedSeatIdsBySession.get(sid);
      if (!seatSet) { seatSet = new Set(); bookedSeatIdsBySession.set(sid, seatSet); }
      for (const id of o.result.seatIds || o.t.seatIds) seatSet.add(id);
      console.log(`[rebook] ${o.result.seats} | ${o.result.paymentUrl}`);
      continue;
    }
    if (isAfishaRateLimitedMessage(o.error)) rate = true;
    const k = seatKey(sid, o.t.seatIds);
    if (Date.now() - (lastRebookFail.get(k) || 0) > 60_000) {
      lastRebookFail.set(k, Date.now());
      console.log(`[rebook] ${o.t.seats}: ${String(o.error).slice(0, 140)}`);
    }
  }
  if (won.length) {
    bookedPairs.set(sid, (bookedPairs.get(sid) || 0) + won.length);
    const wonKeys = new Set(won.map((o) => seatKey(sid, o.t.seatIds)));
    await mutateResults((list) => {
      for (const rec of list) {
        if (String(rec.sessionId) !== sid) continue;
        for (const r of rec.results || []) {
          if (wonKeys.has(seatKey(sid, r.seatIds || []))) r.rebookPending = false;
        }
      }
      list.push({
        sessionId: sid,
        date: hall.session?.time || null,
        spectacle: spectacleFor(sid),
        bookedAt: new Date().toISOString(),
        rebook: true,
        results: won.map((o) => o.result),
        errors: [],
      });
    });
  }
  return rate ? 'rate' : null;
}

console.log(`Охота: любые соседние пары, сначала ближе к сцене. Опрос ${HUNT_POLL_MS / 1000}с до 13:30 МСК, после 429 пауза ${RATE_LIMIT_BACKOFF_MS / 1000}с. Мобильных прокси: ${afishaProxies.length}. Перебронь мёртвых пар в очереди: ${rebookTargets.length}.`);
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
  const quotaLeft = (id) => {
    const target = sessionTargets.get(id);
    if (!Number.isFinite(target)) return true;
    return target - (bookedPairs.get(id) || 0) > 0;
  };
  const turn = targetSessions.filter((id) => quotaLeft(id));
  let hitRateLimit = false;
  // Последовательно: параллельный залп по всем датам ловит 429.
  const ticks = [];
  for (const sid of turn) {
    const target = sessionTargets.get(sid);
    const a = await loadHallSnapshot(sid);
    const t = new Date().toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow', hour12: false });
    if (a.hall && a.availableCount > 0) {
      const rebookRate = await tryRebookPending(sid, a.hall);
      if (rebookRate === 'rate') {
        ticks.push('rate');
        break;
      }
    }
    const remaining = Number.isFinite(target) ? target - (bookedPairs.get(sid) || 0) : Infinity;
    if (remaining <= 0) continue;
    if (a.availableCount > 0) {
      if (Date.now() - (lastHuntLog.get(sid) || 0) > 60_000) {
        lastHuntLog.set(sid, Date.now());
        console.log(`[${t}] 🔥 ${sid}: доступно ${a.availableCount} мест (${a.minPrice}₽). Бронирую ещё ${formatPairsLeft(remaining)} пар(ы)...`);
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
      const burst = Math.min(remaining, sessionContactsList.length);
      const { results, errors } = await bookSeatsViaApi({
        sessionId: sid,
        appKey: args.appKey,
        pairCount: burst,
        contacts: sessionContactsList,
        concurrency: args.concurrency,
        maxTries: args.maxTries,
        preference: null,
        preferOnly: false,
        skipSeatIds: seatSet,
        proxies: afishaProxies,
      });
      if (results.length || errors.length) {
        bookedPairs.set(sid, (bookedPairs.get(sid) || 0) + results.length);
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
        const record = { sessionId: sid, date: a.time, label: formatRuDate(a.time), spectacle: spectacleFor(sid), bookedAt: new Date().toISOString(), results, errors };
        await saveResults(record);
        console.log(`\n✅ ${sid}: +${results.length} заказов (всего ${bookedPairs.get(sid)}/${formatPairsLeft(target)} пар), ошибок ${errors.length}.`);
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
        console.log(`[${t}] ${sid}: доступно ${a.availableCount} мест, соседних пар нет — жду сброс холдов (осталось ${formatPairsLeft(remaining)} пар).`);
        lastNoPairAt.set(sid, Date.now());
      }
    } else if (a.captchaBlocked) {
      if (!afishaProxies.length) hitRateLimit = true;
      if (Date.now() - (lastCaptchaAlert.get(sid) || 0) > 180000) {
        lastCaptchaAlert.set(sid, Date.now());
        console.log(`[${t}] 🔴 ${sid}: КАПЧА/429 (${a.error}) | осталось ${formatPairsLeft(remaining)} пар`);
        void notifyOps({
          subject: `${spectacleFor(sid)}: 429 / капча на сессии ${sid}`,
          text: [
            `Снайпер «${spectacleFor(sid)}» поймал лимит Афиши (429/капча).`,
            `Сессия: ${sid}`,
            `Время МСК: ${t}`,
            `Ошибка: ${a.error || '—'}`,
            `Осталось пар к брони: ${formatPairsLeft(remaining)}`,
            'Письмо: vladislav.leonenko@bk.ru (+ ops).',
          ].join('\n'),
          dedupeKey: `kabala-429:${sid}`,
          ttlMs: 30 * 60_000,
        }).catch(() => {});
      }
      if (!afishaProxies.length) {
        ticks.push('rate');
        break;
      }
    } else if (Date.now() - (lastClosedLog.get(sid) || 0) > 60_000) {
      lastClosedLog.set(sid, Date.now());
      console.log(`[${t}] ${sid}: закрыто (${a.availableCount} мест)${a.error ? ' — ' + a.error : ''} | осталось ${formatPairsLeft(remaining)} пар`);
    }
    ticks.push('ok');
    if (turn.length > 1) await new Promise((r) => setTimeout(r, 400));
  }
  if (ticks.includes('rate')) hitRateLimit = true;
  if (hitRateLimit) {
    rateLimitUntil = Date.now() + RATE_LIMIT_BACKOFF_MS;
    await new Promise((r) => setTimeout(r, RATE_LIMIT_BACKOFF_MS));
    continue;
  }
  // До 13:30 МСК — 6с. Во время охоты renew не трогаем: жрёт 429 на мёртвых заказах.
  const fastWait = fastPollWait(args.pollPhase === 1 ? 1 : 0);
  if (fastWait == null && Date.now() - lastRenewAt > RENEW_EVERY_MS) {
    lastRenewAt = Date.now();
    await renewReservations(args.appKey);
  }
  const waitMs = fastWait == null ? Math.max(args.interval, 30_000) : HUNT_POLL_MS;
  await new Promise((r) => setTimeout(r, waitMs));
}
