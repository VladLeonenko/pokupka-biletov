import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  handleSitemapXml,
  handleLlmsTxt,
  handleLlmsFullTxt,
  handleWellKnownLlms,
  handleServicesYml,
} from '../routes/sitemap.js';
import { siteBaseUrl, siteBrand } from '../siteConfig.js';
import { getSsrHtmlCache, setSsrHtmlCache } from '../lib/ssr-html-cache.js';
import { buildExtraHeadJsonLd } from '../lib/ssr-head-schema.js';
import {
  injectSsrIntoHtml,
  injectCrawlMirror,
  buildTicketEventSsrHtml,
  buildStaticLandingSsrHtml,
  buildEventsIndexSsrHtml,
  buildHomeSsrHtml,
  buildNotFoundSsrHtml,
  buildEventItemListSchema,
} from '../lib/ticket-ssr-html.js';
import {
  isReactSsrTicketsPath,
  renderReactTicketsSsr,
  injectReactTicketsSsrIntoHtml,
} from '../lib/ticket-react-ssr.js';
import { getIndexNowKey, indexNowKeyBody } from '../lib/search-indexing.js';
import {
  getRepertoirePublicContext,
  resolveRepertoireSlug,
} from '../services/repertoirePublicContext.js';
import ticketPool from '../ticketDb.js';
import { computeOffersSnapshot } from '../services/ticketPriceAlerts.js';
import { getPublicOffersForRepertoire } from '../services/getbiletOffersPublic.js';
import {
  resolveTicketSeo,
  hydrateManualTicketSeo,
  composeAutoTicketDescription,
  composeAutoTicketTitle,
} from '../lib/seo-ticket-meta-catalog.js';
import {
  resolveSitePageSeo,
  resolveEventsFilterSeo,
  lookupStaticLandingSeo,
} from '../lib/seo-site-meta-catalog.js';
import { resolveVenueLandingSeo } from '../lib/venue-landing-seo.js';
import { VENUE_LABELS } from '../lib/venue-labels.js';
import { canonicalizeVenueSlug } from '../utils/venueSlug.js';
import { ogImageMetaTags, pickShareImage, SITE_SHARE_IMAGE } from '../lib/ogShareMeta.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GONE_PUBLIC_PATHS = new Set([
  '/about',
  '/catalog',
  '/blog',
  '/portfolio',
  '/reviews',
  '/promotion',
  '/new-client',
  '/products',
  '/cases',
  '/ai-chat',
  '/tools',
]);

const AMBIGUOUS_TICKET_PATHS = new Set([
  '/ticket/event',
  '/ticket/meropriyatie',
]);

/** Служебные URL — не индексировать (корзина, ЛК, auth). */
const NOINDEX_PATH_PREFIXES = [
  '/admin',
  '/account',
  '/cart',
  '/wishlist',
  '/register',
  '/auth',
  '/login',
  '/orders',
  '/commercial-proposals',
  '/tools',
  '/ai-chat',
  '/404',
];

function normalizePublicPath(pathname) {
  const n = String(pathname || '').replace(/\/+$/, '');
  return n || '/';
}

function isNoindexPublicPath(pathname) {
  const n = normalizePublicPath(pathname);
  return NOINDEX_PATH_PREFIXES.some((prefix) => n === prefix || n.startsWith(`${prefix}/`));
}

function isKnownAppPath(pathname) {
  const n = normalizePublicPath(pathname);
  if (
    [
      '/',
      '/afisha',
      '/events',
      '/events/map',
      '/events/venues',
      '/search',
      '/cart',
      '/wishlist',
      '/contacts',
      '/returns',
      '/faq',
      '/politic',
      '/privacy',
      '/offer',
      '/cookies',
      '/requisites',
      '/404',
      '/case/bilet-vsem',
      '/charity',
      '/register',
      '/login',
      '/auth/login',
      '/admin/login',
      '/pages',
      '/seo',
      '/carousels',
      '/promotions',
      '/forms',
      '/funnels',
    ].includes(n)
  ) {
    return true;
  }
  return [
    '/account',
    '/orders/',
    '/ticket',
    '/events/',
    '/case/',
    '/admin',
    '/auth/',
    '/gift/',
    '/r/',
    '/commercial-proposals/',
    '/test/',
  ].some((prefix) => n.startsWith(prefix));
}

/** /404 и всё, что больше не страница приложения (старые CMS slug). */
function isNotFoundPublicPath(pathname) {
  const n = normalizePublicPath(pathname);
  if (n === '/404') return true;
  return !isKnownAppPath(n);
}

function looksLikeGetbiletId(value) {
  return /^[a-f0-9]{24}$/i.test(String(value || '').trim());
}

function findIndexHtml() {
  const candidates = [
    path.resolve(__dirname, '../../frontend/dist/index.html'),
    path.resolve(process.cwd(), 'frontend/dist/index.html'),
    path.resolve(process.cwd(), '../frontend/dist/index.html'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      if (process.env.NODE_ENV !== 'production') {
        console.log('[seoRenderer] Using index.html at:', p);
      }
      return p;
    }
  }
  console.error('[seoRenderer] index.html not found in:', candidates);
  return candidates[0];
}
const indexPath = findIndexHtml();

/** Каталоги dist (как в findIndexHtml) — не полагаемся только на indexPath при старте PM2. */
function getDistRootCandidates() {
  return [
    path.resolve(__dirname, '../../frontend/dist'),
    path.resolve(process.cwd(), 'frontend/dist'),
    path.resolve(process.cwd(), '../frontend/dist'),
  ];
}

/**
 * Отдать файл из корня dist (manifest, robots, sw). Пробуем несколько путей к dist.
 * @returns {boolean}
 */
function sendDistFile(res, relName, contentType, cacheControl) {
  for (const dist of getDistRootCandidates()) {
    const filePath = path.join(dist, relName);
    if (!fs.existsSync(filePath)) continue;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', cacheControl);
    res.sendFile(path.resolve(filePath));
    return true;
  }
  return false;
}

/** Мессенджеры/соцсети: им нужен только head, не 500KB React SSR. */
function isSocialPreviewBot(req) {
  const ua = String(req.headers['user-agent'] || '');
  // Не Googlebot/Yandex: им нужен полный HTML для индекса. Только превью-карточки.
  return /TelegramBot|Twitterbot|facebookexternalhit|Facebot|WhatsApp|Slackbot|Discordbot|LinkedInBot|vkShare|odklbot|SkypeUriPreview|Pinterest/i.test(
    ua,
  );
}

/**
 * Лёгкий HTML для превью ссылки (Telegram/WhatsApp/…).
 * Без React SSR и без огромного JSON-LD — иначе краулер часто не рисует карточку.
 * @param {string} metaTags
 */
function buildSocialPreviewHtml(metaTags) {
  const tags = String(metaTags || '').trim();
  const titleMatch = tags.match(/<title>([^<]*)<\/title>/i);
  const title = titleMatch ? titleMatch[1] : 'Билет Всем';
  const canonMatch = tags.match(/rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)
    || tags.match(/href=["']([^"']+)["'][^>]*rel=["']canonical["']/i);
  const href = canonMatch ? canonMatch[1] : '/';
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${tags}
</head>
<body>
<p>${title}</p>
<p><a href="${href}">Открыть на сайте</a></p>
</body>
</html>`;
}

/** Сначала charset и viewport, чтобы адаптивный preload видел ширину устройства. */
function injectSeoNearHeadStart(html, headInject) {
  if (!headInject) return html;
  const block = `\n${headInject}\n`;
  const viewport = /<meta\b[^>]*\bname=["']viewport["'][^>]*>/i;
  if (viewport.test(html)) {
    return html.replace(viewport, (tag) => tag + block);
  }
  if (/<meta\b[^>]*charset=/i.test(html)) {
    return html.replace(/(<meta\b[^>]*charset=[^>]*>)/i, `$1${block}`);
  }
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (m) => `${m}${block}`);
  }
  return html.replace('</head>', `${block}</head>`);
}

/**
 * Убирает дефолтные title/description/canonical/OG/Twitter/robots из шаблона index.html,
 * чтобы не было дублей при SSR (один <title>, один набор meta).
 * Multiline-safe: в dist/index.html meta часто с переносами атрибутов.
 */
function stripDefaultSeoFromHtml(html) {
  let out = String(html || '');
  out = out.replace(/<title>[^<]*<\/title>/i, '');
  // <meta ...> может быть многострочным — [^>] матчит \\n, однострочный regex раньше не снимал description.
  out = out.replace(/<meta\b[^>]*\bname\s*=\s*["']description["'][^>]*>/gi, '');
  out = out.replace(/<meta\b[^>]*\bname\s*=\s*["']keywords["'][^>]*>/gi, '');
  out = out.replace(/<meta\b[^>]*\bname\s*=\s*["']robots["'][^>]*>/gi, '');
  out = out.replace(/<link\b[^>]*\brel\s*=\s*["']canonical["'][^>]*>/gi, '');
  out = out.replace(/<meta\b[^>]*\bproperty\s*=\s*["']og:[^"']*["'][^>]*>/gi, '');
  out = out.replace(/<meta\b[^>]*\bname\s*=\s*["']twitter:[^"']*["'][^>]*>/gi, '');
  // Убираем дефолтный JSON-LD из shell — SSR инжектит актуальный graph.
  out = out.replace(/<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi, '');
  return out;
}

/**
 * @param {{ base: string; brand: string; canonical: string; title: string; description: string; ogType: string }} p
 */
function metaBlockForPage(p) {
  const { base, brand, canonical, title, description, ogType } = p;
  const ogImage = p.ogImage || SITE_SHARE_IMAGE;
  return `
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${canonical}" />
    <meta property="og:locale" content="ru_RU" />
    <meta property="og:type" content="${escapeHtml(ogType)}" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    ${ogImageMetaTags({ base, image: ogImage, alt: title, escapeHtml })}
    <meta property="og:site_name" content="${escapeHtml(brand)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />`;
}

/**
 * Встраиваем JSON-LD без ручной сериализации строк.
 * @param {Record<string, unknown> | null | undefined} payload
 */
function jsonLdScript(payload) {
  if (!payload || typeof payload !== 'object') return '';
  return `<script type="application/ld+json">${JSON.stringify(payload)}</script>`;
}

/**
 * Простые хлебные крошки для лучшего понимания структуры страниц.
 * @param {string} base
 * @param {Array<{ name: string; path: string }>} items
 */
function breadcrumbJsonLd(base, items) {
  if (!Array.isArray(items) || !items.length) return '';
  const itemListElement = items.map((item, idx) => ({
    '@type': 'ListItem',
    position: idx + 1,
    name: item.name,
    item: `${base}${item.path}`,
  }));
  return jsonLdScript({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement,
  });
}

/**
 * Нормализует URL картинки к абсолютному.
 * @param {string} base
 * @param {unknown} maybeUrl
 */
function toAbsUrl(base, maybeUrl) {
  const s = maybeUrl != null ? String(maybeUrl).trim() : '';
  if (!s) return '';
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  return `${base}${s.startsWith('/') ? '' : '/'}${s}`;
}

/** Те же url/f/w/q, что toWebpUrl на клиенте, иначе preload и <img> качают разные файлы. */
function coverLcpPreload(src) {
  const raw = src != null ? String(src).trim() : '';
  if (!raw) return '';
  if (/\.(avif|webp)(\?|#|$)/i.test(raw)) {
    return `<link data-bv-cover rel="preload" as="image" href="${raw.replace(/"/g, '')}" fetchpriority="high" />`;
  }
  const widths = [1280, 1600, 1920];
  const parts = widths.map((w) => {
    const params = new URLSearchParams();
    params.set('url', raw);
    params.set('f', 'webp');
    params.set('w', String(w));
    params.set('q', '75');
    return `/api/images/optimize?${params.toString()} ${w}w`;
  });
  return `<link data-bv-cover rel="preload" as="image" imagesrcset="${parts.join(', ')}" imagesizes="100vw" type="image/webp" fetchpriority="high" />`;
}

function normalizeSlugText(slug) {
  return decodeURIComponent(String(slug || ''))
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function faqPageJsonLd(faqItems) {
  if (!Array.isArray(faqItems) || !faqItems.length) return '';
  return jsonLdScript({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqItems.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  });
}

export async function seoRenderer(req, res, next) {
  // Старые неоднозначные ticket URL без ID репертуара не должны открывать пустую карточку.
  if ((req.method === 'GET' || req.method === 'HEAD') && AMBIGUOUS_TICKET_PATHS.has(req.path)) {
    return res.redirect(302, '/events');
  }

  // Дубль политики: один канон /privacy (иначе одинаковые title/description в Вебмастере).
  if (
    (req.method === 'GET' || req.method === 'HEAD') &&
    (req.path === '/politic' || req.path === '/politic/')
  ) {
    return res.redirect(301, '/privacy');
  }

  // Удалённые SEO-разделы: явно сообщаем роботам, что URL больше не существует.
  if (
    (req.method === 'GET' || req.method === 'HEAD') &&
    (GONE_PUBLIC_PATHS.has(req.path) ||
      req.path.startsWith('/blog/') ||
      req.path.startsWith('/products/') ||
      req.path.startsWith('/cases/') ||
      req.path.startsWith('/tools/'))
  ) {
    return res.status(410).type('text/plain; charset=utf-8').send('Gone');
  }

  // Статика из корня dist без express.static: иначе /robots.txt и /manifest.json не отдаются.
  if (req.method === 'GET') {
    if (req.path === '/robots.txt') {
      if (sendDistFile(res, 'robots.txt', 'text/plain; charset=utf-8', 'public, max-age=3600')) return;
      return res.status(404).type('text/plain').send('Not found');
    }
    if (req.path === '/manifest.json') {
      if (sendDistFile(res, 'manifest.json', 'application/manifest+json', 'public, max-age=3600')) return;
      return res.status(404).type('text/plain').send('Not found');
    }
    if (req.path === '/sw.js') {
      if (sendDistFile(res, 'sw.js', 'application/javascript; charset=utf-8', 'no-cache')) return;
      return res.status(404).type('text/plain').send('Not found');
    }
    if (req.path === '/favicon.ico') {
      if (sendDistFile(res, 'favicon.ico', 'image/x-icon', 'public, max-age=86400')) return;
      return res.status(404).type('text/plain').send('Not found');
    }
  }

  // IndexNow key file (fallback, если не смонтирован в sitemap router).
  if (req.method === 'GET' && req.path === `/${getIndexNowKey()}.txt`) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(indexNowKeyBody());
  }

  // Резерв: sitemap/feeds/llms — если запрос дошёл сюда (например, порядок middleware),
  // отдаём XML/MD/YML, а не HTML SPA (иначе краулеры видят «Загрузка...» вместо sitemap).
  if (req.method === 'GET') {
    if (req.path === '/sitemap.xml') return handleSitemapXml(req, res);
    if (req.path === '/llms.txt') return handleLlmsTxt(req, res);
    if (req.path === '/llms-full.txt') return handleLlmsFullTxt(req, res);
    if (req.path === '/feed/services.yml') return handleServicesYml(req, res);
    if (req.path === '/.well-known/llms.txt') return handleWellKnownLlms(req, res);
  }

  // Пропускаем статические файлы и API
  if (req.path.startsWith('/api/') ||
      req.path.startsWith('/legacy/') ||
      req.path.startsWith('/img/') ||
      req.path.startsWith('/css/') ||
      req.path.startsWith('/assets/') ||
      req.path.startsWith('/uploads/')) {
    return next();
  }

  // Не уводить /manifest.json в next() (ниже сработал бы общий 404) — обрабатывается блоком выше
  if (
    req.path !== '/manifest.json' &&
    req.path.match(/\.(jpg|jpeg|png|gif|webp|svg|ico|css|js|woff|woff2|ttf|eot|pdf|zip|json|xml|yml|bin)$/i)
  ) {
    return next();
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return next();
  }

  let currentPath = indexPath;
  if (!fs.existsSync(currentPath)) {
    currentPath = findIndexHtml();
    if (!fs.existsSync(currentPath)) {
      console.error('[SSR] index.html not found. Tried:', currentPath);
      return res.status(404).send('Not found');
    }
  }

  try {
    const pathOnly = req.path;
    const query = req.query || {};
    const allowCache = !Object.keys(query).length;
    const socialBot = isSocialPreviewBot(req);

    const hardNotFound = isNotFoundPublicPath(pathOnly);

    // Полный SSR-кэш — только людям. Ботам всегда лёгкий документ с OG в начале.
    if (allowCache && !socialBot) {
      const cached = getSsrHtmlCache(pathOnly);
      if (cached) {
        res.status(hardNotFound ? 404 : 200);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding, User-Agent');
        res.setHeader('Cache-Control', hardNotFound ? 'no-store' : 'public, max-age=60, must-revalidate');
        res.setHeader('X-BV-SSR-Cache', 'HIT');
        return res.send(cached);
      }
    }

    let html = fs.readFileSync(currentPath, 'utf-8');
    const entryPath = normalizePublicPath(pathOnly);
    const catalog = ['/events', '/search'].includes(entryPath) ||
      /^\/events\/genre\/(teatr|koncert|sport)$/.test(entryPath);
    html = html.replace(/<!--catalog-start:(.*?):catalog-end-->/g, catalog ? '$1' : '');
    const seoCtx = await generateSeoTags(pathOnly);
    if (seoCtx && typeof seoCtx === 'object' && seoCtx.redirect) {
      const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.redirect(301, `${seoCtx.redirect}${qs}`);
    }
    let seoTags = typeof seoCtx === 'string' ? seoCtx : seoCtx?.metaTags || '';
    const ssrMeta = typeof seoCtx === 'object' && seoCtx ? seoCtx : null;
    const base = siteBaseUrl();

    // Query-параметры: canonical без query уже в meta; для индекса — noindex,follow.
    if (!allowCache) {
      if (!/name=["']robots["']/i.test(seoTags)) {
        seoTags += `\n    <meta name="robots" content="noindex, follow" />`;
      }
      res.setHeader('X-Robots-Tag', 'noindex, follow');
    }

    // Корзина / ЛК / auth — noindex даже без query (CSR noindex бот не видит).
    // /404 уже получает нормальный title из generateSeoTags — не затирать «Служебная».
    if (isNoindexPublicPath(pathOnly)) {
      const baseUrl = siteBaseUrl();
      const canonPath = normalizePublicPath(pathOnly);
      const canonical = `${baseUrl}${canonPath === '/' ? '/' : canonPath}`;
      if (!seoTags) {
        seoTags = `
    <title>Служебная страница</title>
    <meta name="description" content="Служебная страница сервиса билетов. Не для индексации." />
    <link rel="canonical" href="${canonical}" />
    <meta name="robots" content="noindex, nofollow" />`;
      } else if (!/name=["']robots["']/i.test(seoTags)) {
        seoTags += `\n    <meta name="robots" content="noindex, nofollow" />`;
      }
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }

    if (socialBot) {
      const slim = buildSocialPreviewHtml(seoTags);
      res.status(200);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Vary', 'Accept-Encoding, User-Agent');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.setHeader('X-BV-SSR-Cache', 'SOCIAL');
      return res.send(slim);
    }

    const ssrFragment = await generateSsrContent(pathOnly, ssrMeta);
    const extraLd = buildExtraHeadJsonLd({
      pathOnly,
      origin: base,
      metaTagsHtml: seoTags,
    });

    // Всегда strip shell SEO: иначе дубли title/OG/JSON-LD с index.html.
    html = stripDefaultSeoFromHtml(html);
    const headInject = `${seoTags || ''}${extraLd || ''}`;
    html = injectSeoNearHeadStart(html, headInject);

    // Batch B: React SSR + hydrate for / and /ticket/* (mutual exclusion vs string #root shell).
    let usedReactSsr = false;
    if (isReactSsrTicketsPath(pathOnly)) {
      try {
        const session = typeof query.eventDateTime === 'string' ? query.eventDateTime.trim() : '';
        const querySeed = await buildReactTicketsQuerySeed(pathOnly, ssrMeta, session);
        const kind = pathOnly === '/' || pathOnly === '' ? 'home' : 'ticket';
        const reactResult = await renderReactTicketsSsr({
          url: kind === 'ticket' && session ? pathOnly + '?eventDateTime=' + encodeURIComponent(session) : pathOnly,
          kind,
          querySeed,
          baseUrl: base,
        });
        if (reactResult?.html) {
          if (typeof reactResult.coverPreload === 'string') {
            const fallbackLink = /<link data-bv-cover\b[^>]*>/i;
            html = fallbackLink.test(html)
              ? html.replace(fallbackLink, () => reactResult.coverPreload)
              : html.replace(/<\/head>/i, () => reactResult.coverPreload + '</head>');
          }
          html = injectReactTicketsSsrIntoHtml(html, reactResult, { kind });
          // NO crawl mirror on React-SSR paths: #bv-ssr-crawl was visible above #root and
          // removed on rAF → CLS ~1.45 (killed Perf despite FCP/LCP wins).
          usedReactSsr = true;
          console.log('[SSR] ✓ React', pathOnly);
        }
      } catch (e) {
        console.error('[SSR] React path failed, fallback string:', pathOnly, e?.message || e);
      }
    }
    if (!usedReactSsr) {
      html = injectSsrIntoHtml(html, ssrFragment);
      // Catalog and search keep the complete server content in #root.
      if (!catalog) {
        html = injectCrawlMirror(html, ssrFragment);
      }
      console.log('[SSR] ✓', pathOnly, ssrFragment ? '+ content' : '');
    }

    res.status(hardNotFound ? 404 : 200);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader(
      'Cache-Control',
      hardNotFound || !allowCache ? 'no-store' : 'public, max-age=60, must-revalidate',
    );
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('X-BV-SSR-Cache', allowCache && !hardNotFound ? 'MISS' : 'BYPASS');
    if (allowCache && !hardNotFound) setSsrHtmlCache(pathOnly, html);

    res.send(html);
  } catch (err) {
    console.error('[SSR] Error:', err);
    next(err);
  }
}

/**
 * @returns {Promise<{ metaTags: string; ssr?: Record<string, unknown> | null }>}
 */
async function generateSeoTags(url) {
  /** @type {{ metaTags: string; ssr?: Record<string, unknown> | null }} */
  let out = { metaTags: '', ssr: null };

  try {
    const base = siteBaseUrl();
    const brand = siteBrand();

    // 404 — отдельный noindex-лендинг в стиле сайта (не «Служебная страница»).
    if (isNotFoundPublicPath(url)) {
      const canonical = `${base}/404`;
      const title = 'Страница не найдена';
      const description =
        'Такой страницы нет. Откройте афишу или поиск мероприятий — билеты на концерты, театр и спорт.';
      out.metaTags = `${metaBlockForPage({ base, brand, canonical, title, description, ogType: 'website' })}
    <meta name="robots" content="noindex, nofollow" />`;
      out.ssr = { kind: 'notfound', title, description, path: '/404' };
      return out;
    }

    // Поиск мероприятий
    if (url === '/events' || url === '/events/') {
      const canonical = `${base}/events`;
      const landingSeo = lookupStaticLandingSeo('/events');
      const title = landingSeo?.title || 'Афиша мероприятий — билеты, места онлайн';
      const description =
        landingSeo?.description ||
        'Актуальные концерты, театр и спорт: выбор мест на схеме зала и покупка билетов онлайн.';
      const events = await fetchPublishedEventsForSsr(24);
      const collectionJson = jsonLdScript({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: title,
        description,
        url: canonical,
        inLanguage: 'ru-RU',
        isPartOf: `${base}/`,
      });
      const itemListJson = jsonLdScript(
        buildEventItemListSchema(base, events, { name: title, url: canonical }),
      );
      const faqJson = faqPageJsonLd([
        {
          q: 'Как купить билет на мероприятие?',
          a: 'Откройте карточку события, выберите сеанс и места, затем оплатите заказ онлайн. Электронный билет придет после подтверждения оплаты.',
        },
        {
          q: 'Можно ли вернуть билет?',
          a: 'Да, возврат оформляется по правилам мероприятия и действующему законодательству. Подробные условия указаны на странице возврата.',
        },
        {
          q: 'Как найти мероприятия по жанру и площадке?',
          a: 'Используйте фильтры жанра и площадки на странице афиши, а также поисковую строку по названию события.',
        },
      ]);
      out.metaTags = `${metaBlockForPage({ base, brand, canonical, title, description, ogType: 'website' })}
    ${breadcrumbJsonLd(base, [{ name: 'Главная', path: '/' }, { name: 'Афиша', path: '/events' }])}
    ${collectionJson}
    ${itemListJson}
    ${faqJson}`;
      out.ssr = {
        kind: 'events-index',
        title,
        description,
        events,
        h1: landingSeo?.h1 || title,
      };
    }

    // Альтернативный путь главной (афиша)
    else if (url === '/afisha' || url === '/afisha/') {
      const canonical = `${base}/afisha`;
      const landingSeo = lookupStaticLandingSeo('/afisha');
      const title = landingSeo?.title || 'Афиша — билеты на мероприятия';
      const description =
        landingSeo?.description ||
        'Календарь событий, поиск по площадкам и жанрам. Покупка билетов онлайн.';
      const h1 = landingSeo?.h1 || 'Афиша мероприятий';
      out.metaTags = `${metaBlockForPage({ base, brand, canonical, title, description, ogType: 'website' })}
    ${breadcrumbJsonLd(base, [{ name: 'Главная', path: '/' }, { name: 'Афиша', path: '/afisha' }])}
    ${faqPageJsonLd([
      {
        q: 'Где смотреть актуальную афишу?',
        a: 'Актуальная афиша доступна на странице /events и обновляется по данным билетной системы.',
      },
      {
        q: 'Какие жанры доступны?',
        a: 'В каталоге доступны театр, концерты, комедия, события для детей и спортивные мероприятия.',
      },
    ])}`;
      out.ssr = { kind: 'landing', title, description, path: '/afisha', h1 };
    }

    // SEO-лендинги по городам / жанрам / площадкам.
    else if (url.startsWith('/events/city/') || url.startsWith('/events/genre/') || url.startsWith('/events/venue/')) {
      const kind = url.startsWith('/events/city/')
        ? 'city'
        : url.startsWith('/events/genre/')
          ? 'genre'
          : 'venue';
      const prefix = `/events/${kind}/`;
      const rawSlug = url.replace(prefix, '').replace(/\/$/, '').split('?')[0];
      const slug = normalizeSlugText(rawSlug);
      let filterSeo = resolveEventsFilterSeo(kind, rawSlug);

      // Venue: min price + события + отзывы + og:image для SSR.
      let venueEvents = [];
      let venueOgImage = null;
      let venueReviewsLd = null;
      if (kind === 'venue' && filterSeo) {
        const canon = canonicalizeVenueSlug(rawSlug);
        const venueLabel =
          filterSeo.h1 || VENUE_LABELS[canon] || VENUE_LABELS[rawSlug] || filterSeo.h1;
        try {
          const enriched = await enrichVenueLandingSsr(venueLabel);
          venueEvents = enriched.events || [];
          venueOgImage = enriched.posterUrl || null;
          venueReviewsLd = enriched.reviewsSchema || null;
          filterSeo =
            resolveVenueLandingSeo(rawSlug, {
              minPrice: enriched.minPrice,
              eventCount: enriched.eventCount,
              topShows: enriched.topShows,
              label: venueLabel,
              address: enriched.address || filterSeo.address,
            }) || filterSeo;
        } catch (err) {
          console.warn('[SSR] venue enrich:', err?.message || err);
        }
      }

      if (slug && filterSeo) {
        const path = `${prefix}${encodeURIComponent(
          kind === 'venue' ? canonicalizeVenueSlug(rawSlug) || slug : slug,
        ).replace(/%20/g, '-')}`;
        const canonical = `${base}${path}`;
        const { title, description, h1 } = filterSeo;
        const crumbName = h1 || title;
        const faqItems =
          Array.isArray(filterSeo.faq) && filterSeo.faq.length
            ? filterSeo.faq
            : [
                {
                  q: 'Как купить билет на событие из подборки?',
                  a: 'Откройте карточку мероприятия, выберите места на схеме зала и оплатите онлайн — электронный билет придёт после оплаты.',
                },
                {
                  q: 'Где смотреть дату, площадку и цены?',
                  a: 'Дата, площадка и цены указаны в карточке события; места выбираются на интерактивной схеме зала.',
                },
              ];
        const crumbs =
          kind === 'venue'
            ? [
                { name: 'Главная', path: '/' },
                { name: 'Площадки', path: '/events/venues' },
                { name: crumbName, path },
              ]
            : [
                { name: 'Главная', path: '/' },
                { name: 'Афиша', path: '/events' },
                { name: crumbName, path },
              ];
        const keywordsMeta = filterSeo.keywords
          ? `\n    <meta name="keywords" content="${escapeHtml(filterSeo.keywords)}" />`
          : '';
        const placeLd =
          kind === 'venue'
            ? jsonLdScript({
                '@context': 'https://schema.org',
                '@type': 'Place',
                name: h1,
                ...(filterSeo.address
                  ? { address: { '@type': 'PostalAddress', streetAddress: filterSeo.address } }
                  : {}),
                url: canonical,
                ...(venueReviewsLd || {}),
              })
            : '';
        out.metaTags = `${metaBlockForPage({
          base,
          brand,
          canonical,
          title,
          description,
          ogType: 'website',
          ogImage: venueOgImage,
        })}${keywordsMeta}
    ${breadcrumbJsonLd(base, crumbs)}
    ${faqPageJsonLd(faqItems)}
    ${placeLd}`;
        out.ssr = {
          kind: 'landing',
          title,
          description,
          path,
          h1,
          about: filterSeo.about || '',
          address: filterSeo.address || '',
          city: filterSeo.city || '',
          metro: filterSeo.metro || '',
          faq: faqItems,
          events: kind === 'venue' ? venueEvents : undefined,
        };
      }
    }

    // Страница билетов / бронирования
    else if (url.startsWith('/ticket/')) {
      const m = url.match(/^\/ticket\/([^/?#]+)(?:\/([^/?#]+))?/);
      if (m) {
        const firstSeg = decodeURIComponent(m[1]).trim();
        const secondSeg = m[2] ? decodeURIComponent(m[2]).trim() : '';
        const repId = looksLikeGetbiletId(firstSeg) ? firstSeg : '';
        const routeSlug = repId ? secondSeg : firstSeg;
        const ctxKey = repId || routeSlug;
        const ctx = ctxKey ? await getRepertoireContext(ctxKey) : null;
        const repertoireId = ctx?.repertoireId || repId || '';
        const publicSlug = String((ctx && ctx.publicSlug) || '').trim().toLowerCase();
        if (publicSlug && /^[a-z0-9][a-z0-9-]*$/.test(publicSlug)) {
          const canon = `/ticket/${publicSlug}`;
          const here = url.replace(/\/+$/, '') || url;
          if (here !== canon) {
            return { redirect: canon, metaTags: '', ssr: null };
          }
        }
        const minPrice = repertoireId ? await getCachedMinPrice(repertoireId) : null;
        const venueFromCtx = (ctx && ctx.venueLabel) || null;
        const beginFromCtx = (ctx && ctx.beginDateTime) || null;
        const seoOpts = {
          minPrice,
          venueLabel: venueFromCtx,
          beginDateTime: beginFromCtx,
        };
        const catalogSeo =
          resolveTicketSeo(routeSlug || repertoireId, seoOpts) ||
          resolveTicketSeo(repertoireId, seoOpts) ||
          resolveTicketSeo(firstSeg, seoOpts);
        /** DB seo_*_manual: плейсхолдеры {{when}}/{{price}} → live;
         *  stale hardcoded дата/цена отбрасывается (иначе «20 ноября» на декабрьском сеансе). */
        const dbSeoRaw = repertoireId ? await loadEventSeoManual(repertoireId) : null;
        const beginDateTime = beginFromCtx || catalogSeo?.facts?.beginDateTime || null;
        const venueLabel =
          venueFromCtx || catalogSeo?.facts?.venue || null;
        const hydrateOpts = {
          minPrice,
          venueLabel,
          beginDateTime,
          defaults: catalogSeo?.facts
            ? { venue: catalogSeo.facts.venue, beginDateTime: catalogSeo.facts.beginDateTime }
            : undefined,
        };
        const dbSeo = hydrateManualTicketSeo(dbSeoRaw, hydrateOpts);
        const catalogWins = Boolean(catalogSeo?.preferOverDb);
        const venueAddress = (ctx && ctx.venueAddress) || null;
        const canonicalPath = publicSlug
          ? `/ticket/${publicSlug}`
          : routeSlug
            ? `/ticket/${encodeURIComponent(routeSlug)}`
            : repId
              ? `/ticket/${encodeURIComponent(repId)}`
              : '/events';
        const canonical = `${base}${canonicalPath}`;
        const displayTitle =
          (ctx && ctx.title) || catalogSeo?.h1 || dbSeo?.h1 || 'Мероприятие';
        const genreLabel = (ctx && (ctx.genreLabel || ctx.categoryLabel)) || null;
        // Priority: ads catalog (preferOverDb) → hydrated DB → static TICKET_SEO → auto(live)
        const title =
          (catalogWins ? catalogSeo?.title : null) ||
          dbSeo?.title ||
          catalogSeo?.title ||
          composeAutoTicketTitle({
            displayTitle: (ctx && ctx.title) || displayTitle,
            minPrice,
            venueLabel,
            beginDateTime,
            genreLabel,
          });
        const h1 = (
          (catalogWins ? catalogSeo?.h1 : null) ||
          dbSeo?.h1 ||
          catalogSeo?.h1 ||
          displayTitle
        ).slice(0, 80);
        const lead =
          (ctx && (ctx.heroLead || ctx.descriptionSnippet) && String(ctx.heroLead || ctx.descriptionSnippet).trim()) ||
          '';
        const description = (
          (catalogWins ? catalogSeo?.description : null) ||
          dbSeo?.description ||
          catalogSeo?.description ||
          composeAutoTicketDescription({
            displayTitle: (ctx && ctx.title) || displayTitle,
            minPrice,
            venueLabel,
            beginDateTime,
            lead,
            genreLabel,
          })
        ).slice(0, 160);
        const keywordsSrc =
          (catalogWins ? catalogSeo?.keywords : null) ||
          dbSeo?.keywords ||
          catalogSeo?.keywords ||
          '';
        const keywordsMeta = keywordsSrc
          ? `\n    <meta name="keywords" content="${escapeHtml(keywordsSrc)}" />`
          : '';
        const heroSrc = (ctx && (ctx.bannerUrl || ctx.posterUrl)) || '';
        const pageImage = toAbsUrl(base, heroSrc);
        const shareImage = pickShareImage(ctx);
        const ogLine = ogImageMetaTags({
          base,
          image: shareImage,
          alt: displayTitle,
          escapeHtml,
        });
        const lcpPreload = coverLcpPreload(heroSrc);
        const locationJson =
          venueLabel || venueAddress
            ? {
                '@type': 'Place',
                name: venueLabel || undefined,
                address: venueAddress
                  ? { '@type': 'PostalAddress', streetAddress: venueAddress }
                  : venueLabel
                    ? { '@type': 'PostalAddress', name: venueLabel }
                    : undefined,
              }
            : undefined;
        const offersJson =
          minPrice != null
            ? {
                '@type': 'AggregateOffer',
                priceCurrency: 'RUB',
                lowPrice: Math.round(minPrice),
                availability: 'https://schema.org/InStock',
                url: canonical,
              }
            : {
                '@type': 'Offer',
                url: canonical,
                availability: 'https://schema.org/InStock',
                priceCurrency: 'RUB',
              };
        const eventJson = ctx && ctx.title
          ? jsonLdScript({
              '@context': 'https://schema.org',
              '@type': 'Event',
              name: displayTitle,
              url: canonical,
              ...(pageImage ? { image: pageImage } : {}),
              description: description.slice(0, 500),
              ...(beginDateTime ? { startDate: beginDateTime } : {}),
              organizer: { '@type': 'Organization', name: brand, url: base },
              ...(locationJson ? { location: locationJson } : {}),
              offers: offersJson,
              eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
              eventStatus: 'https://schema.org/EventScheduled',
            })
          : '';
        const breadcrumb = breadcrumbJsonLd(base, [
          { name: 'Главная', path: '/' },
          { name: 'Афиша', path: '/events' },
          { name: displayTitle, path: canonicalPath },
        ]);
        const faqItems = [
          {
            q: 'Как купить билет на это мероприятие?',
            a: 'Выберите места на схеме зала и завершите оплату. Электронный билет будет доступен после подтверждения платежа.',
          },
          {
            q: 'Можно ли вернуть билет на это событие?',
            a: 'Возврат зависит от условий организатора и правил площадки. Подробности смотрите в разделе возврата билетов.',
          },
        ];
        const related = await fetchRelatedEventsForSsr(repertoireId, 6);
        const sections = Array.isArray(ctx?.descriptionSections) ? ctx.descriptionSections : [];
        out.metaTags = `
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />${keywordsMeta}
    <link rel="canonical" href="${canonical}" />
    ${lcpPreload}
    <meta property="og:locale" content="ru_RU" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${canonical}" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    ${ogLine}
    <meta property="og:site_name" content="${escapeHtml(brand)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    ${breadcrumb}
    ${eventJson}
    ${faqPageJsonLd(faqItems)}`;
        out.ssr = {
          kind: 'ticket',
          title: displayTitle,
          h1,
          description,
          venueLabel,
          venueAddress,
          beginDateTime,
          minPrice,
          canonicalPath,
          posterUrl: pageImage || null,
          sections,
          related,
          faq: faqItems,
        };
      }
    }

    // Остальные приоритетные статические страницы + CMS.
    else {
      const normalized = url.replace(/\/+$/, '') || '/';
      const staticSeo = resolveSitePageSeo(normalized) || lookupStaticLandingSeo(normalized);
      if (staticSeo) {
        const canonical = normalized === '/' ? `${base}/` : `${base}${normalized}`;
        const events =
          normalized === '/' || normalized === '/events' || normalized === '/afisha'
            ? await fetchPublishedEventsForSsr(16)
            : [];
        const itemListJson = events.length
          ? jsonLdScript(
              buildEventItemListSchema(base, events, {
                name: staticSeo.title,
                url: canonical,
              }),
            )
          : '';
        const breadcrumb =
          normalized === '/'
            ? breadcrumbJsonLd(base, [{ name: 'Главная', path: '/' }])
            : breadcrumbJsonLd(base, [
                { name: 'Главная', path: '/' },
                { name: staticSeo.h1 || staticSeo.title, path: normalized },
              ]);
        out.metaTags = metaBlockForPage({
          base,
          brand,
          canonical,
          title: staticSeo.title,
          description: staticSeo.description,
          ogType: 'website',
        });
        // Home LCP: same cover as buildHomeSsrHtml / FEATURED_HERO_IMAGE_URL
        if (normalized === '/') {
          const homeCover = '/uploads/images/bolshoi-novogodniy-balet-chaykovskogo-banner-v2.jpg';
          out.metaTags += `\n    ${coverLcpPreload(homeCover)}`;
        }
        out.metaTags += `\n    ${breadcrumb}\n    ${itemListJson}`;
        if (normalized === '/case/bilet-vsem') {
          out.metaTags += `\n    ${jsonLdScript({
            '@context': 'https://schema.org',
            '@type': 'Article',
            name: staticSeo.h1 || staticSeo.title,
            headline: staticSeo.h1 || staticSeo.title,
            description: staticSeo.description,
            url: canonical,
            author: { '@type': 'Organization', name: brand, url: base },
            publisher: { '@type': 'Organization', name: brand, url: base },
            mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
          })}`;
        }
        out.ssr =
          normalized === '/'
            ? {
                kind: 'home',
                title: staticSeo.title,
                description: staticSeo.description,
                events,
                h1: staticSeo.h1,
              }
            : {
                kind: 'landing',
                title: staticSeo.title,
                description: staticSeo.description,
                path: normalized,
                h1: staticSeo.h1 || staticSeo.title,
                events,
              };
      }
    }
  } catch (err) {
    console.error('[SSR] Error generating tags:', err.message);
  }

  return out;
}

async function generateSsrContent(url, seoCtx) {
  const ssr = seoCtx?.ssr;
  if (!ssr) {
    if (url === '/events' || url === '/events/') {
      const events = await fetchPublishedEventsForSsr(24);
      return buildEventsIndexSsrHtml({ events });
    }
    if (isNotFoundPublicPath(url)) {
      return buildNotFoundSsrHtml({ brand: siteBrand() });
    }
    return '';
  }
  if (ssr.kind === 'notfound') return buildNotFoundSsrHtml({ brand: siteBrand() });
  if (ssr.kind === 'ticket') return buildTicketEventSsrHtml(ssr);
  if (ssr.kind === 'events-index') return buildEventsIndexSsrHtml({ events: ssr.events || [] });
  if (ssr.kind === 'home') return buildHomeSsrHtml({ events: ssr.events || [] });
  if (ssr.kind === 'landing') return buildStaticLandingSsrHtml(ssr);
  return '';
}

/** @returns {Promise<{ title?: string, description?: string, keywords?: string, h1?: string, h2?: string } | null>} */
async function loadEventSeoManual(repertoireId) {
  const rid = String(repertoireId || '').trim();
  if (!rid) return null;
  try {
    const r = await ticketPool.query(
      `SELECT seo_title_manual, seo_description_manual, seo_keywords_manual, seo_h1_manual, seo_h2_manual
       FROM getbilet_events WHERE getbilet_external_id = $1`,
      [rid],
    );
    const row = r.rows[0];
    if (!row) return null;
    const title = row.seo_title_manual && String(row.seo_title_manual).trim();
    const description = row.seo_description_manual && String(row.seo_description_manual).trim();
    const keywords = row.seo_keywords_manual && String(row.seo_keywords_manual).trim();
    const h1 = row.seo_h1_manual && String(row.seo_h1_manual).trim();
    const h2 = row.seo_h2_manual && String(row.seo_h2_manual).trim();
    if (!title && !description && !h1) return null;
    return {
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...(keywords ? { keywords } : {}),
      ...(h1 ? { h1 } : {}),
      ...(h2 ? { h2 } : {}),
    };
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === '42703') return null;
    throw e;
  }
}

/** Только DB-кэш офферов — без внешнего API в hot path SSR. Цены как на витрине (наценка + свои места). */
async function getCachedMinPrice(repertoireId) {
  try {
    const { payload } = await getPublicOffersForRepertoire(repertoireId, { cacheOnly: true });
    // Прошедшие сеансы из кэша дают фейковый «от» (напр. 12325 после 20.11).
    const snap = computeOffersSnapshot(payload, { futureOnly: true, requireSeats: true });
    return snap.minPrice;
  } catch {
    return null;
  }
}

/**
 * События площадки + мин. цена + отзывы + постер (SSR meta/JSON-LD).
 * @param {string} venueLabel
 */
async function enrichVenueLandingSsr(venueLabel) {
  const label = String(venueLabel || '').trim();
  const empty = {
    events: [],
    minPrice: null,
    eventCount: 0,
    topShows: [],
    posterUrl: '',
    address: '',
    reviewScore: null,
    reviewCount: 0,
    reviewSamples: [],
  };
  if (!label) return empty;
  const venueLike = `%${label.replace(/[%_]/g, '')}%`;
  let rows = [];
  try {
    const r = await ticketPool.query(
      `SELECT getbilet_external_id::text AS id,
              NULLIF(btrim(public_slug), '') AS public_slug,
              COALESCE(NULLIF(TRIM(title_manual), ''), getbilet_external_id::text) AS title,
              NULLIF(TRIM(venue_manual), '') AS venue_label,
              NULLIF(TRIM(venue_address_manual), '') AS venue_address,
              COALESCE(
                NULLIF(TRIM(poster_url_manual), ''),
                NULLIF(TRIM(poster_url_web), '')
              ) AS poster_url
       FROM getbilet_events
       WHERE is_published = TRUE
         AND (
           venue_manual ILIKE $1
           OR venue_manual ILIKE $2
         )
       ORDER BY updated_at DESC
       LIMIT 12`,
      [label, venueLike],
    );
    rows = r.rows || [];
  } catch (err) {
    // poster_url_manual / venue_address_manual могут отсутствовать на старых схемах
    try {
      const r2 = await ticketPool.query(
        `SELECT getbilet_external_id::text AS id,
                COALESCE(NULLIF(TRIM(title_manual), ''), getbilet_external_id::text) AS title,
                NULLIF(TRIM(venue_manual), '') AS venue_label
         FROM getbilet_events
         WHERE is_published = TRUE
           AND (venue_manual ILIKE $1 OR venue_manual ILIKE $2)
         ORDER BY updated_at DESC
         LIMIT 12`,
        [label, venueLike],
      );
      rows = r2.rows || [];
    } catch (err2) {
      console.warn('[SSR] venue events:', err2.message);
      return empty;
    }
  }

  const events = rows.map((row) => ({
    id: row.id,
    title: row.title,
    venueLabel: row.venue_label || label,
    path: `/ticket/${encodeURIComponent(row.public_slug || row.id)}`,
  }));

  let minPrice = null;
  const sampleIds = rows.slice(0, 8).map((row) => row.id);
  for (const id of sampleIds) {
    const p = await getCachedMinPrice(id);
    if (p != null && Number.isFinite(Number(p)) && Number(p) > 0) {
      const n = Math.round(Number(p));
      if (minPrice == null || n < minPrice) minPrice = n;
    }
  }

  let reviewScore = null;
  let reviewCount = 0;
  let reviewSamples = [];
  try {
    const agg = await ticketPool.query(
      `SELECT COUNT(*)::int AS n, AVG(r.stars * 2.0)::numeric(3,1) AS score
       FROM event_reviews r
       INNER JOIN getbilet_events e ON e.getbilet_external_id = r.repertoire_external_id
       WHERE r.is_published = TRUE
         AND (e.venue_manual ILIKE $1 OR e.venue_manual ILIKE $2)`,
      [label, venueLike],
    );
    reviewCount = Number(agg.rows[0]?.n) || 0;
    if (reviewCount > 0 && agg.rows[0]?.score != null) reviewScore = Number(agg.rows[0].score);
    const rr = await ticketPool.query(
      `SELECT r.author, r.stars, r.body
       FROM event_reviews r
       INNER JOIN getbilet_events e ON e.getbilet_external_id = r.repertoire_external_id
       WHERE r.is_published = TRUE
         AND (e.venue_manual ILIKE $1 OR e.venue_manual ILIKE $2)
       ORDER BY r.reviewed_on DESC NULLS LAST, r.created_at DESC
       LIMIT 5`,
      [label, venueLike],
    );
    reviewSamples = (rr.rows || []).map((row) => ({
      author: row.author,
      stars: row.stars,
      body: String(row.body || '').slice(0, 280),
    }));
  } catch {
    /* no reviews table */
  }

  const topShows = [];
  const seenTitles = new Set();
  for (const row of rows) {
    const t = String(row.title || '').trim();
    if (!t || seenTitles.has(t)) continue;
    seenTitles.add(t);
    topShows.push(t);
    if (topShows.length >= 3) break;
  }

  /** Поля для spread в Place JSON-LD (не полный документ). */
  let reviewsSchema = null;
  if (reviewScore != null && reviewCount > 0) {
    reviewsSchema = {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: reviewScore,
        bestRating: 10,
        worstRating: 0,
        ratingCount: reviewCount,
      },
      review: reviewSamples.map((rv) => ({
        '@type': 'Review',
        reviewRating: { '@type': 'Rating', ratingValue: rv.stars, bestRating: 5 },
        author: { '@type': 'Person', name: rv.author },
        reviewBody: rv.body,
      })),
    };
  }

  return {
    events,
    minPrice,
    eventCount: rows.length,
    topShows,
    posterUrl: rows.find((row) => row.poster_url)?.poster_url || '',
    address: rows.find((row) => row.venue_address)?.venue_address || '',
    reviewScore,
    reviewCount,
    reviewSamples,
    reviewsSchema,
  };
}

async function fetchPublishedEventsForSsr(limit = 20) {
  try {
    const r = await ticketPool.query(
      `SELECT getbilet_external_id::text AS id,
              NULLIF(btrim(public_slug), '') AS public_slug,
              COALESCE(NULLIF(TRIM(title_manual), ''), getbilet_external_id::text) AS title,
              NULLIF(TRIM(venue_manual), '') AS venue_label
       FROM getbilet_events
       WHERE is_published = TRUE
       ORDER BY updated_at DESC
       LIMIT $1`,
      [limit],
    );
    return r.rows.map((row) => ({
      id: row.id,
      title: row.title,
      venueLabel: row.venue_label,
      path: `/ticket/${encodeURIComponent(row.public_slug || row.id)}`,
    }));
  } catch (err) {
    console.warn('[SSR] published events:', err.message);
    return [];
  }
}

async function fetchRelatedEventsForSsr(excludeId, limit = 6) {
  const all = await fetchPublishedEventsForSsr(limit + 8);
  const ex = String(excludeId || '');
  return all.filter((e) => e.id !== ex).slice(0, limit);
}

/** Seed React Query for Batch B hydrate (same keys as frontend). */
async function buildReactTicketsQuerySeed(pathOnly, ssrMeta, session = '') {
  const seed = {};
  const apiBase = process.env.API_INTERNAL_URL || 'http://127.0.0.1:3000';
  const cityId = process.env.VITE_GETBILET_CITY_ID || process.env.GETBILET_CITY_ID || '1';

  if (pathOnly === '/' || pathOnly === '') {
    try {
      const [homeRes, vitRes] = await Promise.all([
        fetch(`${apiBase}/api/bilet/home`, { headers: { Accept: 'application/json' } }),
        fetch(`${apiBase}/api/public/tickets-vitrine`, { headers: { Accept: 'application/json' } }),
      ]);
      if (homeRes.ok) {
        seed.home = { cityId: String(cityId), data: await homeRes.json() };
      }
      if (vitRes.ok) {
        seed.vitrine = await vitRes.json();
      }
    } catch (e) {
      console.warn('[SSR] react seed home:', e?.message || e);
    }
    return seed;
  }

  if (!pathOnly.startsWith('/ticket/')) return seed;

  const m = pathOnly.match(/^\/ticket\/([^/?#]+)/);
  const firstSeg = m ? decodeURIComponent(m[1]).trim() : '';
  if (!firstSeg) return seed;

  const ssr = ssrMeta?.ssr;
  let repertoireId = '';
  let slug = firstSeg;

  if (looksLikeGetbiletId(firstSeg)) {
    repertoireId = firstSeg;
    slug = '';
  } else {
    try {
      const res = await fetch(`${apiBase}/api/bilet/resolve-slug/${encodeURIComponent(firstSeg)}`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = await res.json();
        seed.resolveSlug = { slug: firstSeg, data };
        repertoireId = data?.repertoireId || '';
      }
    } catch (e) {
      console.warn('[SSR] react seed resolve:', e?.message || e);
    }
  }

  if (!repertoireId && ssr?.kind === 'ticket') {
    // fallback from meta ctx if resolve failed
    const ctx = await getRepertoireContext(firstSeg);
    repertoireId = ctx?.repertoireId || '';
    if (repertoireId && slug) {
      seed.resolveSlug = {
        slug,
        data: {
          repertoireId,
          title: ctx?.title || ssr.title,
          posterUrl: ctx?.posterUrl || ssr.posterUrl,
          bannerUrl: ctx?.bannerUrl || null,
          beginDateTime: ctx?.beginDateTime || null,
          stageId: ctx?.stageId || null,
        },
      };
    }
  }

  if (repertoireId) {
    try {
      const res = await fetch(
        `${apiBase}/api/bilet/repertoire/${encodeURIComponent(repertoireId)}/page` +
          (session ? '?eventDateTime=' + encodeURIComponent(session) : ''),
        { headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' } },
      );
      if (res.ok) {
        const data = await res.json();
        // Не кладём полный GetOfferList в HTML: на больших залах это 300–500KB+
        // (SeatList/сектора), раздувает документ и TTFB на cache MISS. Контекст +
        // meta остаются; офферы подтянет клиент (refetchOnMount на ticket page).
        if (data && typeof data === 'object' && data.offers) {
          const method =
            data.offers.Method ||
            data.offers.method ||
            'GetOfferListByRepertoireId';
          data.offers = {
            Success: true,
            Method: method,
            ResultData: [],
          };
          data.offersMeta = {
            ...(data.offersMeta && typeof data.offersMeta === 'object' ? data.offersMeta : {}),
            ssrOffersOmitted: true,
          };
        }
        seed.repertoirePage = { repertoireId, data };
      }
    } catch (e) {
      console.warn('[SSR] react seed page:', e?.message || e);
    }
  }

  return seed;
}

async function getRepertoireContext(ctxKey) {
  try {
    let repertoireId = String(ctxKey || '').trim();
    if (!repertoireId) return null;
    const opts = {
      fastPath: true,
      omitStageSvgMarkup: true,
      includeDescriptionSections: true,
    };
    if (!looksLikeGetbiletId(repertoireId)) {
      const hit = await resolveRepertoireSlug(repertoireId);
      if (!hit?.repertoireId) return null;
      repertoireId = hit.repertoireId;
      const ctx = await getRepertoirePublicContext(repertoireId, opts);
      return {
        ...ctx,
        beginDateTime: ctx.beginDateTime || hit.beginDateTime || null,
      };
    }
    return await getRepertoirePublicContext(repertoireId, opts);
  } catch (err) {
    console.error('[SSR] Error fetching repertoire context:', err.message);
    return null;
  }
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
