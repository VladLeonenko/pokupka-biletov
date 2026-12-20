import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketEventFacts, ticketEventScript } from '../lib/ticket-event-schema.js';
import { buildOfferSessionsIndex, pickDefaultOfferSession } from '../utils/offerSessionsIndex.js';
import { filterPublicOffersPayload } from '../utils/filterPublicOffersPayload.js';
import { getSsrHtmlCache, setSsrHtmlCache } from '../lib/ssr-html-cache.js';

const now = Date.parse('2026-12-19T14:59:00+03:00');
const past = '2026-12-19T09:00:00Z';
const next = '2026-12-23T19:00:00+03:00';
const later = '2026-12-25T19:00:00';
const row = (EventDateTime, AgentPrice, SeatList = ['10']) => ({ EventDateTime, AgentPrice, SeatList });
const series = [row(past, 65000), row(next, 90000), row(next, 80000), row(later, 65000)];

function facts(rows, overrides = {}) {
  const offers = filterPublicOffersPayload({ ResultData: rows }, 'fixture');
  const sessions = buildOfferSessionsIndex(offers);
  return ticketEventFacts({
    context: { beginDateTime: past }, sessions, offers, scopedToSession: past, cache: 'hit', ...overrides,
  }, now);
}

test('expired grace-period session and cheaper later show cannot supply the next price', () => {
  const event = facts(series);
  assert.equal(event.startDate, '2026-12-23T16:00:00.000Z');
  assert.deepEqual(event.offers, {
    '@type': 'AggregateOffer', priceCurrency: 'RUB', lowPrice: 80000, availability: 'https://schema.org/InStock',
  });
});

test('selected repeat and a Moscow date without offset', () => {
  const scopedToSession = pickDefaultOfferSession(buildOfferSessionsIndex({ ResultData: series }), later, now);
  const event = facts(series, { scopedToSession });
  assert.equal(event.startDate, '2026-12-25T16:00:00.000Z');
  assert.equal(event.offers.lowPrice, 65000);
});

test('no expired, invalid, undated or just-started Event', () => {
  for (const date of [past, '_', '2027-02-29T19:00', '2026-12-19T14:59+03:00', '2035-02-03']) {
    assert.equal(facts([row(date, 1)]), null);
  }
});

test('sold-out or unavailable inventory does not imply InStock or permanent removal', () => {
  const context = { beginDateTime: next };
  for (const rows of [[], [row(next, 80000, [])], [row(next, 80000, [' '])], [row(next, 0)],
    [row(next, 100, null), row(next, 80000)]]) {
    const event = facts(rows, { context });
    assert.equal(event.startDate, '2026-12-23T16:00:00.000Z');
    assert.ok(!event.offers);
  }
  for (const cache of ['stale', 'manual_stale', 'error', 'miss_pending', undefined]) {
    assert.ok(!facts(series, { cache }).offers);
  }
  assert.ok(!facts(series, { offers: { ResultData: series, Success: false } }).offers);
});

test('explicit sellout takes precedence over seats from the same date only', () => {
  const context = { beginDateTime: next, isSoldOut: true };
  assert.ok(!facts(series, { context }).offers);
  assert.equal(facts(series, { context, scopedToSession: later }).offers.lowPrice, 65000);
  assert.ok(!facts([{ ...row(next, 80000), IsSoldOut: true }]).offers);
});

test('explicit cancellation or postponement suppresses offers even when cached seats exist', () => {
  for (const eventStatus of ['EventCancelled', 'EventPostponed']) {
    const event = facts(series, { context: { eventStatus, beginDateTime: next } });
    assert.equal(event.eventStatus, 'https://schema.org/' + eventStatus);
    assert.ok(!event.offers);
  }
});

test('rescheduling never reuses the price of the previous performance', () => {
  const context = { eventStatus: 'EventRescheduled', previousStartDate: next, beginDateTime: later };
  const event = facts(series, { context });
  assert.equal(event.previousStartDate, '2026-12-23T16:00:00.000Z');
  assert.equal(event.offers.lowPrice, 65000);
  assert.ok(!facts([row(next, 80000)], { context }).offers);
});

test('head has an identifiable, escaped script with a canonical offer URL', () => {
  const base = { '@type': 'Event', name: '</script>', url: 'https://fixture.invalid/ticket/test' };
  const event = facts([row('2099-12-23T19:00:00Z', 80000)]);
  const html = ticketEventScript(base, event);
  assert.equal(html.match(/<\/script>/g).length, 1);
  assert.match(html, /id="event-jsonld"/);
  const data = JSON.parse(html.slice(html.indexOf('>') + 1, html.lastIndexOf('<')));
  assert.equal(data.offers.url, base.url);
  assert.equal(data.name, base.name);
  assert.equal(ticketEventScript(base, null), '');
  assert.equal(ticketEventScript(base, { startDate: '2000-01-01T00:00Z' }), '');
});

test('HTML cache expires at showtime without invalidating unrelated pages', t => {
  t.mock.method(Date, 'now', () => now);
  setSsrHtmlCache('/ticket/fixture', 'old', '', now + 100);
  setSsrHtmlCache('/other', 'same');
  assert.equal(getSsrHtmlCache('/ticket/fixture'), 'old');
  Date.now.mock.mockImplementation(() => now + 100);
  assert.equal(getSsrHtmlCache('/ticket/fixture'), null);
  assert.equal(getSsrHtmlCache('/other'), 'same');
});

test('serialize the exact API Event once, escaping script terminators', async () => {
  const {ticketEventDocument}=await import('../lib/ticket-event-schema.js');
  const facts={startDate:'2099-12-19T16:00:00.000Z',eventStatus:'https://schema.org/EventScheduled',
    offers:{'@type':'AggregateOffer',priceCurrency:'RUB',availability:'https://schema.org/InStock',lowPrice:5100}};
  const ctx={publicSlug:'sample-show',title:'Тест </script>',bannerUrl:'/images/test.jpg',venueLabel:'Арена',venueAddress:'Москва'};
  const document=ticketEventDocument(ctx,facts,'id');
  assert.equal(document.url,document.offers.url);
  assert.ok(document.url.endsWith('/ticket/sample-show'));
  const markup=ticketEventScript({name:'Old',url:'https://example.test/old'},document);
  assert.equal(markup.split('</script>').length,2);
  assert.deepEqual(JSON.parse(markup.slice(markup.indexOf('>')+1,-9)),document);
  const {offers,...unconfirmed}=facts;
  assert.ok(!ticketEventDocument(ctx,unconfirmed,'id').offers);
  assert.equal(ticketEventDocument(ctx,null,'id'),null);
});
