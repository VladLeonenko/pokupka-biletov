import { findBestSeatPairs, findBestSeatsByPreference, formatSeatPair } from '../utils/findBestSeatsInHall.js';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Бронирование мест через API Афиши напрямую (без браузера).
 * Реверс-инжиниринг из JS-бандлов виджета (index.fc2860ad.js):
 *   POST /carts                       → корзина (холд мест)
 *   POST /carts/{id}/ticket           → добавление мест
 *   POST /orders                      → создание заказа
 *   PATCH /orders/{id}/contacts       → контакты (name/email/phone)
 *   POST /payments/{id}               → создание платежа → payUrl (ссылка на оплату)
 */

const BASE = 'https://mapi.afisha.ru/api/v21';
// Widget-key МХТ им. Чехова (из URL iframe виджета afisha.ru/w/session/…/{key}/…).
export const MXAT_APP_KEY = 'a4b793a1-fe7b-4dfd-9dff-67fd74107277';
const CITY_ID = '2563';

/**
 * Куки-банка: капча Афиши работает так — при 429 (TooManyRequests) надо
 * вызвать GET /captcha (получить картинку+токен), решить и POST /captcha.
 * Верификация ставит куку, которую затем надо слать со всеми запросами.
 */
const cookieJar = new Map(); // name -> value
const AUTH_COOKIE_FILE = path.join(__dirname, '..', 'data', 'afisha-mht-cookies.json');

function loadAuthCookies(jar = cookieJar) {
  try {
    const raw = JSON.parse(fs.readFileSync(AUTH_COOKIE_FILE, 'utf8'));
    const list = Array.isArray(raw) ? raw : (raw.cookies || []);
    for (const c of list) {
      if (c?.name && c.value != null && c.value !== '') jar.set(String(c.name), String(c.value));
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.cookies == null) {
      for (const [k, v] of Object.entries(raw)) {
        if (k === 'updatedAt' || v == null || typeof v === 'object') continue;
        jar.set(k, String(v));
      }
    }
  } catch { /* файла нет — гостевая сессия, как раньше */ }
}

loadAuthCookies();

function storeSetCookies(headers, jar = cookieJar) {
  let setCookies = [];
  try { setCookies = headers.getSetCookie ? headers.getSetCookie() : []; } catch { setCookies = []; }
  for (const sc of setCookies) {
    const first = String(sc).split(';')[0];
    const eq = first.indexOf('=');
    if (eq < 0) continue;
    jar.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
  }
}

function cookieHeader(jar = cookieJar) {
  const parts = [...jar].map(([k, v]) => `${k}=${v}`);
  return parts.length ? parts.join('; ') : '';
}

/** Низкоуровневый запрос (без ретраев капчи). Возвращает { status, ok, json, text }. */
async function rawRequest(method, path, body, appKey, opts = {}) {
  const jar = opts.jar || cookieJar;
  // Виджет на mxat.ru → mapi.afisha.ru. Referer/Origin как с сайта МХТ, не afisha.ru.
  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15',
    'X-Application-Key': appKey,
    'X-City-Id': CITY_ID,
    'Origin': 'https://mxat.ru',
    'Referer': 'https://mxat.ru/',
  };
  const ck = cookieHeader(jar);
  if (ck) headers['Cookie'] = ck;

  const init = {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  };
  let res;
  if (opts.proxy) {
    const { fetch: undiciFetch, ProxyAgent } = await import('undici');
    res = await undiciFetch(BASE + path, { ...init, dispatcher: new ProxyAgent(opts.proxy) });
  } else {
    res = await fetch(BASE + path, init);
  }
  storeSetCookies(res.headers, jar);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* не JSON */ }
  return { status: res.status, ok: res.ok, json, text };
}

const CAPTCHA_DIR = path.join(__dirname, '..', 'data', 'captcha');

/** Директория капчи (создаёт при необходимости). */
function captchaDir() {
  fs.mkdirSync(CAPTCHA_DIR, { recursive: true });
  return CAPTCHA_DIR;
}

/** Превращает image-поле капчи в строку, пригодную для <img src>. */
function toImageSrc(image) {
  const raw = String(image || '');
  if (raw.startsWith('data:') || /^https?:\/\//i.test(raw)) return raw;
  if (raw.includes('<svg')) return 'data:image/svg+xml;base64,' + Buffer.from(raw).toString('base64');
  return raw;
}

/** Сохраняет капчу для ручного решения (её увидит админка). */
function saveManualCaptchaState(token, image) {
  const dir = captchaDir();
  const state = { token, imageSrc: toImageSrc(image), createdAt: new Date().toISOString() };
  fs.writeFileSync(path.join(dir, 'current.json'), JSON.stringify(state, null, 2));
  void import('./sniperOpsNotify.js').then((m) => m.notifyOps({
    subject: 'Капча: снайпер ждёт ввод',
    text: 'Открой админку → Снайпер мест и введи символы с картинки. Бот повторит бронь после ответа.',
    dedupeKey: `captcha-img:${token}`,
    ttlMs: 30 * 60_000,
  })).catch(() => {});
  return state;
}

/** Ждёт ручной ответ из data/captcha/answer.json (пишет админка). */
async function waitForManualAnswer(token, timeoutMs = 8000) {
  const answerFile = path.join(CAPTCHA_DIR, 'answer.json');
  console.log(`[captcha] Жду ручное решение (до ${Math.round(timeoutMs / 1000)}с). Введите ответ в админке «Снайпер мест».`);
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if (fs.existsSync(answerFile)) {
        const a = JSON.parse(fs.readFileSync(answerFile, 'utf8'));
        if (a && a.token === token && a.answer) {
          fs.unlinkSync(answerFile); // одноразовый ответ
          return String(a.answer).trim();
        }
      }
    } catch { /* повторяем */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

/** Одна попытка решения картинки через RuCaptcha (ImageToText). Возвращает текст или null. */
async function rucaptchaSolveOnce(key, imageBuf) {
  const form = new URLSearchParams({
    key,
    method: 'base64',
    body: imageBuf.toString('base64'),
    json: '1',
  });
  const inRes = await fetch('https://rucaptcha.com/in.php', { method: 'POST', body: form });
  const inText = await inRes.text();
  let id = null;
  try { id = JSON.parse(inText)?.request; } catch {}
  if (!id && inText.startsWith('OK|')) id = inText.slice(3);
  if (!id) { console.log(`[captcha] RuCaptcha in.php: ${inText.slice(0, 80)}`); return null; }

  for (let i = 0; i < 15; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const resText = await (await fetch(`https://rucaptcha.com/res.php?key=${encodeURIComponent(key)}&action=get&id=${encodeURIComponent(id)}&json=1`)).text();
    // JSON (json=1): {"status":1,"request":"ответ"} или {"status":0,"request":"CAPCHA_NOT_READY"}
    if (resText.trim().startsWith('{')) {
      try {
        const j = JSON.parse(resText);
        if (j && j.status === 1 && j.request) return String(j.request).trim();
        if (String(j?.request || '').includes('CAPCHA_NOT_READY')) continue;
        console.log(`[captcha] RuCaptcha res.php: ${resText.slice(0, 80)}`);
        return null;
      } catch { /* fall through к текстовому формату */ }
    }
    // текстовый формат: OK|ответ / CAPCHA_NOT_READY / ERROR_*
    if (resText.startsWith('OK|')) return resText.slice(3).trim();
    if (!resText.includes('CAPCHA_NOT_READY')) {
      console.log(`[captcha] RuCaptcha res.php: ${resText.slice(0, 80)}`);
      return null;
    }
  }
  console.log('[captcha] RuCaptcha не успел ответить');
  return null;
}

/** Авто-решение растровой капчи через RuCaptcha (одна попытка). */
async function solveViaRucaptcha(imageBuf) {
  const key = String(process.env.RUCAPTCHA_API_KEY || '').trim();
  if (!key) return null;
  try {
    const answer = await rucaptchaSolveOnce(key, imageBuf);
    if (answer) console.log(`[captcha] RuCaptcha решил: «${answer}»`);
    return answer;
  } catch (e) {
    console.log('[captcha] RuCaptcha ошибка:', e instanceof Error ? e.message : e);
    return null;
  }
}

/** Решает картинку капчи. Авто (SVG/RuCaptcha) или сохраняет для ручного решения. */
async function solveCaptchaImage(image, token) {
  const dir = captchaDir();
  let svgText = null;
  let rasterBuf = null;
  let ext = 'svg';

  const raw = String(image || '');
  if (raw.startsWith('data:')) {
    const m = raw.match(/^data:([^;,]+)(;base64)?,(.*)$/s);
    if (m) {
      const mime = m[1];
      const payload = m[3];
      if (mime.includes('svg')) {
        svgText = m[2] ? Buffer.from(payload, 'base64').toString('utf8') : decodeURIComponent(payload);
      } else {
        rasterBuf = m[2] ? Buffer.from(payload, 'base64') : Buffer.from(payload);
        ext = mime.includes('png') ? 'png' : mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : 'bin';
      }
    }
  } else if (/^\s*<svg/i.test(raw) || raw.includes('<svg')) {
    svgText = raw;
  } else if (/^https?:\/\//i.test(raw)) {
    const r = await fetch(raw);
    const arr = await r.arrayBuffer();
    rasterBuf = Buffer.from(arr);
    ext = 'png';
  } else if (raw.length > 80 && /^[A-Za-z0-9+/=\s]+$/.test(raw.slice(0, 64))) {
    // Afisha отдаёт PNG как голый base64, без data: префикса.
    rasterBuf = Buffer.from(raw.replace(/\s/g, ''), 'base64');
    ext = 'png';
  }

  // SVG → пробуем вытащить текст из <text> (авто).
  if (svgText) {
    const texts = [...svgText.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').trim()).filter(Boolean);
    if (texts.length) {
      const answer = texts.join('');
      fs.writeFileSync(path.join(dir, `captcha-${token}.svg`), svgText);
      console.log(`[captcha] SVG-капча решена автоматически: «${answer}»`);
      return answer;
    }
  }

  // Авто не получилось → пробуем RuCaptcha (растр) или сохраняем для ручного решения.
  if (rasterBuf) {
    fs.writeFileSync(path.join(dir, `captcha-${token}.${ext}`), rasterBuf);
    let auto = await solveViaRucaptcha(rasterBuf);
    if (!auto) {
      console.log('[captcha] RuCaptcha без ответа — повтор');
      auto = await solveViaRucaptcha(rasterBuf);
    }
    if (auto) return auto;
  } else if (svgText) {
    fs.writeFileSync(path.join(dir, `captcha-${token}.svg`), svgText);
  }
  saveManualCaptchaState(token, raw);
  return null;
}

/** Кулдаун капчи отдельно на каждый прокси. Один сгоревший выход не замораживает остальные. */
const captchaCooldownUntil = new Map();
const CAPTCHA_FAIL_COOLDOWN_MS = 90_000;
/** Один solve на выход. Два зала на 429 не должны параллельно GET /captcha: второй токен сжигает первый. */
const captchaInflight = new Map();

function shareCookieJar(from, to) {
  if (!from || !to || from === to) return;
  for (const [k, v] of from) to.set(k, v);
}

function captchaKey(opts) {
  return opts?.proxy || 'direct';
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function isAfishaRateLimitedMessage(msg) {
  return /429|TooManyRequests|лимит|капч|captcha|недоступн/i.test(String(msg || ''));
}

/** Флоу капчи: GET /captcha → решить (авто/вручную) → POST /captcha. */
async function solveCaptchaFlowOnce(appKey, opts) {
  const key = captchaKey(opts);
  const now = Date.now();
  const until = captchaCooldownUntil.get(key) || 0;
  if (now < until) {
    const left = Math.ceil((until - now) / 1000);
    console.log(`[captcha] кулдаун ещё ${left}с — пропускаю GET /captcha`);
    return false;
  }
  const get = await rawRequest('GET', '/captcha', undefined, appKey, opts);
  if (!get.ok || !get.json?.token) {
    const desc = get.json?.error?.description || String(get.status);
    console.log(`[captcha] GET /captcha не дал токен: ${desc}`);
    if (isAfishaRateLimitedMessage(desc) || /недоступн|не удалось получить/i.test(desc)) {
      captchaCooldownUntil.set(key, Date.now() + CAPTCHA_FAIL_COOLDOWN_MS);
      console.log(`[captcha] пауза ${CAPTCHA_FAIL_COOLDOWN_MS / 1000}с перед следующей попыткой`);
    }
    return false;
  }
  const { image, token } = get.json;
  let answer = await solveCaptchaImage(image, token);
  if (!answer) {
    answer = await waitForManualAnswer(token);
  }
  if (!answer) {
    console.log('[captcha] Ручное решение не получено — пропускаю.');
    return false;
  }
  const post = await rawRequest('POST', '/captcha', { token, captchaResult: answer }, appKey, opts);
  if (!post.ok) {
    console.log(`[captcha] POST /captcha не прошёл: ${post.json?.error?.description || post.status}`);
    captchaCooldownUntil.set(key, Date.now() + CAPTCHA_FAIL_COOLDOWN_MS);
    return false;
  }
  captchaCooldownUntil.delete(key);
  if (!opts?.proxy && opts?.jar && opts.jar !== cookieJar) {
    for (const [k, v] of opts.jar) cookieJar.set(k, v);
  }
  console.log('[captcha] Капча верифицирована, кука установлена.');
  return true;
}

/** Два зала на одном выходе ждут один solve и оба ретраят hall с его кукой. */
async function solveCaptchaFlow(appKey, opts) {
  const key = captchaKey(opts);
  const existing = captchaInflight.get(key);
  if (existing) {
    console.log('[captcha] уже решается на этом выходе — жду общий результат');
    const ok = await existing.promise;
    if (ok) shareCookieJar(existing.jar, opts?.jar);
    return ok;
  }
  const entry = { jar: opts?.jar || cookieJar, promise: null };
  entry.promise = solveCaptchaFlowOnce(appKey, opts);
  captchaInflight.set(key, entry);
  try {
    return await entry.promise;
  } finally {
    if (captchaInflight.get(key) === entry) captchaInflight.delete(key);
  }
}

export async function api(method, path, body, appKey, opts) {
  let res = await rawRequest(method, path, body, appKey, opts);
  let captchaTries = 0;
  while (res.status === 429 && captchaTries < 2 && !opts?.skipCaptcha) {
    captchaTries++;
    console.warn(`[captcha] 429 на ${path} — решаю капчу (попытка ${captchaTries})...`);
    const solved = await solveCaptchaFlow(appKey, opts);
    if (!solved) {
      // Не спамим hall/captcha: даём IP остыть.
      await sleep(Math.min(30_000, 5_000 * captchaTries));
      break;
    }
    res = await rawRequest(method, path, body, appKey, opts);
  }
  if (!res.ok) {
    const desc = res.json?.error?.description || `HTTP ${res.status}`;
    const code = res.json?.error?.codeDescription;
    const msg = code && !String(desc).includes(code) ? `${desc} [${code}]` : desc;
    throw new Error(`${path}: ${msg}`);
  }
  return res.json;
}

/** Схема зала (та же, что отдаёт виджет). */
let afishaProxyCursor = 0;

/** Следующий мобильный прокси. Пустой список — прямой выход с машины. */
export function pickAfishaProxy(list) {
  if (!Array.isArray(list) || !list.length) return undefined;
  const proxy = list[afishaProxyCursor % list.length];
  afishaProxyCursor += 1;
  return proxy;
}

/** Своя кука на запрос. На прокси не тащим куку датацентра — она к этому IP не относится. */
export function afishaCallOpts(proxy) {
  if (!proxy) return { jar: new Map(cookieJar) };
  return { jar: new Map(), proxy };
}

/** Есть ли живая сессия Афиши. Пустой /auth/check = гость, оплата сейчас отвечает authorizationRequired. */
export async function checkAfishaAuth(appKey = MXAT_APP_KEY) {
  try {
    const json = await api('POST', '/auth/check', {}, appKey);
    const account = json?.account || json?.user || null;
    return { ok: Boolean(account), account: Boolean(account) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function getHallJson(sessionId, appKey = MXAT_APP_KEY, opts) {
  return api('GET', `/hall/${sessionId}?withSubstrate=true`, undefined, appKey, opts);
}

/** Payload билета для POST /carts/{id}/ticket (повторяет normalizeTicket из виджета). */
export function buildTicket(level, row, seat) {
  const st = level.seatTypes?.find((x) => x.id === seat.seatTypeId);
  if (!st || !st.ticketTypes?.length) throw new Error(`нет seatTypes для ${seat.seatTypeId}`);
  const tt = st.ticketTypes[0];
  return {
    levelId: level.id,
    levelName: level.name,
    seatId: seat.id,
    row: row.number,
    seat: seat.number,
    seatTypeId: seat.seatTypeId,
    seatTypeName: st.name,
    ticketTypeId: tt.id,
    ticketTypeTicketPrice: tt.price,
    ticketTypeFee: tt.fee,
    ticketTypeTitle: tt.title,
    ticketTypes: st.ticketTypes.map((o) => ({
      id: o.id,
      title: o.title,
      description: o.description,
      shortDescription: o.shortDescription,
      benefitShortDescription: o.benefitShortDescription ?? o.benefitDescription,
      price: o.price,
      ticketKind: o.ticketKind,
      fee: o.fee,
    })),
  };
}

/**
 * Резолвер: открывает страницу события (mxat.ru/…) в headless-браузере
 * и вытаскивает sessionId всех сессий + widget-key (appKey).
 */
export async function resolveEventSessions(url, appKey = MXAT_APP_KEY) {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'ru-RU' });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(4000);

    const sessions = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll('[onclick*="appendWidget"]').forEach((el) => {
        const m = (el.getAttribute('onclick') || '').match(/sessionId:\s*(\d+)/);
        if (!m) return;
        let node = el;
        let date = '';
        for (let i = 0; i < 6 && node; i++) {
          node = node.parentElement;
          if (!node) break;
          const t = (node.innerText || '').trim().replace(/\s+/g, ' ');
          if (t && t.length < 120 && /\d{1,2}\s+[А-ЯЁA-Z]+/i.test(t)) { date = t.slice(0, 60); break; }
        }
        const status = (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        out.push({ sessionId: m[1], date, status });
      });
      return out;
    });

    return { sessions, appKey };
  } finally {
    await browser.close();
  }
}

/** Проверка доступности сессии (для мониторинга старта продаж). */
export async function getSessionAvailability(sessionId, appKey = MXAT_APP_KEY, opts) {
  try {
    const hall = await getHallJson(sessionId, appKey, opts);
    const available = hall.levels.flatMap((l) => l.rows.flatMap((r) => r.seats)).filter((s) => s.isAvailable);
    return {
      sessionId,
      hasAvailablePlaces: !!hall.session?.hasAvailablePlaces,
      availableCount: available.length,
      minPrice: hall.session?.minPrice,
      time: hall.session?.time,
    };
  } catch (e) {
    // «нет доступных мест» / «не в продаже» → продажи ещё не открыты.
    // 429/captcha/лимит — это НЕ «закрыто», а антибот-блок: отдельно помечаем.
    const msg = e instanceof Error ? e.message : String(e);
    const captchaBlocked = isAfishaRateLimitedMessage(msg);
    return { sessionId, hasAvailablePlaces: false, availableCount: 0, error: msg, captchaBlocked, time: null };
  }
}

/** Отменяет заказ (освобождает забронированные места). */
export async function cancelOrder(orderId, appKey = MXAT_APP_KEY) {
  return api('DELETE', `/orders/${orderId}`, undefined, appKey);
}

/** Повторно создаёт платёж по заказу — обновляет окно оплаты (продлевает бронь). */
export async function renewPayment(orderId, appKey = MXAT_APP_KEY) {
  return api('POST', `/payments/${orderId}`, {}, appKey);
}

/** Текущий платёж заказа. 200 + status=cancelled значит холд уже мёртв. */
export async function getPayment(orderId, appKey = MXAT_APP_KEY) {
  return api('GET', `/payments/${orderId}`, undefined, appKey);
}

/** qr.nspk.ru из payUrl или из barcode-ссылки, если Афиша отдала QR не в payUrl. */
export function nspkUrlFromPayment(payment) {
  const pay = String(payment?.payUrl || '');
  if (/qr\.nspk\.ru/i.test(pay)) return pay;
  let qr = String(payment?.qrCode || '');
  try { qr = decodeURIComponent(qr); } catch { /* как есть */ }
  const m = qr.match(/https?:\/\/qr\.nspk\.ru\/[A-Za-z0-9]+/i);
  return m ? m[0] : null;
}

const PAYMENT_RETRY_PAUSE_MS = 3000;

/** Заказ по умолчанию на Card. Пустой POST /payments тогда отвечает «измените способ оплаты» и не отдаёт qr.nspk.ru. */
async function selectSbpPayment(orderId, appKey, opts) {
  await api('PATCH', `/orders/${orderId}/paymenttypes`, { paymentType: 'QrPay' }, appKey, opts);
}

async function withPaymentRetries(orderId, label, run) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(PAYMENT_RETRY_PAUSE_MS);
    try {
      return { value: await run(), error: null };
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
      if (!isAfishaRateLimitedMessage(lastErr) || attempt === 2) break;
      console.log(`[hold] ${orderId}: лимит на ${label}, пауза 3с (${attempt + 1}/2)`);
    }
  }
  return { value: null, error: lastErr };
}

/**
 * Сначала QrPay (СБП), потом POST /payments.
 * На 429 — ещё две попытки с паузой, без капчи, затем GET.
 * Холд не снимаем: orderId остаётся, даже если QR так и не пришёл.
 */
async function createPaymentWithRetry(orderId, appKey, opts) {
  const payOpts = { ...opts, skipCaptcha: true };
  const payPath = `/payments/${orderId}`;
  const selected = await withPaymentRetries(orderId, 'выбор СБП', () => selectSbpPayment(orderId, appKey, payOpts));
  const created = await withPaymentRetries(orderId, 'оплату', () => api('POST', payPath, {
    widgetCloseUrl: 'https://mxat.ru/',
  }, appKey, payOpts));
  let payment = created.value;
  let lastErr = created.error || selected.error;
  if (!nspkUrlFromPayment(payment)) {
    try {
      const got = await api('GET', payPath, undefined, appKey, payOpts);
      if (got) payment = got;
    } catch { /* холд уже есть */ }
  }
  if (nspkUrlFromPayment(payment)) lastErr = null;
  return { payment, error: lastErr };
}

/**
 * Бронирует одну группу пар мест (один заказ) и возвращает ссылку на оплату.
 */
export async function bookOneOrder(hall, pairs, sessionId, appKey, contacts, proxy) {
  const seats = [];
  for (const pair of pairs) {
    const level = hall.levels.find((l) => l.id === pair.levelId);
    const row = level.rows.find((r) => r.number === pair.row);
    for (const s of pair.seats) {
      seats.push({ level, row, seat: row.seats.find((x) => x.id === s.id) });
    }
  }
  // Своя кука на заказ. Общая банка при параллельных POST /carts склеивает корзины.
  const opts = afishaCallOpts(proxy);
  const cart = await api('POST', '/carts', { sessionId: Number(sessionId) }, appKey, opts);
  const tickets = seats.map(({ level, row, seat }) => buildTicket(level, row, seat));
  await api('POST', `/carts/${cart.id}/ticket`, tickets, appKey, opts);
  const order = await api('POST', '/orders', { cartId: cart.id }, appKey, opts);
  const orderId = order?.order?.id || order?.id;
  if (!orderId) throw new Error('/orders: заказ без id');
  let paymentError = null;
  try {
    if (contacts) {
      await api('PATCH', `/orders/${orderId}/contacts`, {
        name: contacts.name || '',
        email: contacts.email || '',
        phone: contacts.phone || '',
      }, appKey, opts);
    }
  } catch (e) {
    paymentError = e instanceof Error ? e.message : String(e);
  }
  const created = await createPaymentWithRetry(orderId, appKey, opts);
  const payment = created.payment;
  if (created.error) paymentError = created.error;
  const paymentUrl = nspkUrlFromPayment(payment);
  if (!paymentUrl) {
    console.log(`[hold] ${orderId}: оплата не открылась (${String(paymentError || 'нет qr.nspk.ru').slice(0, 300)}), корзину не бросаю`);
  }

  return {
    orderId,
    seats: pairs.map(formatSeatPair).join(' | '),
    totalPrice: pairs.reduce((sum, p) => sum + p.totalPrice, 0),
    paymentUrl,
    status: paymentUrl ? (payment?.status || 'inProcess') : 'hold',
    remainingTime: payment?.remainingTime,
    qrCode: payment?.qrCode,
    paymentError: paymentUrl ? null : paymentError,
    seatIds: pairs.flatMap((p) => p.seats.map((s) => s.id)),
  };
}

async function mapConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function pump() {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, pump));
  return results;
}

/**
 * Бронирует пары соседних мест (2 места) для списка покупателей с авто-повтором.
 * Каждый покупатель получает одну пару. При «место занято» (гонка) покупатель
 * повторяется со следующим лучшим местом (до maxTries раз). Отслеживает уже
 * забронированные места, чтобы не повторить их.
 *
 * @param {{ sessionId, appKey?, pairCount?, contacts, concurrency?, maxTries?, preference?, preferOnly?, skipSeatIds? }} opts
 * @returns {Promise<{ results: Array, errors: Array }>}
 */
export async function bookSeatsViaApi({ sessionId, appKey = MXAT_APP_KEY, pairCount, contacts = [], concurrency = 5, maxTries = 3, preference = null, preferOnly = false, skipSeatIds = null, proxies = null }) {
  if (!contacts.length) throw new Error('нужен хотя бы один контакт {name, email}');
  const count = pairCount ?? contacts.length;
  const rankPairs = (hall, opts) => {
    if (!preference) return findBestSeatPairs(hall, opts);
    const preferred = findBestSeatsByPreference(hall, preference, { ...opts, strict: preferOnly });
    if (preferred.length || preferOnly) return preferred;
    return findBestSeatPairs(hall, opts);
  };

  const results = [];
  const errors = [];
  const bookedSeatIds = skipSeatIds instanceof Set ? skipSeatIds : new Set(skipSeatIds || []);
  const queue = Array.from({ length: count }, (_, i) => ({ contact: contacts[i % contacts.length], tries: 0 }));

  while (queue.length > 0) {
    const hall = await getHallJson(sessionId, appKey, afishaCallOpts(pickAfishaProxy(proxies))).catch(() => null);
    if (!hall) { await sleep(800); continue; }

    const pairs = rankPairs(hall, { count: 2, limit: 200 })
      .filter((p) => !p.seats.some((s) => bookedSeatIds.has(s.id)));
    if (!pairs.length) break; // свободных пар больше нет

    const batch = queue.slice(0, concurrency);
    const outcomes = await mapConcurrency(batch, concurrency, async ({ contact }, i) => {
      const pair = pairs[i];
      if (!pair) return { ok: false, contact, error: 'no_pair' };
      try {
        const r = await bookOneOrder(hall, [pair], sessionId, appKey, contact, pickAfishaProxy(proxies));
        return { ok: true, contact, pair, result: r };
      } catch (e) {
        return { ok: false, contact, error: e instanceof Error ? e.message : String(e) };
      }
    });

    const retry = [];
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      if (i >= batch.length) { retry.push(item); continue; }
      const o = outcomes[i];
      if (o.ok) {
        results.push({ ...o.result, name: o.contact.name, email: o.contact.email, phone: o.contact.phone });
        o.pair.seats.forEach((s) => bookedSeatIds.add(s.id));
      } else {
        const soft = /429|капч|captcha|timeout|ECONN|ETIMEDOUT|fetch failed|HTTP 5|no_pair/i.test(String(o.error));
        if (soft) item.soft = (item.soft || 0) + 1;
        else item.tries += 1;
        const giveUp = soft ? item.soft >= 8 : item.tries >= maxTries;
        if (giveUp) errors.push({ name: o.contact.name, email: o.contact.email, error: o.error });
        else retry.push(item);
      }
    }
    queue.splice(0, queue.length, ...retry);
    if (batch.length && outcomes.every((o) => !o.ok)) await sleep(1200);
  }

  return { results, errors };
}
