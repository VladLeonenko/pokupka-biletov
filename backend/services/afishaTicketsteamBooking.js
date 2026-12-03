/**
 * Бронирование через виджет Яндекс Билетов (TICKETSTEAM / widget.afisha.yandex.ru).
 * Не путать с mapi.afisha.ru (МХТ / X-Application-Key).
 *
 * Flow:
 *   POST /api/antibot/check → jwt
 *   GET  hallplan (v4 + CDN) с X-Antibot-Token / CSRF
 *   POST /api/session-order-preview/  (items + customerData) → order_preview_id
 *   GET  preview until SUCCESS (и errors пустой, total > 0)
 *   POST /api/tickets/v2/orders/create?clientKey=…  с order_preview_id + contacts
 */
import { chromium } from 'playwright';

const WIDGET_ORIGIN = 'https://widget.afisha.yandex.ru';

function moneyPreview(obj) {
  if (!obj) return { value: 0, currencyCode: 'rub' };
  return { value: obj.value, currencyCode: obj.currencyCode || obj.currency_code || 'rub' };
}

function moneyCreate(obj) {
  if (!obj) return { value: 0, currency_code: 'rub' };
  return { value: obj.value, currency_code: obj.currencyCode || obj.currency_code || 'rub' };
}

function formatPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '+70000000000';
  if (digits.length === 11 && digits.startsWith('8')) return `+7${digits.slice(1)}`;
  if (digits.length === 11 && digits.startsWith('7')) return `+${digits}`;
  if (digits.length === 10) return `+7${digits}`;
  return digits.startsWith('+') ? String(phone) : `+${digits}`;
}

/** Прямая ссылка на оплату (СБП/QR), не страница виджета и не js-чанк. */
export function isDirectPayUrl(u) {
  if (!u || typeof u !== 'string' || !/^https?:\/\//i.test(u)) return false;
  const s = u.trim();
  if (/\.(js|css|map|svg|png|woff2?)(\?|$)/i.test(s)) return false;
  if (/\/js\/|chunk\.js|widget\.afisha\.yandex\.ru\/w\/(sessions|orders)/i.test(s)) return false;
  if (/cdn\.yandex\.net/i.test(s)) return false;
  if (/qr\.nspk\.ru\/[A-Za-z0-9]+/i.test(s)) return true;
  if (/pay\.yandex\.ru|trust\.yandex\.(ru|net)|checkout\.yandex|yoomoney\.ru|yookassa\.ru/i.test(s)) return true;
  return false;
}

function digPayUrl(node, depth = 0) {
  if (!node || depth > 10) return null;
  if (typeof node === 'string') return isDirectPayUrl(node) ? node : null;
  if (Array.isArray(node)) {
    for (const x of node) {
      const f = digPayUrl(x, depth + 1);
      if (f) return f;
    }
    return null;
  }
  if (typeof node === 'object') {
    for (const k of ['payUrl', 'paymentUrl', 'qrUrl', 'redirectUrl', 'url', 'link', 'qr_link', 'sbpUrl']) {
      if (typeof node[k] === 'string' && isDirectPayUrl(node[k])) return node[k];
    }
    for (const v of Object.values(node)) {
      const f = digPayUrl(v, depth + 1);
      if (f) return f;
    }
  }
  return null;
}

/**
 * Актуальный widget URL с лендинга (NUXT public.ticketUrl).
 * Яндекс перевыпускает base64 sessionKey — hardcoded ключ гниёт, ticketUrl на сайте обновляют.
 */
export async function resolveWowcupTicketFromSite(siteUrl = 'https://wowcup.tennis/') {
  const res = await fetch(siteUrl, {
    headers: {
      Accept: 'text/html,application/xhtml+xml',
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    },
  });
  const html = await res.text();
  if (!res.ok) throw new Error(`wowcup site ${res.status}`);
  const m =
    html.match(/ticketUrl\s*:\s*"([^"]+)"/) ||
    html.match(/widget\.afisha\.yandex\.ru\/w\/sessions\/([^?"'\s]+)\?[^"']*clientKey=([0-9a-f-]{36})/i);
  if (!m) throw new Error('wowcup: ticketUrl not found in HTML');
  let ticketUrl = m[1];
  if (!/^https?:/i.test(ticketUrl) && m[2]) {
    ticketUrl = `${WIDGET_ORIGIN}/w/sessions/${m[1]}?clientKey=${m[2]}`;
  }
  const u = new URL(ticketUrl, WIDGET_ORIGIN);
  const parts = u.pathname.split('/').filter(Boolean);
  const sessionsIdx = parts.indexOf('sessions');
  const sessionKey = sessionsIdx >= 0 ? decodeURIComponent(parts[sessionsIdx + 1] || '') : '';
  const clientKey = u.searchParams.get('clientKey') || '';
  if (!sessionKey || !clientKey) throw new Error(`wowcup: bad ticketUrl ${ticketUrl}`);
  return { ticketUrl: u.toString(), sessionKey, clientKey, source: siteUrl };
}

/** Статус сессии без antibot (лёгкий полл). */
export async function getWidgetSession(sessionKey, clientKey) {
  const url = `${WIDGET_ORIGIN}/api/tickets/v1/sessions/${sessionKey}?clientKey=${clientKey}&req_number=0`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json', Referer: 'https://wowcup.tennis/' },
  });
  const json = await res.json();
  if (json.status !== 'success' || !json.result?.session) {
    const err = new Error(`session ${res.status}: ${JSON.stringify(json).slice(0, 200)}`);
    err.code = json.status || res.status;
    err.sessionMissing = json.status === 'object-not-found' || res.status === 404;
    throw err;
  }
  const s = json.result.session;
  return {
    sessionId: s.id,
    sessionKey: s.key || sessionKey,
    saleStatus: s.saleStatus,
    availableSeatCount: s.availableSeatCount || 0,
    totalSeatCount: s.totalSeatCount || 0,
    maxTicketsCount: s.maxTicketsCount || 2,
    hallplanDisplayType: s.hallplanDisplayType,
    prices: s.prices || [],
    hallId: s.hall?.hallId,
    eventName: s.event?.name,
    sessionDate: s.sessionDate,
    raw: s,
  };
}

export function isSaleOpen(session) {
  if (!session) return false;
  if (session.availableSeatCount > 0) return true;
  if (session.saleStatus && !['no-seats', 'not-available', 'sold-out'].includes(session.saleStatus)) {
    if (session.saleStatus === 'available') return true;
  }
  return false;
}

/** Потолок цены одного билета, ₽. 0 / пусто = без потолка. Дефолт 25 000 — дороже не перепродают. */
export function maxTicketRub() {
  const raw = process.env.WOWCUP_MAX_TICKET_RUB;
  if (raw == null || raw === '') return 25000;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return Infinity;
  return n;
}

function ticketRub(seat) {
  return (seat?.priceInfo?.total?.value || 0) / 100;
}

function seatIdOf(seat, levelId) {
  return String(seat.sourceSeatId || `${levelId}:${seat.seat?.row}:${seat.seat?.place}`);
}

function collectNumberedSeats(hallplan, { skipSeatIds, maxRub }) {
  const out = [];
  for (const level of hallplan?.levels || []) {
    for (const seat of level.seats || []) {
      if (!seat?.seat || seat.admission) continue;
      if (ticketRub(seat) > maxRub) continue;
      const id = seatIdOf(seat, level.id);
      if (skipSeatIds.has(id)) continue;
      out.push({ level, seat, id });
    }
  }
  return out;
}

/** Пары соседних мест (ряд + place ±1), дешёвые сначала, не дороже maxTicketRub. */
export function findAdjacentPairs(hallplan, { skipSeatIds = new Set(), pairCount = 1, maxTicketRub: maxRub = maxTicketRub() } = {}) {
  const levels = hallplan?.levels || [];
  const candidates = [];
  for (const level of levels) {
    const byRow = new Map();
    for (const seat of level.seats || []) {
      if (!seat?.seat || seat.admission) continue;
      if (ticketRub(seat) > maxRub) continue;
      const id = seatIdOf(seat, level.id);
      if (skipSeatIds.has(id)) continue;
      const row = String(seat.seat.row);
      if (!byRow.has(row)) byRow.set(row, []);
      byRow.get(row).push(seat);
    }
    for (const [row, seats] of byRow) {
      seats.sort((a, b) => Number(a.seat.place) - Number(b.seat.place));
      for (let i = 0; i < seats.length - 1; i++) {
        const a = seats[i];
        const b = seats[i + 1];
        if (Math.abs(Number(a.seat.place) - Number(b.seat.place)) !== 1) continue;
        const price = (a.priceInfo?.total?.value || 0) + (b.priceInfo?.total?.value || 0);
        candidates.push({
          levelId: level.id,
          levelName: level.name,
          row,
          seats: [a, b],
          totalPriceKopecks: price,
          admission: false,
        });
      }
    }
  }
  candidates.sort((a, b) => a.totalPriceKopecks - b.totalPriceKopecks);
  const used = new Set(skipSeatIds);
  const pairs = [];
  for (const c of candidates) {
    const ids = c.seats.map((s) => String(s.sourceSeatId || `${c.levelId}:${s.seat.row}:${s.seat.place}`));
    if (ids.some((id) => used.has(id))) continue;
    ids.forEach((id) => used.add(id));
    pairs.push(c);
    if (pairs.length >= pairCount) break;
  }
  return pairs;
}

/** Два самых дешёвых места одного сектора, даже если не соседи. */
export function findCheapestSeatBundles(hallplan, { skipSeatIds = new Set(), pairCount = 1, maxTicketRub: maxRub = maxTicketRub() } = {}) {
  const byLevel = new Map();
  for (const item of collectNumberedSeats(hallplan, { skipSeatIds, maxRub })) {
    if (!byLevel.has(item.level.id)) byLevel.set(item.level.id, []);
    byLevel.get(item.level.id).push(item);
  }
  const groups = [...byLevel.values()].map((items) => {
    items.sort((a, b) => ticketRub(a.seat) - ticketRub(b.seat));
    return items;
  }).sort((a, b) => ticketRub(a[0].seat) - ticketRub(b[0].seat));
  const bundles = [];
  for (const group of groups) {
    for (let i = 0; i + 1 < group.length; i += 2) {
      const a = group[i];
      const b = group[i + 1];
      bundles.push({
        levelId: a.level.id,
        levelName: a.level.name,
        row: `${a.seat.seat.row}+${b.seat.seat.row}`,
        seats: [a.seat, b.seat],
        totalPriceKopecks: (a.seat.priceInfo?.total?.value || 0) + (b.seat.priceInfo?.total?.value || 0),
        admission: false,
      });
      if (bundles.length >= pairCount) return bundles;
    }
  }
  return bundles;
}

/** Admission: N билетов одной категории (если схема без place). */
export function findAdmissionBundles(hallplan, { count = 2, bundleCount = 1 } = {}) {
  const levels = hallplan?.levels || [];
  const out = [];
  for (const level of levels) {
    const seats = (level.seats || []).filter((s) => s.admission);
    if (seats.length < count) continue;
    const pick = seats.slice(0, count);
    const total = pick.reduce((s, x) => s + (x.priceInfo?.total?.value || 0), 0);
    out.push({
      levelId: level.id,
      levelName: level.name,
      row: 'admission',
      seats: pick,
      totalPriceKopecks: total,
      admission: true,
    });
    if (out.length >= bundleCount) break;
  }
  out.sort((a, b) => a.totalPriceKopecks - b.totalPriceKopecks);
  return out.slice(0, bundleCount);
}

function seatToPreviewItem(seat, levelName) {
  const cat = seat.categories?.find((c) => c.id === seat.categoryId) || seat.categories?.[0];
  const admission = !!seat.admission;
  return {
    admission,
    categoryId: String(seat.categoryId),
    categoryName: cat?.name || levelName || '',
    cost: {
      fee: moneyPreview(seat.priceInfo?.fee),
      price: moneyPreview(seat.priceInfo?.price),
      total: moneyPreview(seat.priceInfo?.total),
    },
    originalCost: {
      fee: moneyPreview(seat.originalPrice?.fee || seat.priceInfo?.fee),
      price: moneyPreview(seat.originalPrice?.price || seat.priceInfo?.price),
      total: moneyPreview(seat.originalPrice?.total || seat.priceInfo?.total),
    },
    extSessionId: String(seat.extSessionId),
    levelId: seat.levelId,
    seat: admission
      ? { xCoord: seat.seat?.xCoord, yCoord: seat.seat?.yCoord, linkedSeats: [] }
      : {
        place: seat.seat?.place != null ? String(seat.seat.place) : undefined,
        row: seat.seat?.row != null ? String(seat.seat.row) : undefined,
        xCoord: seat.seat?.xCoord,
        yCoord: seat.seat?.yCoord,
        linkedSeats: [],
      },
    sourceCategoryId: seat.sourceCategoryId,
    sourceLevelId: seat.sourceLevelId,
    sourceSeatId: seat.sourceSeatId,
    levelName: levelName || '',
    categoryType: cat?.categoryType || (admission ? 'admission' : 'regular'),
  };
}

/**
 * Браузерная сессия: antibot jwt + CSRF + cookies + hallplan (из CDN).
 */
export async function openTicketsteamSession({ sessionKey, clientKey, referer = 'https://wowcup.tennis/' }) {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({
    locale: 'ru-RU',
    viewport: { width: 1400, height: 900 },
    userAgent:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  });
  const page = await context.newPage();
  let jwt = null;
  let csrf = null;
  let yuid = null;
  let hallplanFromNet = null;

  page.on('response', async (res) => {
    try {
      if (res.url().includes('/api/antibot/check')) {
        const j = await res.json();
        if (j?.jwt) jwt = j.jwt;
      }
      if (/cdn\.yandex\.net\/hallplans/.test(res.url())) {
        const j = await res.json();
        hallplanFromNet = j?.result?.hallplan || j?.hallplan || j;
      }
    } catch { /* ignore */ }
  });
  page.on('request', (req) => {
    const h = req.headers();
    if (h['x-csrf-token']) csrf = h['x-csrf-token'];
    if (h['x-yandex-uid']) yuid = h['x-yandex-uid'];
  });

  const widgetUrl = `${WIDGET_ORIGIN}/w/sessions/${sessionKey}?clientKey=${clientKey}`;
  await page.goto(widgetUrl, { waitUntil: 'domcontentloaded', timeout: 90000, referer });
  for (let i = 0; i < 50 && (!jwt || !csrf || !hallplanFromNet); i++) {
    await page.waitForTimeout(400);
  }

  if (!jwt) {
    const r = await page.evaluate(async (key) => {
      const res = await fetch('/api/antibot/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionKey: key }),
      });
      return res.json();
    }, sessionKey);
    jwt = r?.jwt || null;
  }
  if (!csrf) {
    const s = await page.evaluate(() => new Promise((resolve) => {
      const t = document.createElement('iframe');
      t.style.display = 'none';
      t.src = '/utils/settings_provider';
      const timer = setTimeout(() => resolve(null), 5000);
      window.addEventListener('message', function onMsg(e) {
        if (e?.data?.settings?.csrf?.token) {
          clearTimeout(timer);
          window.removeEventListener('message', onMsg);
          resolve(e.data.settings);
        }
      });
      document.body.appendChild(t);
    }));
    if (s?.csrf?.token) csrf = s.csrf.token;
    if (s?.yandexuid) yuid = s.yandexuid;
  }

  async function api(method, path, body, { ticketsClient = false } = {}) {
    return page.evaluate(
      async ({ method, path, body, clientKey, jwt, csrf, yuid, ticketsClient }) => {
        const headers = {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        };
        if (ticketsClient) headers['X-Tickets-Client'] = clientKey;
        if (jwt) headers['X-Antibot-Token'] = jwt;
        if (csrf) headers['X-CSRF-Token'] = csrf;
        if (yuid) headers['X-Yandex-Uid'] = String(yuid);
        const res = await fetch(path, {
          method,
          headers,
          credentials: 'include',
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const text = await res.text();
        let json = null;
        try { json = JSON.parse(text); } catch { /* */ }
        return { status: res.status, json, text: text.slice(0, 2000) };
      },
      { method, path, body, clientKey, jwt, csrf, yuid, ticketsClient },
    );
  }

  function hallSeatCount(h) {
    return (h?.levels || []).reduce((n, l) => n + (l.seats?.length || 0), 0);
  }

  async function getHallplan() {
    // Первый ответ виджета часто скелет с levels и пустыми seats.
    // Боевая схема — CDN из v4 hallplan status=completed.
    const meta = await api('GET', `/api/tickets/v4/sessions/${encodeURIComponent(sessionKey)}/hallplan?clientKey=${clientKey}`);
    if (meta.json?.status === 'completed' && meta.json.url) {
      const cdn = await page.evaluate(async (url) => {
        const res = await fetch(url);
        return res.json();
      }, meta.json.url);
      const fresh = cdn?.result?.hallplan || cdn?.hallplan || cdn;
      if (hallSeatCount(fresh) >= hallSeatCount(hallplanFromNet)) hallplanFromNet = fresh;
    }
    if (hallSeatCount(hallplanFromNet) > 0) return hallplanFromNet;
    if (hallplanFromNet?.levels) return hallplanFromNet;
    throw new Error(`hallplan: ${JSON.stringify(meta.json).slice(0, 300)}`);
  }

  async function getCartId() {
    const r = await api('GET', `/api/session/${sessionKey}`);
    return r.json?.cart?.cart?.cartId || r.json?.cart?.cartId || null;
  }

  async function bookPair(pair, contact) {
    const previewItems = pair.seats.map((s) => seatToPreviewItem(s, pair.levelName));
    const phone = formatPhone(contact.phone);
    const previewBody = {
      items: previewItems,
      deviceId: null,
      quickPurchaseCardId: null,
      deviceType: 'web',
      supplements: [],
      paymentWay: null,
      usePreOrder: false,
      sessionKey,
      lockItems: [],
      unlockItems: [],
      updateLocks: true,
      customerData: { name: contact.name, email: contact.email, phone },
      recreateOrderId: null,
      promocodes: [],
      insurance: null,
    };

    const init = await api('POST', '/api/session-order-preview/', previewBody, { ticketsClient: true });
    const previewId = init.json?.orderPreviewInit?.id;
    if (!previewId) {
      throw new Error(`preview init failed: ${JSON.stringify(init.json || init.text).slice(0, 400)}`);
    }

    let previewResult = null;
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(350);
      const check = await api('GET', `/api/session-order-preview/${previewId}`, undefined, { ticketsClient: true });
      const r = check.json?.orderPreviewCheck?.orderPreviewResult;
      const status = r?.status || check.json?.orderPreviewCheck?.status;
      if (status === 'SUCCESS' || status === 'FAILED' || status === 'ERROR') {
        previewResult = r;
        break;
      }
    }
    if (!previewResult || previewResult.status !== 'SUCCESS') {
      throw new Error(`preview failed: ${JSON.stringify(previewResult).slice(0, 400)}`);
    }
    if ((previewResult.errors || []).length) {
      throw new Error(`preview errors: ${JSON.stringify(previewResult.errors)}`);
    }
    const total = previewResult.priceInfo?.total?.sum?.total?.value
      ?? previewResult.priceInfo?.tickets?.sum?.total?.value
      ?? 0;
    if (!total) throw new Error('preview SUCCESS but total=0 (seats not held)');

    const cartId = await getCartId();
    const createBody = {
      clientKey,
      order_preview_id: previewId,
      partner_loyalty: [],
      session_id: sessionKey,
      plus_present: {},
      personal_data: [],
      personal_data_per_ticket: [],
      sale_agreements: [],
      cart_id: cartId || '',
      device_type: 'web',
      payment_way: 'sbp_qr',
      psp_payment_method_id: null,
      name: contact.name,
      email: contact.email,
      phone,
      items: previewItems.map((it) => {
        const item = {
          admission: !!it.admission,
          category_id: Number(it.categoryId),
          categoryName: it.categoryName,
          ext_session_id: Number(it.extSessionId),
          category_type: it.categoryType || 'regular',
          priceInfo: {
            fee: moneyCreate(it.cost.fee),
            price: moneyCreate(it.cost.price),
            total: moneyCreate(it.cost.total),
          },
          source_category_id: it.sourceCategoryId,
          source_level_id: it.sourceLevelId,
          seat: it.admission
            ? { x_coord: it.seat.xCoord, y_coord: it.seat.yCoord }
            : {
              place: it.seat.place,
              row: it.seat.row,
              x_coord: it.seat.xCoord,
              y_coord: it.seat.yCoord,
            },
          original_cost: {
            fee: moneyCreate(it.originalCost.fee),
            price: moneyCreate(it.originalCost.price),
            total: moneyCreate(it.originalCost.total),
          },
          level_id: it.levelId,
          level_name: it.levelName,
        };
        if (!it.admission && it.sourceSeatId) item.source_seat_id = it.sourceSeatId;
        return item;
      }),
      supplements: [],
    };

    const created = await api(
      'POST',
      `/api/tickets/v2/orders/create?clientKey=${encodeURIComponent(clientKey)}`,
      createBody,
    );
    const order = created.json?.result?.order || created.json?.order || created.json;
    const orderId = order?.id || order?.orderId;
    if (!orderId) {
      throw new Error(`create order failed: ${JSON.stringify(created.json || created.text).slice(0, 600)}`);
    }

    const widgetOrderUrl = `${WIDGET_ORIGIN}/w/orders/${encodeURIComponent(orderId)}?clientKey=${clientKey}`;
    const expirationSeconds = Number(order.expirationSeconds ?? order.ttl ?? 899) || 899;
    const expiresAt = new Date(Date.now() + expirationSeconds * 1000).toISOString();

    // 1) payUrl из ответа create
    let paymentUrl = digPayUrl(created.json) || digPayUrl(order);

    // 2) Явные payment-эндпоинты виджета (пока есть cookies Playwright)
    if (!paymentUrl) {
      const payPaths = [
        `/api/tickets/v1/orders/${encodeURIComponent(orderId)}/payment?clientKey=${encodeURIComponent(clientKey)}`,
        `/api/tickets/v2/orders/${encodeURIComponent(orderId)}/payment?clientKey=${encodeURIComponent(clientKey)}`,
        `/api/tickets/v1/orders/${encodeURIComponent(orderId)}/payments?clientKey=${encodeURIComponent(clientKey)}`,
      ];
      for (const payPath of payPaths) {
        try {
          const payRes = await api('POST', payPath, {
            payment_way: 'sbp_qr',
            paymentWay: 'sbp_qr',
            clientKey,
          });
          paymentUrl = digPayUrl(payRes.json);
          if (paymentUrl) break;
          const getRes = await api('GET', payPath);
          paymentUrl = digPayUrl(getRes.json);
          if (paymentUrl) break;
        } catch { /* next */ }
      }
    }

    // 3) Открыть заказ в той же сессии и вытащить nspk/СБП из сети/DOM
    if (!paymentUrl) {
      let sniffed = null;
      const onResp = async (res) => {
        try {
          const u = res.url();
          if (isDirectPayUrl(u)) {
            sniffed = u;
            return;
          }
          if (!/payment|sbp|qr|nspk|pay/i.test(u)) return;
          const j = await res.json().catch(() => null);
          const dug = digPayUrl(j);
          if (dug) sniffed = dug;
        } catch { /* ignore */ }
      };
      page.on('response', onResp);
      try {
        await page.goto(widgetOrderUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
        for (let i = 0; i < 25 && !sniffed; i++) {
          await page.waitForTimeout(400);
          sniffed = sniffed || digPayUrl(await page.evaluate(() => {
            const urls = [];
            for (const a of document.querySelectorAll('a[href]')) urls.push(a.href);
            for (const img of document.querySelectorAll('img[src]')) urls.push(img.src);
            const text = document.body?.innerText || '';
            const m = text.match(/https?:\/\/qr\.nspk\.ru\/[A-Z0-9]+/i);
            if (m) urls.push(m[0]);
            return urls;
          }).catch(() => null));
          // кнопка оплаты / СБП
          if (!sniffed) {
            const btn = page.locator(
              'button:has-text("Оплатить"), button:has-text("СБП"), button:has-text("QR"), [data-qa*="pay"], [class*="pay"]',
            ).first();
            if (await btn.count().catch(() => 0)) {
              await btn.click({ timeout: 2000 }).catch(() => {});
              await page.waitForTimeout(1200);
            }
          }
        }
        paymentUrl = sniffed || null;
      } catch { /* leave widget fallback */ }
      page.off('response', onResp);
    }

    const seatsLabel = pair.admission || pair.row === 'admission'
      ? `${pair.levelName} × ${pair.seats.length}`
      : `${pair.levelName}, ${pair.seats.map((s) => `ряд ${s.seat.row} место ${s.seat.place}`).join(' + ')}`;

    return {
      orderId: String(orderId),
      paymentUrl: paymentUrl || widgetOrderUrl,
      widgetOrderUrl,
      payDirect: !!paymentUrl,
      seats: seatsLabel,
      totalPrice: Math.round((pair.totalPriceKopecks || total) / 100),
      seatIds: pair.seats.map((s) => String(s.sourceSeatId || `${pair.levelId}:${s.seat?.row}:${s.seat?.place}`)),
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      status: 'reserved',
      expirationSeconds,
      expiresAt,
    };
  }

  return {
    browser,
    page,
    jwt,
    getHallplan,
    bookPair,
    async close() {
      await browser.close().catch(() => {});
    },
  };
}

/**
 * Бронирует до pairCount пар. Контакты крутятся по кругу (можно > contacts.length за волну).
 * Жёсткий потолок волны — чтобы не улететь в antibot на одном Playwright.
 */
export async function bookPairsViaTicketsteam({
  sessionKey,
  clientKey,
  contacts,
  pairCount,
  referer,
  skipSeatIds = new Set(),
  maxWave = Number(process.env.WOWCUP_MAX_WAVE || 100),
}) {
  if (!contacts?.length) throw new Error('нужен хотя бы один контакт');
  const want = pairCount ?? contacts.length;
  const n = Math.min(Number.isFinite(want) ? want : maxWave, Math.max(1, maxWave));
  const session = await openTicketsteamSession({ sessionKey, clientKey, referer });
  const results = [];
  const errors = [];
  try {
    const hallplan = await session.getHallplan();
    const cap = maxTicketRub();
    const freeSeats = (hallplan?.levels || []).reduce((n, l) => n + (l.seats?.length || 0), 0);
    let pairs = findAdjacentPairs(hallplan, { skipSeatIds, pairCount: n, maxTicketRub: cap });
    if (!pairs.length) {
      pairs = findCheapestSeatBundles(hallplan, { skipSeatIds, pairCount: n, maxTicketRub: cap });
    }
    if (!pairs.length) {
      pairs = findAdmissionBundles(hallplan, { count: 2, bundleCount: n })
        .filter((p) => p.seats.every((s) => ticketRub(s) <= cap));
    }
    if (!pairs.length) {
      return {
        results,
        errors: [{
          error: `нет пар до ${Number.isFinite(cap) ? cap : '∞'}₽ (мест в схеме ${freeSeats}, available API мог быть больше)`,
        }],
      };
    }

    for (let i = 0; i < pairs.length; i++) {
      const contact = contacts[i % contacts.length];
      try {
        const r = await session.bookPair(pairs[i], contact);
        results.push(r);
        for (const id of r.seatIds) skipSeatIds.add(id);
      } catch (e) {
        errors.push({
          name: contact.name,
          email: contact.email,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
  } finally {
    await session.close();
  }
  return { results, errors };
}
