import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {recordEvent, funnelReport} from './funnel.js';

const sample = {visit:randomUUID(),repertoire:'concert',slug:'concert',device:'mobile',channel:'search',event:'view_event_page'};
test('browser cannot claim payment or send arbitrary fields as events',async()=>{
  for (const bad of [{event:'purchase'},{event:'constructor'},{slug:'a?phone=1'},{visit:'1'},{channel:'bad'}]) {
    assert.equal(await recordEvent(null,{...sample,...bad}),false);
  }
});
test('cohorts, retries, bank status, unpaid visits and separate leads', {skip:!process.env.TEST_PG_SOCKET}, async()=>{
  const db=new pg.Client({host:process.env.TEST_PG_SOCKET,port:54886,database:'postgres'});
  await db.connect();
  try {
    await db.query('BEGIN; CREATE SCHEMA funnel_fixture; SET LOCAL search_path=funnel_fixture; CREATE TABLE orders(payment_metadata jsonb, payment_status text, payment_checkout_url text, total_cents int,currency text, status text,created_at timestamptz default now())');
    await db.query(await readFile(new URL('funnel.sql',import.meta.url),'utf8'));
    for (const [slug,events] of Object.entries({
      good:['seat_selected','reserve_error','checkout_start'], reject:['payment_redirect'], no:['no_tickets'],
      lead:['no_tickets','no_ticket_submit'], live:[], closed:['form_incomplete'], late:['map_error','seat_selected'],
      refund:['payment_redirect'], lost:['payment_redirect'],
    })) {
      const row={...sample,slug,visit:randomUUID()};
      for (const event of [sample.event,sample.event,...events]) assert.ok(await recordEvent(db,{...row,event}));
      if (slug!=='live') await db.query("update ticket_funnel set touched=now()-interval '31 minutes' where visit=$1",[row.visit]);
      for (const status of ({good:['paid','failed'],reject:['failed'],refund:['refunded'],lost:['pending']}[slug]||[])) {
        await db.query("insert into orders values($1,$2,'test',100,'RUB','pending')",[{ticketVisit:row.visit,repertoireId:row.repertoire,ticketFailure:'REJECTED'},status]);
      }
    }
    await db.query("insert into orders values($1,'paid','test',100,'RUB','paid')",[{ticketVisit:randomUUID(),repertoireId:'blocked'}]);
    const rows=await funnelReport(db,'2001-01-01','2099-01-01');
    assert.deepEqual(Object.fromEntries(rows.map(r=>[r.slug,r.outcome])),{
      blocked:'paid',good:'paid',reject:'REJECTED',no:'no_tickets',lead:'no_ticket_submit',live:'active',closed:'form_incomplete',late:'unknown',refund:'refunded',lost:'unpaid',
    });
    assert.equal(rows.reduce((n,r)=>n+r.n,0),10);
    assert.deepEqual(await funnelReport(db,'2001-01-01','2001-01-02'),[]);
  } finally {await db.query('rollback');await db.end()}
});
