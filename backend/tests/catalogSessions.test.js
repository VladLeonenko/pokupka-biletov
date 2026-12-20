import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreCatalogSessions, homeCatalogSlice } from '../services/catalogSessions.js';
import { filterUpcomingCatalogActions } from '../services/getbiletPublicCatalogFilter.js';

const now = Date.parse('2026-12-20T14:00Z');
const id = 'novogodniy-balet-chaykovskogo-2026-12';
const card = { Id: id, EventDateTime: '2026-12-19T09:00:00Z', stageId: 'main' };
const seat = EventDateTime => ({ EventDateTime, SeatList: ['3'] });
const next = '2026-12-23T16:00:00Z';
const last = '2027-01-14T16:00:00Z';
const pool = ResultData => ({ query: async () => ({rows:[{id,payload_json:{Success:true,ResultData}}]}) });

test('restore only distinct upcoming performances, including the final day', async () => {
  const data = Object.freeze(card);
  const offers = [seat(card.EventDateTime), seat(last), seat(next), seat('2026-12-23T19:00'),seat('bad')];
  const rows = await restoreCatalogSessions([data],pool(offers),now);
  assert.deepEqual(rows.map(r => r.beginDateTime).sort(),[next,last]);
  assert.equal(new Set(rows.map(r => r.vitrineRowId)).size,2);
  assert.ok(rows.every(r=>r.RepertoireId===id && r.startDateTime===r.EventDateTime));
  assert.equal((await restoreCatalogSessions([data],pool(offers),Date.parse(next)))[0].EventDateTime,last);
  const expired = await restoreCatalogSessions([data],pool(offers),Date.parse(last));
  assert.deepEqual(filterUpcomingCatalogActions(expired,new Date(last)),[]);
});

test('do not revive cancelled, sold-out, wrong-stage or empty performances', async () => {
  const invalid = [{IsSoldOut:true},{SeatList:[]},{stageId:'other'},{EventStatus:'EventCancelled'}];
  const result = await restoreCatalogSessions([card],pool(invalid.map(x=>({...seat(next),...x}))),now);
  assert.deepEqual(result,[card]);
  const cancelled = {...card,eventStatus:'EventPostponed'};
  assert.deepEqual(await restoreCatalogSessions([cancelled],pool([seat(next)]),now),[cancelled]);
});

test('preserve other events and skip duplicates of expanded sessions',async()=>{
  const existing={...card,EventDateTime:next,vitrineRowId:id+'::'+next};
  const other={Id:'other',EventDateTime:next};
  const rows=await restoreCatalogSessions([existing,card,other],pool([seat(next),seat(last)]),now);
  assert.equal(rows.filter(r=>r.EventDateTime===next).length,2);
  assert.ok(rows.includes(other));
  assert.equal(rows.length,3);
});

test('compact homepage includes exactly the nearest featured row beyond the cutoff',()=>{
  const data=[{id:'one'},{id:'two'},{id:'three',repertoireId:id},{id:'four',repertoireId:id}];
  assert.deepEqual(homeCatalogSlice(data,2),[data[0],data[2]]);
  assert.deepEqual(homeCatalogSlice(data.slice(0,2),2),data.slice(0,2));
});

test('an earlier show today never hides the next expanded show', async () => {
  const started = {...card,EventDateTime:'2026-12-20T13:00Z',vitrineRowId:'earlier'};
  const future = {...card,EventDateTime:next,vitrineRowId:'later'};
  assert.deepEqual(await restoreCatalogSessions([started,future],null,now),[future]);
});

test('home skips a performance that started today even if it is the featured one', () => {
  const started = { repertoireId:id, startDateTime:'2026-12-20T17:00' };
  const later = { repertoireId:id, beginDateTime:'2026-12-20T18:00' };
  assert.deepEqual(homeCatalogSlice([started,later],1,now),[later]);
  assert.deepEqual(homeCatalogSlice([started],1,now),[]);
});
