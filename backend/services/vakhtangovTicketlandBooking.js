/**
 * Вахтангов / Ticketland — бронь партера парами через Playwright.
 *
 * Флоу:
 *  1) open performance (?lite-layout&iframe-hash) — ServicePipe проходит в Chromium
 *  2) GET /api/show/performance + /api/v2/hallview/map/{id}
 *  3) filter section=Партер, adjacent pair
 *  4) POST /hallPlace/select/ (cypher=abcde+base64) ×N
 *  5) API: paymentMethodChange(SBP) → /api/order/create/ → /api/payment/instructions/{orderId}/
 *     (UI-кнопка на VPS часто стопорится VPN-check Ticketland — поэтому только API)
 */

/** Реальная ссылка на оплату (не shopcart: там substring "pay" ложно матчится). */
export function isRealPaymentUrl(u) {
  if (!u || typeof u !== 'string' || !/^https?:\/\//i.test(u)) return false;
  const s = u.trim();
  if (/ticketland\.ru\/shopcart/i.test(s)) return false;
  if (/qr\.nspk\.ru/i.test(s)) return true;
  if (/sbp\.|nspk\.ru|yookassa|yoomoney|pay\.|cloudpayments|tinkoff|sberbank|alfabank|unitpay|robokassa|securepay/i.test(s)) {
    return true;
  }
  if (/ticketland\.ru\/shopcart\/pay\//i.test(s)) return true;
  if (/ticketland\.ru\/.*\/(pay|payment)\b/i.test(s) && !/shopcart\/?$/i.test(s)) return true;
  return false;
}

function digPaymentUrl(node, depth = 0) {
  if (!node || depth > 8) return null;
  if (typeof node === 'string') return isRealPaymentUrl(node) ? node : null;
  if (Array.isArray(node)) {
    for (const x of node) {
      const f = digPaymentUrl(x, depth + 1);
      if (f) return f;
    }
    return null;
  }
  if (typeof node === 'object') {
    for (const k of ['paymentUrl', 'redirectUrl', 'url', 'payUrl', 'qrUrl', 'link']) {
      if (typeof node[k] === 'string' && isRealPaymentUrl(node[k])) return node[k];
    }
    for (const v of Object.values(node)) {
      const f = digPaymentUrl(v, depth + 1);
      if (f) return f;
    }
  }
  return null;
}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CONTACTS = path.join(__dirname, '..', 'sniper-contacts.json');
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

function encodeCypher(obj) {
  return 'abcde' + Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
}

function loadContacts(filePath = process.env.VAKHTANGOV_CONTACTS_FILE || DEFAULT_CONTACTS) {
  const list = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return (Array.isArray(list) ? list : [])
    .map((c) => ({
      name: String(c.name || '').trim(),
      email: String(c.email || '').trim(),
      phone: String(c.phone || '').replace(/\D/g, ''),
    }))
    .filter((c) => c.name && c.email && c.phone);
}

function splitName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return { last: parts[0], first: parts.slice(1).join(' ') };
  return { last: parts[0] || 'Иванов', first: parts[1] || 'Иван' };
}

function seatKey(p) {
  return `${p.row}-${p.place}`;
}

function parseNumList(raw) {
  if (raw == null || raw === '') return null;
  const nums = String(raw).split(/[,;|\s]+/).map(Number).filter((n) => Number.isFinite(n));
  return nums.length ? new Set(nums) : null;
}

/**
 * Окно мест. Февраль: ряды 1–6, места 4–20.
 * Проход между 12 и 13: пары от прохода наружу, 12–13 через проход не пара.
 * rowParity odd|even делит ряды между двумя ботами.
 */
export function seatWindow(opts = {}) {
  const rawRows = opts.rows === '*' ? '*' : (opts.rows ?? process.env.VAKHTANGOV_ROWS ?? '1,2,3,4,5,6');
  const rows = rawRows === '*' ? null : (rawRows instanceof Set ? rawRows : parseNumList(rawRows));
  const placeMin = Number(opts.placeMin ?? process.env.VAKHTANGOV_PLACE_MIN ?? 4);
  const placeMax = Number(opts.placeMax ?? process.env.VAKHTANGOV_PLACE_MAX ?? 20);
  const min = Number.isFinite(placeMin) ? placeMin : 4;
  const max = Number.isFinite(placeMax) ? placeMax : 20;
  const aisleAfter = Number(opts.aisleAfter ?? process.env.VAKHTANGOV_AISLE_AFTER ?? 12);
  const parity = String(opts.rowParity ?? process.env.VAKHTANGOV_ROW_PARITY ?? '').trim().toLowerCase();
  return {
    rows,
    placeMin: min,
    placeMax: max,
    aisleAfter: Number.isFinite(aisleAfter) && aisleAfter > 0 ? aisleAfter : 0,
    parity: parity === 'odd' || parity === 'even' ? parity : '',
  };
}

function inSeatWindow(p, win) {
  const row = Number(p.row);
  const place = Number(p.place);
  if (win.rows && !win.rows.has(row)) return false;
  if (win.parity === 'odd' && row % 2 === 0) return false;
  if (win.parity === 'even' && row % 2 === 1) return false;
  if (place < win.placeMin || place > win.placeMax) return false;
  return true;
}

/** 0 = пара у прохода. Пара через проход (12–13) не считается соседней. */
function aisleDistance(placeA, placeB, aisleAfter) {
  if (!aisleAfter) return Math.abs(((placeA + placeB) / 2) - 12.5);
  const left = placeA <= aisleAfter && placeB <= aisleAfter;
  const right = placeA > aisleAfter && placeB > aisleAfter;
  if (left) return aisleAfter - placeB;
  if (right) return placeA - (aisleAfter + 1);
  return null;
}

/**
 * Соседние пары. Сначала у прохода (11–12 и 13–14), потом наружу.
 * Меньший номер ряда раньше. Левая сторона прохода раньше правой на той же дистанции.
 */
function findSectionPairs(places, opts = {}) {
  const exclude = opts.excludeSeatKeys instanceof Set
    ? opts.excludeSeatKeys
    : new Set(opts.excludeSeatKeys || []);
  let sectionRe = opts.sectionRe;
  if (typeof sectionRe === 'string' && sectionRe.trim()) {
    sectionRe = new RegExp(sectionRe.trim(), 'i');
  }
  const win = seatWindow(opts);
  const free = (places || []).filter((p) => {
    if (Number(p.state) !== 0) return false;
    if (exclude.has(seatKey(p))) return false;
    if (sectionRe && !sectionRe.test(p.section?.name || '')) return false;
    if (!inSeatWindow(p, win)) return false;
    return true;
  });
  const groups = new Map();
  for (const p of free) {
    const key = `${p.section?.id ?? ''}:${p.row}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const candidates = [];
  for (const seats of groups.values()) {
    seats.sort((a, b) => Number(a.place) - Number(b.place));
    for (let i = 0; i < seats.length - 1; i++) {
      const a = seats[i];
      const b = seats[i + 1];
      if (Number(b.place) - Number(a.place) !== 1) continue;
      const dist = aisleDistance(Number(a.place), Number(b.place), win.aisleAfter);
      if (dist == null) continue;
      candidates.push({
        pair: [a, b],
        dist,
        row: Number(a.row),
        mid: (Number(a.place) + Number(b.place)) / 2,
      });
    }
  }
  candidates.sort((a, b) => a.dist - b.dist || a.row - b.row || a.mid - b.mid);
  const pairs = [];
  const used = new Set();
  for (const c of candidates) {
    const [a, b] = c.pair;
    if (used.has(a.id) || used.has(b.id)) continue;
    used.add(a.id);
    used.add(b.id);
    pairs.push(c.pair);
  }
  return pairs;
}

/** Партер, окно рядов/мест. Чужие сектора не берём, если заданы ряды. */
function findParterPairs(places, opts = {}) {
  const prefer = String(opts.sectionsPrefer || process.env.VAKHTANGOV_SECTIONS || 'партер')
    .split(/[,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const win = seatWindow(opts);
  const allowAny = !win.rows && (
    opts.allowAnySection === true || process.env.VAKHTANGOV_ALLOW_ANY_SECTION === '1'
  );
  for (const name of prefer) {
    const pairs = findSectionPairs(places, { ...opts, sectionRe: name });
    if (pairs.length) return pairs;
  }
  if (allowAny) return findSectionPairs(places, { ...opts, sectionRe: null });
  return [];
}

async function selectSeat(page, s) {
  const payload = {
    id: s.id,
    objId: Number(s.o),
    sectionId: s.section.id,
    placeNum: String(s.place),
    rowNum: String(s.row),
    performanceId: Number(s.p),
    groupId: s.group,
    isBI: false,
    description: s.description,
    isSpectatorCard: false,
    taxes: s.taxes,
    fundId: s.fundId,
  };
  const body = new URLSearchParams({
    cypher: encodeCypher(payload),
    tax: String(s.tariff),
    'tl-csrf': 'no-csrf',
  }).toString();
  return page.evaluate(async (body) => {
    const res = await fetch('/hallPlace/select/', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
      },
      body,
    });
    const json = await res.json().catch(async () => ({ raw: await res.text() }));
    return { status: res.status, json };
  }, body);
}

/**
 * @param {{ path: string, accessHash: string, label?: string }} performance
 * @param {{ maxPairs?: number, contactsFile?: string, dryRun?: boolean, contactIndex?: number, excludeSeatKeys?: string[] }} [opts]
 */
export async function bookVakhtangovParterPairs(performance, opts = {}) {
  const contacts = loadContacts(opts.contactsFile);
  if (!contacts.length) throw new Error('vakhtangov: empty contacts');
  const maxPairs = Math.max(1, Math.min(Number(opts.maxPairs || 1), 4));
  const contact = contacts[Number(opts.contactIndex || 0) % contacts.length];
  const { first, last } = splitName(contact.name);
  const excludeSeatKeys = opts.excludeSeatKeys || [];

  const chromiumArgs = ['--disable-blink-features=AutomationControlled'];
  if (process.env.VAKHTANGOV_CHROMIUM_NO_SANDBOX === '1') {
    chromiumArgs.push('--no-sandbox', '--disable-dev-shm-usage');
  }
  const browser = await chromium.launch({
    headless: true,
    args: chromiumArgs,
  });
  try {
    const ctx = await browser.newContext({ userAgent: UA, locale: 'ru-RU' });
    await ctx.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });
    const page = await ctx.newPage();
    let paymentUrl = null;
    page.on('response', async (res) => {
      const u = res.url();
      if (/shopcart\/?$/i.test(u) || /\/api\/shopcart\/?$/i.test(u)) return;
      if (!/payment|instructions|nspk|sbp|redirect|order\/create/i.test(u)) return;
      try {
        if (isRealPaymentUrl(u)) {
          paymentUrl = u;
          return;
        }
        const j = await res.json();
        const dug = digPaymentUrl(j);
        if (dug) paymentUrl = dug;
      } catch {
        /* ignore */
      }
    });

    const startUrl = `https://www.ticketland.ru${performance.path}?lite-layout=1&iframe-hash=${performance.accessHash}`;
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 25_000 });
    await page.waitForTimeout(1500);

    const perf = await page.evaluate(async (path) => {
      const r = await fetch(`/api/show/performance/?url=${encodeURIComponent(path)}`, {
        credentials: 'include',
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) return { error: `performance HTTP ${r.status}` };
      return r.json();
    }, `${performance.path}?lite-layout=1&iframe-hash=${performance.accessHash}`);

    if (perf?.error) {
      return { ok: false, reason: 'performance_http', detail: perf.error };
    }

    if (perf?.isSoldOut) {
      return { ok: false, reason: 'sold_out', performanceId: perf.id };
    }

    const map = await page.evaluate(async (id) => {
      const r = await fetch(`/api/v2/hallview/map/${id}/?isSpecialSale=0`, {
        credentials: 'include',
      });
      if (!r.ok) throw new Error(`hallmap HTTP ${r.status}`);
      return r.json();
    }, perf.id);

    const pairs = findParterPairs(map.places || [], {
      excludeSeatKeys,
      rows: opts.rows,
      placeMin: opts.placeMin,
      placeMax: opts.placeMax,
      aisleAfter: opts.aisleAfter,
      rowParity: opts.rowParity,
      center: opts.center,
    });
    if (!pairs.length) {
      const freeBySection = {};
      const freeWindow = [];
      for (const p of map.places || []) {
        if (Number(p.state) !== 0) continue;
        const n = p.section?.name || '?';
        freeBySection[n] = (freeBySection[n] || 0) + 1;
        const row = Number(p.row);
        if (/^партер$/i.test(n) && row >= 1 && row <= 6 && freeWindow.length < 40) {
          freeWindow.push(`${row}-${p.place}`);
        }
      }
      return {
        ok: false,
        reason: 'no_parter_pairs',
        performanceId: perf.id,
        freeParter: (map.places || []).filter(
          (p) => p.state === 0 && /партер/i.test(p.section?.name || ''),
        ).length,
        freeBySection,
        freeWindow: freeWindow.join(','),
        excluded: excludeSeatKeys.length,
      };
    }

    const offset = Math.max(0, Number(opts.pairOffset) || 0);
    const take = pairs.slice(offset);
    if (opts.dryRun) {
      return {
        ok: true,
        dryRun: true,
        performanceId: perf.id,
        pairs: take.map((pr) =>
          pr.map((s) => ({
            id: s.id,
            row: s.row,
            place: s.place,
            price: s.price,
            section: s.section?.name,
          })),
        ),
      };
    }

    const locked = [];
    let lastSelectError = null;
    let tried = 0;
    for (const pr of take) {
      if (locked.length >= maxPairs * 2 || tried >= 16) break;
      tried += 1;
      const got = [];
      for (const s of pr) {
        const r = await selectSeat(page, s);
        if (!r?.json?.result) {
          lastSelectError = r?.json || r;
          break;
        }
        got.push(s);
      }
      if (got.length) locked.push(...got);
    }
    if (!locked.length) {
      return {
        ok: false,
        reason: 'select_failed',
        performanceId: perf.id,
        error: lastSelectError,
      };
    }

    // Корзина в той же cookie-сессии (select уже сделал hold).
    const cartBefore = await page
      .evaluate(async () =>
        (await fetch('/api/shopcart/', { credentials: 'include' })).json().catch(() => null),
      )
      .catch(() => null);
    if (!(cartBefore?.items || []).length) {
      return {
        ok: false,
        reason: 'empty_cart_after_select',
        performanceId: perf.id,
        locked,
      };
    }

    // Ticketland: ровно 11 цифр, без «+» (иначе 400 «Длинна номера… должна быть 11»)
    let phoneFmt = String(contact.phone || '').replace(/\D/g, '');
    if (phoneFmt.startsWith('8') && phoneFmt.length === 11) phoneFmt = `7${phoneFmt.slice(1)}`;
    if (!phoneFmt.startsWith('7') && phoneFmt.length === 10) phoneFmt = `7${phoneFmt}`;
    if (phoneFmt.length !== 11 || !phoneFmt.startsWith('7')) {
      return {
        ok: false,
        reason: 'bad_phone',
        performanceId: perf.id,
        phone: contact.phone,
        seats: locked.map((s) => ({
          id: s.id,
          row: s.row,
          place: s.place,
          price: s.price,
          section: s.section?.name,
        })),
      };
    }

    // API-оплата: UI на VPS режет VPN-check до createOrder.
    const checkout = await page.evaluate(
      async ({ firstName, lastName, email, phone }) => {
        const jfetch = async (url, init) => {
          const res = await fetch(url, {
            credentials: 'include',
            headers: {
              Accept: 'application/json, text/plain, */*',
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
              ...(init?.headers || {}),
            },
            ...init,
          });
          const text = await res.text();
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = { raw: text.slice(0, 500) };
          }
          return { status: res.status, json, ok: res.ok };
        };

        const dig = (node, depth = 0) => {
          if (!node || depth > 8) return null;
          if (typeof node === 'string') {
            return /^https?:\/\//i.test(node) && /nspk|sbp|pay|yookassa|tinkoff|sber/i.test(node) && !/shopcart\/?$/i.test(node)
              ? node
              : null;
          }
          if (Array.isArray(node)) {
            for (const x of node) {
              const f = dig(x, depth + 1);
              if (f) return f;
            }
            return null;
          }
          if (typeof node === 'object') {
            for (const k of ['paymentUrl', 'redirectUrl', 'url', 'payUrl', 'qrUrl', 'link']) {
              if (typeof node[k] === 'string') {
                const f = dig(node[k], depth + 1);
                if (f) return f;
              }
            }
            for (const v of Object.values(node)) {
              const f = dig(v, depth + 1);
              if (f) return f;
            }
          }
          return null;
        };

        const method = await jfetch('/api/shopcart/paymentMethodChange/', {
          method: 'POST',
          body: JSON.stringify({ paymentMethodType: 'SBP' }),
        });

        const orderPayload = {
          user: {
            firstName,
            lastName,
            middleName: '',
            email,
            phone,
            consents: { marketing: false },
          },
        };
        const created = await jfetch('/api/order/create/', {
          method: 'POST',
          body: JSON.stringify(orderPayload),
        });
        const orderId =
          created.json?.orderId ||
          created.json?.id ||
          created.json?.data?.orderId ||
          null;
        if (!orderId) {
          return {
            ok: false,
            reason: 'order_create_failed',
            methodStatus: method.status,
            createStatus: created.status,
            createBody: created.json,
          };
        }

        const instr = await jfetch(`/api/payment/instructions/${encodeURIComponent(orderId)}/?repeated=false`);
        let pay = dig(instr.json);
        if (!pay && instr.json?.details?.qrCode?.paymentUrl) {
          pay = instr.json.details.qrCode.paymentUrl;
        }
        // fallback: страница оплаты заказа (сессионная, но лучше чем shopcart)
        const payPage = `https://www.ticketland.ru/shopcart/pay/${orderId}`;
        return {
          ok: !!pay,
          orderId,
          paymentUrl: pay || null,
          payPage,
          instructionsStatus: instr.status,
          instructions: instr.json,
          methodStatus: method.status,
          createStatus: created.status,
        };
      },
      { firstName: first, lastName: last, email: contact.email, phone: phoneFmt },
    );

    if (checkout?.paymentUrl && isRealPaymentUrl(checkout.paymentUrl)) {
      paymentUrl = checkout.paymentUrl;
    } else if (checkout?.paymentUrl) {
      paymentUrl = digPaymentUrl(checkout.paymentUrl) || digPaymentUrl(checkout.instructions);
    } else {
      paymentUrl = digPaymentUrl(checkout?.instructions);
    }

    // Доп. попытка: открыть /shopcart/pay/{orderId} и вытащить nspk из сети/DOM
    if (!isRealPaymentUrl(paymentUrl) && checkout?.orderId) {
      const payPageUrl = `https://www.ticketland.ru/shopcart/pay/${checkout.orderId}`;
      page.on('response', async (res) => {
        try {
          const u = res.url();
          if (isRealPaymentUrl(u)) paymentUrl = u;
          if (/payment|instructions|nspk|sbp/i.test(u)) {
            const j = await res.json().catch(() => null);
            const dug = digPaymentUrl(j);
            if (dug) paymentUrl = dug;
          }
        } catch {
          /* */
        }
      });
      await page.goto(payPageUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch(() => {});
      await page.waitForTimeout(5000);
      if (!isRealPaymentUrl(paymentUrl)) {
        const fromDom = await page
          .evaluate(() => {
            const hrefs = [...document.querySelectorAll('a[href]')]
              .map((a) => a.href)
              .filter(Boolean);
            const text = document.body?.innerText || '';
            const m = text.match(/https?:\/\/qr\.nspk\.ru\/[A-Z0-9]+/i);
            return m?.[0] || hrefs.find((h) => /nspk|sbp/i.test(h)) || null;
          })
          .catch(() => null);
        if (fromDom) paymentUrl = fromDom;
      }
      if (!isRealPaymentUrl(paymentUrl) && isRealPaymentUrl(page.url())) {
        paymentUrl = page.url();
      }
    }

    const seatsOut = locked.map((s) => ({
      id: s.id,
      row: s.row,
      place: s.place,
      price: s.price,
      section: s.section?.name,
      description: s.description,
    }));

    const okPay = isRealPaymentUrl(paymentUrl);

    return {
      ok: okPay,
      reason: okPay
        ? undefined
        : checkout?.reason || (checkout?.orderId ? 'no_payment_url' : 'order_create_failed'),
      performanceId: perf.id,
      basisId: perf.basisId,
      label: performance.label || perf.name,
      seats: seatsOut,
      amount: cartBefore?.totalPrice ?? seatsOut.reduce((s, x) => s + Number(x.price || 0), 0),
      orderId: checkout?.orderId || null,
      paymentUrl: okPay ? paymentUrl : null,
      payPage: checkout?.orderId ? `https://www.ticketland.ru/shopcart/pay/${checkout.orderId}` : null,
      shopcartUrl: 'https://www.ticketland.ru/shopcart/',
      buyer: { name: contact.name, email: contact.email, phone: contact.phone },
      pageUrl: page.url(),
      checkoutDetail: okPay
        ? undefined
        : {
            methodStatus: checkout?.methodStatus,
            createStatus: checkout?.createStatus,
            createBody: checkout?.createBody,
            instructionsStatus: checkout?.instructionsStatus,
          },
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Парсит TLConf из script-поля ticketland_afisha. */
export function parseTlScript(script) {
  const path = String(script || '').match(/start:'([^']+)'/)?.[1] || null;
  const accessHash = String(script || '').match(/accessHash:'([^']+)'/)?.[1] || null;
  const performanceId = path?.match(/_p_(\d+)/)?.[1] || null;
  return { path, accessHash, performanceId };
}

export { findParterPairs, findSectionPairs, loadContacts };
