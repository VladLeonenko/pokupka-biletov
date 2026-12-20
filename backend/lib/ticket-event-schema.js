import { siteBaseUrl, siteBrand } from '../siteConfig.js';
import { ticketInstant as instant } from '../utils/ticketInstant.js';

const freshSources = new Set(['hit', 'local_fixed', 'force', 'bypass', 'no_table']);
const statuses = new Set(['EventScheduled', 'EventCancelled', 'EventPostponed', 'EventRescheduled']);

// A dated Event must use the selected performance, never a series-wide minimum.
export function ticketEventFacts({ context, sessions, offers, cache, scopedToSession }, now = Date.now()) {
  const status = String(context?.eventStatus ?? 'EventScheduled').replace(/^https:\/\/schema.org\//, '');
  if (!statuses.has(status)) return null;
  const fixed = status !== 'EventScheduled';
  const contextTime = instant(context?.beginDateTime);
  const upcoming = sessions.filter(s => instant(s.eventDateTime) > now && s.seatCount > 0);
  const session = fixed
    ? upcoming.find(s => instant(s.eventDateTime) === contextTime)
    : upcoming.find(s => s.eventDateTime === scopedToSession) ?? upcoming[0];
  const time = session ? instant(session.eventDateTime) : contextTime;
  if (!(time > now)) return null;

  const facts = { startDate: new Date(time).toISOString(), eventStatus: 'https://schema.org/' + status };
  if (status === 'EventCancelled' || status === 'EventPostponed') return facts;
  if (status === 'EventRescheduled') {
    const previous = instant(context.previousStartDate);
    if (Number.isFinite(previous) && previous !== time) facts.previousStartDate = new Date(previous).toISOString();
  }
  // A sold-out flag for one performance must not cancel the entire series.
  if (context?.isSoldOut && (!Number.isFinite(contextTime) || contextTime === time)) return facts;
  if (!session || !freshSources.has(cache) || offers?.Success === false) return facts;

  const price = session.minPrice;
  if (!Number.isFinite(price) || price <= 0) return facts;
  // MaxQuantity alone or an unpriced seat cannot substantiate the calendar minimum.
  const confirmed = Array.isArray(offers?.ResultData) && offers.ResultData.some(row => {
    const seats = row?.SeatList ?? row?.seatList;
    if (row?.isSoldOut === true || row?.IsSoldOut === true) return false;
    return (row?.EventDateTime ?? row?.eventDateTime) === session.eventDateTime &&
      Array.isArray(seats) && seats.some(seat => String(seat ?? '').trim()) &&
      Number(row.AgentPrice ?? row.agentPrice ?? row.NominalPrice ?? row.nominalPrice ?? row.Price ?? row.price) === price;
  });
  if (confirmed) {
    facts.offers = {
      '@type': 'AggregateOffer', priceCurrency: 'RUB', lowPrice: price, availability: 'https://schema.org/InStock',
    };
  }
  return facts;
}

// The API, SSR and React use the very same document, including the canonical
// URL, venue, editorial description and selected session's confirmed minimum.
export function ticketEventDocument(context, facts, routeKey) {
  if (!context?.title || !facts) return null;
  const slug = context.publicSlug?.trim().toLowerCase() || routeKey;
  if (!slug) return null;
  const base = siteBaseUrl();
  const url = base + '/ticket/' + encodeURIComponent(slug);
  const image = (context.bannerUrl || context.posterUrl || '').trim();
  const address = context.venueAddress;
  const venue = context.venueLabel;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: context.title, url,
    description: (context.heroLead?.trim() || context.descriptionSnippet?.trim() || context.title).slice(0, 500),
    ...(image ? { image: [/^https?:\/\//i.test(image) ? image : base + '/' + image.replace(/^\/+/, '')] } : {}),
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    organizer: { '@type': 'Organization', name: siteBrand(), url: base },
    ...(venue || address ? { location: {
      '@type': 'Place', name: venue || undefined,
      ...(address ? { address: { '@type': 'PostalAddress', streetAddress: address, addressCountry: 'RU' } } : {}),
    } } : {}),
    ...facts,
    ...(facts.offers ? { offers: { ...facts.offers, url } } : {}),
  };
}

export function ticketEventScript(event, facts) {
  if ((!event && !facts?.url) || !facts || !(Date.parse(facts.startDate) > Date.now())) return '';
  const schema = facts['@type'] === 'Event' ? facts : {
    ...event, ...facts,
    ...(facts.offers ? { offers: { ...facts.offers, url: event.url } } : {}),
  };
  return '<script type="application/ld+json" id="event-jsonld">' +
    JSON.stringify(schema).replace(/</g, '\\u003c') + '</script>';
}
