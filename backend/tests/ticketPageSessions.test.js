import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketPageSessions } from '../lib/ticket-page-sessions.js';
import { pickDefaultOfferSession } from '../utils/offerSessionsIndex.js';

const now = Date.parse('2026-12-19T15:30:00Z');
const started = '2026-12-19T18:00';
const next = '2026-12-19T19:00';
const last = '2026-12-19T17:00:00Z';
const row = (EventDateTime, AgentPrice = 8000) => ({ EventDateTime, SeatList: ['10'], AgentPrice });
function page(rows, extra = {}) {
  const offers = { Success: true, ResultData: rows };
  const result = ticketPageSessions({ context: { beginDateTime: started }, offers, cache: 'hit', ...extra }, now);
  assert.equal(offers.ResultData.length, rows.length);
  return result;
}

test('expired deep link and grace window never send expired rows to the calendar or Event', () => {
  const rows = [row(started, 10), row(last, 5000), row(next), row('2026-12-19T18:30')];
  const r = page(rows, { hint: started });
  assert.equal(r.scopedToSession, next);
  assert.deepEqual(r.sessions.map(x => x.eventDateTime), [next,last]);
  assert.deepEqual(r.offersPayload.ResultData, [rows[2]]);
  assert.equal(r.seoEvent.startDate, '2026-12-19T16:00:00.000Z');
  assert.equal(r.seoEvent.offers.lowPrice, 8000);
  assert.equal(pickDefaultOfferSession([{eventDateTime: started}], started, now), null);
  assert.equal(rows.length, 4);
});

test('expired and malformed dates never leak via the unscoped fallback', () => {
  const r = page([row(started),row('2027-02-29T19:00'),row('_')]);
  assert.equal(r.seoEvent, null);
  assert.equal(r.scopedToSession, null);
  assert.deepEqual(r.offersPayload.ResultData, []);
  assert.deepEqual(r.sessions, []);
});

test('equivalent explicit offset and legacy BeginDateTime scope the correct rows', () => {
  const r = page([row(next), { BeginDateTime:last, SeatList:['1'], AgentPrice:5000 }], { hint:'2026-12-19T20:00+03:00' });
  assert.equal(r.scopedToSession, last);
  assert.equal(r.offersPayload.ResultData.length, 1);
  assert.equal(r.seoEvent.startDate, '2026-12-19T17:00:00.000Z');
});

test('sold-out date does not erase the next performance, cancelled event has no offers', () => {
  const context = { isSoldOut:true, beginDateTime:next };
  const r = page([row(next),row(last)],{context});
  assert.equal(r.scopedToSession,last);
  assert.equal(r.fullCount,1);
  assert.equal(page([{...row(next),IsSoldOut:true},row(last)]).scopedToSession,last);
  for (const eventStatus of ['EventCancelled','EventPostponed']) {
    const cancelled=page([row(next)],{context:{eventStatus,beginDateTime:next}});
    assert.equal(cancelled.fullCount,0);
    assert.ok(!cancelled.seoEvent.offers);
  }
});

test('stale series keeps future schedule without schema availability', () => {
  const r=page([row(started),row(next)],{cache:'manual_stale'});
  assert.equal(r.sessions.length,1);
  assert.equal(r.seoEvent.startDate,'2026-12-19T16:00:00.000Z');
  assert.ok(!r.seoEvent.offers);
});

test('page copy uses the hinted performance in Moscow without changing cached catalog prose', () => {
  const context = Object.freeze({
    beginDateTime: started,
    heroSubline: 'суббота, 19 декабря в 18:00 · 12+ · Театр · .',
    heroLead: 'Премьера 7 ноября 2026 г., 13:00. Событие анонсировано на 7 ноября 2026 г., 13:00, площадка — Театр.',
    descriptionSnippet: 'Дата: 19 декабря 2026 г., 18:00. Площадка: Театр.',
  });
  const result = page([row(next),row(last)],{context,hint:last});
  assert.equal(result.pageContext.heroSubline, 'суббота, 19 декабря в 20:00 · 12+ · Театр');
  assert.equal(result.pageContext.heroLead, 'Премьера 7 ноября 2026 г., 13:00. Площадка — Театр.');
  assert.equal(result.pageContext.descriptionSnippet, 'Площадка: Театр.');
  assert.equal(result.pageContext.beginDateTime, started);
  assert.match(context.heroSubline,/18:00/);
  const stale = page([row(next)],{context,cache:'stale'});
  assert.match(stale.pageContext.heroSubline,/19:00/);
  assert.ok(!stale.seoEvent.offers);
});

test('expired, cancelled and postponed events lose the generated date only', () => {
  for (const eventStatus of ['EventCancelled','EventPostponed','EventScheduled']) {
    const context = {
      eventStatus, beginDateTime:eventStatus==='EventScheduled'?started:next,
      heroSubline:'Москва · суббота, 19 декабря в 19:00 · Театр',
      heroLead:'Дата: 10 декабря 2026 г., 18:00. История театра.',
    };
    const {pageContext} = page([],{context});
    assert.equal(pageContext.heroSubline,'Москва · Театр');
    assert.equal(pageContext.heroLead,context.heroLead);
  }
});

test('drop a second standalone calendar stamp with a year, keeping venue and editorial text', () => {
  const context = {
    beginDateTime: started,
    heroSubline: 'понедельник, 28 декабря в 14:00 · Театр им. Вахтангова · Четверг, 22 апреля 2026, 19:30. .',
    heroLead: 'Премьера в театре состоялась 22 апреля 2026 года.',
  };
  for (const cache of ['hit', 'stale']) {
    const {pageContext} = page([row(next), row(last)], {context, cache, hint:last});
    assert.equal(pageContext.heroSubline, 'суббота, 19 декабря в 20:00 · Театр им. Вахтангова');
    assert.equal(pageContext.heroLead, context.heroLead);
  }
  const note = 'Премьера — четверг, 22 апреля 2026, 19:30';
  assert.equal(page([], {context:{...context,heroSubline:note}}).pageContext.heroSubline, note);
});

test('remove an obsolete timestamp before a venue, retaining the venue and other labels', () => {
  const context = {
    beginDateTime: next,
    heroSubline: 'Суббота, 13 июня 2026, 20:00 — Театр · 12+',
  };
  const result = page([], { context });
  assert.equal(result.pageContext.heroSubline, 'суббота, 19 декабря в 19:00 · Театр · 12+');
  assert.equal(result.seoEvent.offers, undefined);
  const editorial = 'История постановки — суббота, 13 июня 2026, 20:00 — Театр';
  assert.ok(page([], {context:{...context,heroSubline:editorial}}).pageContext.heroSubline.endsWith(editorial));
});

test('empty seats cannot select a different performance from the one in Event', () => {
  const view = page([{...row(next),SeatList:[]}, {...row(next),SeatList:[' ']}, row(last, 5100)], {hint:next});
  assert.equal(view.scopedToSession,last);
  assert.equal(view.seoEvent.startDate,new Date(last).toISOString());
  assert.equal(view.seoEvent.offers.lowPrice,5100);
  assert.equal(view.offersPayload.ResultData.length,1);
});

test('the first show disappears at its exact start, including for a deep link', () => {
  const input={context:{},offers:{Success:true,ResultData:[row(next,5950),row(last,5100)]},hint:next,cache:'hit'};
  const start=Date.parse('2026-12-19T16:00:00Z');
  assert.equal(ticketPageSessions(input,start-1).seoEvent.offers.lowPrice,5950);
  const updated=ticketPageSessions(input,start);
  assert.equal(updated.seoEvent.offers.lowPrice,5100);
  assert.equal(updated.sessions.length,1);
});
