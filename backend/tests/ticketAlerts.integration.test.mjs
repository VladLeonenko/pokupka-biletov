// Run with node --experimental-test-module-mocks --test and ALERT_TEST_SOCKET
// pointing to a private, disposable PostgreSQL cluster. No .env is loaded.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import express from 'express';
import pg from 'pg';
import nodemailer from 'nodemailer';

const host = process.env.ALERT_TEST_SOCKET;
test('ticket alerts through HTTP, PostgreSQL and in-memory MIME transport', { skip: !host }, async t => {
  assert.match(host, /^\/(private\/)?tmp\/bv1315\.[a-zA-Z0-9]+$/);
  const schema = 'fixture_' + process.pid;
  const pool = new pg.Pool({ host, database: 'postgres', port: 5432, options: '-c search_path=' + schema });
  await pool.query('CREATE SCHEMA ' + schema);
  t.after(async () => {
    await pool.query('DROP SCHEMA ' + schema + ' CASCADE');
    await pool.end();
  });
  const sql = await readFile(new URL('../migrations-tickets/014_ticket_price_alerts.sql', import.meta.url), 'utf8');
  await pool.query('CREATE TABLE form_submissions(id int PRIMARY KEY); INSERT INTO form_submissions VALUES(1),(2)');
  await pool.query(sql);
  const messages = [];
  let fail = false, rows = [], pending;
  const spool = nodemailer.createTransport({ streamTransport: true, buffer: true });
  mock.module('../ticketDb.js', { defaultExport: pool });
  mock.module('../services/repertoireStorefrontAccess.js', { namedExports: {
    getRepertoireStorefrontAccess: async () => ({ allowed:true }),
    assertRepertoireStorefrontAccess: async () => {}, RepertoireNotAvailableError: class extends Error {}
  } });
  mock.module('../services/getbiletOffersPublic.js', { namedExports: {
    getPublicOffersForRepertoire: async () => {
      if (pending) await pending();
      return { payload: { Success: true, ResultData: rows } };
    }
  } });
  mock.module('nodemailer', { defaultExport: { createTransport: () => ({
    async sendMail(mail) {
      if (fail) throw new Error('test SMTP failure');
      const result = await spool.sendMail(mail);
      assert.match(result.message.toString(), /multipart\/alternative/);
      messages.push(mail);
    }
  }) } });
  Object.assign(process.env, { SITE_URL:'https://shop.invalid', EMAIL_HOST:'smtp.invalid', EMAIL_USER:'test@example.invalid',
    EMAIL_PASS:'fixture', UNISENDER_API_KEY:'', CRON_SECRET:'fixture' });
  const { registerTicketPriceAlertRoutes } = await import('../routes/ticketPriceAlerts.js');
  const app = express(), router = express.Router();
  registerTicketPriceAlertRoutes(router);
  app.use('/api/bilet', express.json(), router);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const subscribe = async (extra = {}) => {
    const response = await fetch(origin + '/api/bilet/price-alert', {
      method:'POST', headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ email:' Test@Example.invalid ', repertoireId:'fixture', ticketPath:'/ticket/example', ...extra })
    });
    const data = await response.json();
    assert.equal(response.status, 200, data.error);
    return data.created;
  };
  const check = () => fetch(origin + '/api/bilet/cron/check-price-alerts', { headers:{'x-cron-secret':'fixture'} }).then(r => r.json());
  const query = async sql => (await pool.query(sql)).rows;
  const list = () => query('SELECT * FROM ticket_price_alerts');
  const future = new Date(Date.now()+86400000).toISOString();
  const offer = { EventDateTime:future, AgentPrice:5100, SeatList:[1,2], Sector:'Партер' };
  const results = await Promise.all(Array.from({length:12}, () => subscribe()));
  assert.equal(results.filter(Boolean).length,1);
  await pool.query(sql);
  assert.equal((await list()).length,1);
  assert.equal((await list())[0].email,'test@example.invalid');
  assert.equal((await check()).notified,0);
  rows = [{...offer,EventDateTime:'2020-01-01T12:00'}, {...offer,SeatList:[]}, {...offer,IsSoldOut:true}];
  assert.equal((await check()).notified,0);
  rows = [offer];
  assert.equal(await subscribe({ email:'test@example.invalid' }),false);
  fail = true;
  assert.equal((await check()).errors,1);
  assert.equal((await list())[0].notify_count,0);
  fail = false;
  const runs = await Promise.all([check(),check(),check()]);
  assert.equal(runs.reduce((n,r) => n+r.notified,0),1);
  assert.equal((await check()).notified,0);
  assert.equal(messages.length,1);
  const mail = messages[0];
  assert.equal(mail.to,'test@example.invalid');
  assert.match(mail.text,/Появились билеты/);
  assert.match(mail.text,/5\s100 ₽.*мест: 2/);
  assert.match(mail.html,/https:\/\/shop.invalid\/ticket\/example/);
  const url = new URL(mail.text.split('Отписаться: ')[1]);
  assert.ok(mail.html.includes(url.href));
  const unsubscribe = async () => (await fetch(origin + url.pathname)).status;
  assert.equal(await unsubscribe(),200);
  assert.equal(await unsubscribe(),404);
  assert.equal((await check()).checked,0);
  assert.equal((await list())[0].active,false);
  rows = [];
  await subscribe();
  assert.equal(await unsubscribe(),404);
  assert.equal((await list()).length,1);
  const token = (await list())[0].unsubscribe_token;
  rows = [offer];
  pending = async () => {
    await fetch(origin + '/api/bilet/price-alert/unsubscribe/' + token);
  };
  assert.equal((await check()).notified,0);
  pending = null;
  assert.equal(messages.length,1);
  await subscribe({maxPriceRub:5000,sessionDateTime:future,zoneFilter:'Партер'});
  await subscribe({maxPriceRub:5000,sessionDateTime:future,zoneFilter:'партер'});
  assert.equal((await list()).length,2);
  assert.equal((await check()).notified,0);
  rows = [{...offer,AgentPrice:4900}];
  assert.equal((await check()).notified,1);
  assert.equal(messages.length,2);
  assert.deepEqual(await query('SELECT * FROM form_submissions ORDER BY id'),[{id:1},{id:2}]);
});
