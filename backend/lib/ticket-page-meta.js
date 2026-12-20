import { buildTicketSeoFacts, hydrateManualTicketSeo, resolveTicketSeo } from './seo-ticket-meta-catalog.js';
import { shortEventTitle } from '../services/eventTitleHeuristics.js';

// A venue name or a dash between names does not establish a sport.
function direction(context, name) {
  function detect(value) {
    if (/хокке|hockey|(?:^|\s)(?:кхл|вхл|нхл|khl|nhl)(?=\s|[.,:]|$)/i.test(value)) return 'hockey';
    if (/футбол|football|soccer|(?:^|\s)рпл(?=\s|[.,:]|$)/i.test(value)) return 'football';
    if (/концерт|concert/i.test(value)) return 'concert';
    if (/театр|спектакл|балет|опера(?:\s|$)|оперетт|мюзикл/i.test(value)) return 'theater';
    return null;
  }
  return detect(context?.genreLabel) || detect(name) || 'other';
}

function shorten(value, limit) {
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit - 1);
  const boundary = cut.lastIndexOf(' ');
  const words = boundary > 0 ? cut.slice(0, boundary) : cut;
  return words.replace(/[\s.,:;—–-]+$/, '').replace(/\s+(?:в|на|с|и|к|от|по|для|из|о|об|за|со)$/i, '') + '…';
}

// Split the budget between teams instead of cutting the second team at the dash.
function matchup(teams, limit) {
  const available = limit - 3;
  const left = Math.max(Math.floor(available / 2), available - teams[1].length);
  const a = shorten(teams[0], left);
  return a + ' — ' + shorten(teams[1], available - a.length);
}

const formats = {
  theater: ['в театр', 'Выберите дату спектакля и сравните цены на места в зале.'],
  concert: ['на концерт', 'Сравните цены на билеты и выберите места на схеме концертной площадки.'],
  football: ['на футбол', 'Сравните цены на трибунах и выберите сектор для просмотра матча.'],
  hockey: ['на хоккей', 'Сравните цены в секторах ледовой арены и выберите места на матч.'],
  other: ['онлайн', 'Сравните цены и выберите места на схеме зала.'],
};

function automaticMeta(context, name, facts) {
  const kind = direction(context, name);
  const [purpose, action] = formats[kind];
  const sport = kind === 'football' ? 'Футбол' : kind === 'hockey' ? 'Хоккей' : '';
  const pair = sport && name.match(/^(.+?)\s+[—–-]\s+(.+?)(?:\.\s+|$)/u);
  const teams = pair && [pair[1], pair[2]];
  const compact = limit => teams ? matchup(teams, limit) : shorten(name, limit);
  const full = compact(80);
  const prefix = sport && !full.toLowerCase().includes(sport.toLowerCase()) ? sport + '. ' : '';
  const h1 = prefix + compact(80 - prefix.length);
  const venue = shortEventTitle(facts.venue, 32);
  const suffix = facts.dateShort + ' — билеты' + facts.price;
  const options = [];
  if (direction(null, full) !== kind) {
    options.push(full + facts.dateShort + ' — билеты ' + purpose + facts.price);
  }
  options.push(prefix + full + facts.dateShort + ' — билеты онлайн' + facts.price);
  if (venue) {
    options.push(prefix + full + ', ' + venue + suffix);
    options.push(prefix + full + ', ' + venue + facts.dateShort + ' — билеты онлайн' + facts.price);
  }
  options.push(prefix + full + suffix, full + suffix);
  if (teams && facts.dateShort) {
    options.push(full + facts.dateShort.replace(/^,/, '') + ': билеты' + facts.price);
  }
  const title = options.find(t => t.length >= 50 && t.length <= 70)
    || options.find(t => t.length <= 70) || compact(70 - suffix.length) + suffix;
  const detail = [facts.when, venue].filter(Boolean).join(', ');
  const sentence = text => /[.!?…]$/u.test(text) ? text : text + '.';
  const summary = [prefix + compact(58 - prefix.length), detail, facts.price && 'Билеты' + facts.price]
    .filter(Boolean).map(sentence).join(' ');
  const endings = facts.minPrice == null
    ? ['Проверьте расписание и уточните наличие билетов на выбранную дату перед покупкой.',
      'Уточните расписание и наличие билетов на странице мероприятия.', 'Уточните наличие билетов.']
    : [action, 'Выберите места и оформите электронный билет.', 'Выбор мест и оплата онлайн.', 'Выбор мест онлайн.'];
  const end = endings.find(text => summary.length + text.length + 1 <= 160);
  return { title, description: end ? summary + ' ' + end : summary, h1 };
}

// Use only the selected performance and confirmed offer used in Event JSON-LD.
// Explicit null prevents a catalog's historical default date from resurfacing.
export function ticketPageMeta(context, event, manual, routeKey) {
  const scheduled = ['https://schema.org/EventScheduled', 'https://schema.org/EventRescheduled']
    .includes(event?.eventStatus) && Date.parse(event.startDate) > Date.now();
  const offer = scheduled ? event.offers : null;
  const minPrice = offer?.availability === 'https://schema.org/InStock' &&
    offer.priceCurrency === 'RUB' && Number.isFinite(offer.lowPrice) && offer.lowPrice > 0
    ? offer.lowPrice : null;
  const beginDateTime = scheduled ? event.startDate : null;
  const opts = { minPrice, beginDateTime, venueLabel: context?.venueLabel };
  const catalog = resolveTicketSeo(context?.publicSlug, opts) ||
    resolveTicketSeo(context?.repertoireId, opts) || resolveTicketSeo(routeKey, opts);
  opts.venueLabel ||= catalog?.facts.venue;
  const custom = hydrateManualTicketSeo(manual, opts);
  const preferred = catalog?.preferOverDb ? catalog : custom;
  const field = key => preferred?.[key] || custom?.[key] || catalog?.[key];
  const name = String(context?.title || field('h1') || 'Мероприятие').replace(/\s+/g,' ').trim();
  const generated = automaticMeta(context, name, buildTicketSeoFacts(opts));
  const heading = field('h1') || generated.h1;
  const title = field('title') && field('title') !== heading ? field('title') : generated.title;
  return {
    title,
    description: field('description') || generated.description,
    h1: title === heading ? generated.h1 : heading,
    keywords: field('keywords') || '',
  };
}

/** @returns {Promise<{ title?: string, description?: string, keywords?: string, h1?: string, h2?: string } | null>} */
export async function loadEventSeoManual(ticketPool, repertoireId) {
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
    // Optional editorial data must never block ticket availability.
    console.warn('[ticket-meta] manual fields unavailable', e?.code);
    return null;
  }
}
