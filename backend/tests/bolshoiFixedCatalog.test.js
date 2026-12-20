import test from 'node:test';
import assert from 'node:assert/strict';
import { isNutcrackerCatalog } from '../lib/bolshoiFixedCatalog.js';

test('only the dedicated fixed-price catalog can bypass supplier refresh', () => {
  const id = 'novogodniy-balet-chaykovskogo-2026-12';
  const row = {Id:id+'-fixture', LocalOffer:true, ManualOffer:true, AgentPrice:'100'};
  const data = {Success:true, ResultData:[row]};
  assert.equal(isNutcrackerCatalog(id,data),true);
  assert.equal(isNutcrackerCatalog('another-show',data),false);
  assert.equal(isNutcrackerCatalog(id,{...data,Success:false}),false);
  assert.equal(isNutcrackerCatalog(id,{...data,ResultData:[]}),false);
  for (const change of [{Id:'another'}, {LocalOffer:false}, {ManualOffer:false}, {AgentPrice:'0'}]) {
    assert.equal(isNutcrackerCatalog(id,{...data,ResultData:[row,{...row,...change}]}),false);
  }
});

import { ticketPageSessions } from '../lib/ticket-page-sessions.js';

test('local tariff only prices the selected future performance and available seats', () => {
  const next = '2026-12-23T16:00:00.000Z';
  const row = { EventDateTime:next, SeatList:['1'], AgentPrice:'80000' };
  const offers = { Success:true, ResultData:[
    {...row, EventDateTime:'2026-12-19T16:00:00.000Z'},
    {...row, AgentPrice:'1', IsSoldOut:true},
    {...row, EventDateTime:'2026-12-24T16:00:00.000Z', AgentPrice:'65000'},
    row,
  ] };
  const page = ticketPageSessions({context:{beginDateTime:next}, offers, cache:'local_fixed'}, Date.parse('2026-12-20T08:00:00Z'));
  assert.equal(page.scopedToSession,next);
  assert.deepEqual(page.offersPayload.ResultData,[row]);
  assert.equal(page.seoEvent.offers.lowPrice,80000);
});
