import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketPageMeta, loadEventSeoManual } from '../lib/ticket-page-meta.js';
import { TICKET_SEO } from '../lib/seo-ticket-meta-catalog.js';
import { ticketEventFacts } from '../lib/ticket-event-schema.js';

const context = { title: 'Зимняя сказка в музыкальном театре', venueLabel: 'Музыкальный театр',
  beginDateTime: '2035-01-01T16:00:00Z' };
const sessions = [1, 2].map(day => ({
  eventDateTime: '2035-01-0' + day + 'T16:00:00Z', minPrice: day === 1 ? 65000 : 80000, seatCount: 2,
}));
const offers = { ResultData: sessions.map(s => ({
  EventDateTime: s.eventDateTime, AgentPrice: s.minPrice, SeatList: ['10','11'],
})) };
function facts(i, cache = 'hit') {
  return ticketEventFacts({context, sessions, offers, scopedToSession: sessions[i].eventDateTime, cache});
}

test('the selected session determines both fields despite an earlier cheaper performance', () => {
  for (const i of [0,1]) {
    const {title, description} = ticketPageMeta(context, facts(i));
    assert.ok(title.length >= 50 && title.length <= 70);
    assert.ok(description.length >= 120 && description.length <= 160);
    for (const text of [title, description]) {
      assert.ok(text.includes((i + 1) + ' янв'));
      assert.ok(text.includes(sessions[i].minPrice + ' ₽'));
      assert.ok(!text.includes(String(sessions[1-i].minPrice)));
    }
    assert.match(description, /19:00/);
  }
});

test('catalog dates and prices are dynamic even with historical defaults', () => {
  for (const publicSlug of Object.keys(TICKET_SEO)) {
    const ctx = {...context, publicSlug};
    const live = ticketPageMeta(ctx, facts(1));
    assert.notEqual(live.title, live.h1, publicSlug);
    assert.match(live.title, /80000 ₽/, publicSlug);
    assert.match(live.description, /80000 ₽/, publicSlug);
    assert.match(live.description, /2 января 2035 г., 19:00/, publicSlug);
    const empty = ticketPageMeta(ctx, null);
    assert.doesNotMatch(empty.title + empty.description, /₽|\d+:\d\d|\d+ (янв|авг|окт|ноя|дек)|\d\d\.\d\d|\{\{/, publicSlug);
  }
});

test('priority catalog beats manual text, ordinary catalog accepts a valid manual field', () => {
  const manual = {title:'Особый показ{{price}}', description:'Выбор мест — {{when}}.'};
  const priority = ticketPageMeta({...context, publicSlug:'schelkunchik-bolshoy'}, facts(1), manual);
  assert.match(priority.title, /Щелкунчик.*80000 ₽/);
  const ordinary = ticketPageMeta({...context, publicSlug:'basta-guf'}, facts(1), manual);
  assert.equal(ordinary.title, 'Особый показ от 80000 ₽');
  assert.match(ordinary.description, /2 января 2035 г., 19:00/);
});

test('rejects obsolete literals independently, including mixed templates and partial price matches', () => {
  for (const title of ['Старое 1 января{{price}}','Старое 2 января 2026','Старое 01.01.2035',
    'Старое 12:00','Старое 180 000 ₽','Старое от 65 000 руб. {{when}}']) {
    const meta = ticketPageMeta(context, facts(1), { title, description: 'Проверенное описание.' });
    assert.doesNotMatch(meta.title, /Старое/);
    assert.equal(meta.description, 'Проверенное описание.');
  }
});

test('unverified or missing prices do not reappear from a manual field', () => {
  for (const text of ['Билеты от 80 000 ₽','Билеты от {{priceNum}} ₽']) {
    const meta = ticketPageMeta(context, facts(1,'stale'), {title:text,description:text});
    assert.doesNotMatch(meta.title + meta.description, /₽|80000/);
    assert.match(meta.description, /2 января/);
  }
});

test('no historical fallback on cancellation, postponement or expiry, reschedule uses Moscow date', () => {
  for(const eventStatus of ['EventCancelled','EventPostponed']) {
    const meta=ticketPageMeta(context,{...facts(1),eventStatus:'https://schema.org/'+eventStatus});
    assert.doesNotMatch(meta.title+meta.description,/янв|19:00|₽/);
  }
  const expired=ticketPageMeta(context,{...facts(1),startDate:'2020-01-02T16:00:00Z'});
  assert.doesNotMatch(expired.title+expired.description,/2020|янв|₽/);
  const moved=ticketPageMeta(context,{...facts(1),eventStatus:'https://schema.org/EventRescheduled',startDate:'2035-01-02T22:30:00Z'});
  assert.match(moved.description,/3 января 2035 г., 01:30/);
});

test('legacy DB without manual columns still returns automatic metadata', async () => {
  const manual=await loadEventSeoManual({query:async()=>{throw Object.assign(new Error(),{code:'42703'});}},'fixture');
  assert.equal(manual,null);
  assert.match(ticketPageMeta(context,facts(1),manual).title,/80000 ₽/);
});

test('four genres retain distinct names, session and confirmed price across all fixtures', async () => {
  const {metaContexts} = await import('./ticketMetaFixtures.js');
  for(const cache of ['hit', 'stale']) {
    const rows = metaContexts.map(ctx => ticketPageMeta(ctx, facts(1, cache)));
    for(const key of ['title','description','h1']) {
      assert.equal(new Set(rows.map(row=>row[key])).size,rows.length);
    }
    for(const {title,description,h1} of rows){
      assert.ok(title.length<=70 && description.length<=160 && h1.length<=80);
      assert.notEqual(title,h1);
      assert.match(description,/2 января 2035 г., 19:00/);
      assert.doesNotMatch(title+description+h1,/…\.|\{\{|Билет Всем|гарантия|лучши[ей]|оффер/i);
      for(const field of [title,description]){
        if(cache==='hit') assert.match(field,/80000 ₽/);
        else assert.doesNotMatch(field,/₽|80000/);
      }
    }
    for(const key of ['title','description','h1']){
      assert.match(rows[6][key],/футбол/i);
      assert.match(rows[9][key],/хоккей/i);
      assert.match(rows[8][key],/Динамо.*Крылья Советов/);
      assert.match(rows[11][key],/Торпедо.*Локомотив/);
    }
    if(cache==='hit'){
      assert.match(rows[0].description,/спектакля/);
      assert.match(rows[3].description,/концертной/);
    }
  }
});

test('genre takes precedence over venue and ambiguous names do not imply a sport', () => {
  for(const ctx of [{title:'Север — Юг',venueLabel:'Хоккейный дворец'},
    {title:'Спектакль «Футбол»',genreLabel:'Театр'}]){
    const meta=ticketPageMeta(ctx,facts(1));
    assert.doesNotMatch(meta.description,/трибунах|ледовой арены/);
    assert.equal(meta.h1,ctx.title);
  }
});

test('valid editorial heading survives, old dates are removed and title stays distinct', () => {
  assert.equal(ticketPageMeta(context,facts(1),{h1:'Премьера сезона'}).h1,'Премьера сезона');
  assert.equal(ticketPageMeta(context,facts(1),{h1:'Сеанс 1 января'}).h1,context.title);
  const title=ticketPageMeta(context,facts(1)).title;
  assert.notEqual(ticketPageMeta(context,facts(1),{h1:title}).h1,title);
});

test('catalog copy fits the long venue fixture and retains complete dates and six-digit prices', () => {
  const event=facts(1);
  event.offers.lowPrice=125000;
  event.startDate='2035-09-22T16:00:00.000Z';
  for(const publicSlug of Object.keys(TICKET_SEO)){
    const row=ticketPageMeta({publicSlug,venueLabel:'Городской музыкальный театр — Историческая сцена'},event);
    assert.match(row.title,/125000 ₽/,publicSlug);
    assert.match(row.description,/22 сентября 2035 г., 19:00/,publicSlug);
    assert.match(row.description,/[.!?…]$/,publicSlug);
    assert.ok(row.title.length<=70 && row.description.length<=160);
  }
});

test('priority titles follow the Moscow performance even without confirmed inventory', () => {
  for (const publicSlug of ['schelkunchik-bolshoy', 'kabala-svyatosh']) {
    const ctx = { ...context, publicSlug };
    const first = ticketPageMeta(ctx, facts(0));
    const second = ticketPageMeta(ctx, facts(1));
    const stale = ticketPageMeta(ctx, facts(1, 'stale'));
    assert.match(first.title, /1 янв.*65000 ₽/);
    assert.match(second.title, /2 янв.*80000 ₽/);
    assert.equal(first.h1, second.h1);
    assert.match(stale.title, /2 янв/);
    assert.doesNotMatch(stale.title + stale.description, /₽/);
    assert.doesNotMatch(ticketPageMeta(ctx, null).title, /янв|дек|₽/);
  }
});

test('Gamlet MHT resolves its catalog by repertoire ID and tracks the selected date', () => {
  const ctx = {...context, publicSlug:'gamlet-mht', repertoireId:'6735c3a8569a15f2087ba5ee'};
  const first = ticketPageMeta(ctx, facts(0));
  const second = ticketPageMeta(ctx, facts(1));
  assert.match(first.title, /Гамлет.*1 янв.*65000 ₽/);
  assert.match(second.title, /Гамлет.*2 янв.*80000 ₽/);
  assert.equal(first.h1, second.h1);
  const stale = ticketPageMeta(ctx, facts(1,'stale'));
  assert.match(stale.title,/2 янв/);
  assert.doesNotMatch(stale.title + stale.description,/₽/);
  assert.doesNotMatch(ticketPageMeta(ctx,null).title,/янв|ноя|₽/);
});
