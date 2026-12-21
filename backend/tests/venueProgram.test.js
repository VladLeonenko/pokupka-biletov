import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendProgram, indexPrograms, venueProgram } from '../lib/venue-program.js';
import { buildStaticLandingSsrHtml } from '../lib/ticket-ssr-html.js';

const row = { PlaceName: 'РАМТ', publicSlug: 'demo-ramt', repertoireId: '1', title: 'Волна & <театр>' };
test('venue links match the public venue, one path per show and no private paths', () => {
  const index = indexPrograms([row, row, { ...row, publicSlug: undefined },
    { ...row, publicSlug: '../other' }, { ...row, PlaceName: 'Большой театр' },
    { ...row, title: 'Щелкунчик', publicSlug: 'nut' }]);
  assert.equal(index.size, 1);
  assert.equal(index.get('ramt').size, 1);
  const items = appendProgram([], index.get('ramt'));
  const html = buildStaticLandingSsrHtml({ path: '/events/venue/ramt', events: items });
  assert.equal(html.match(/href="\/ticket\/demo-ramt"/g)?.length, 1);
  assert.ok(html.includes('Волна &amp; &lt;театр&gt;'));
});
test('existing paths and identifiers take precedence', () => {
  const events = [{ id: '2', path: '/ticket/demo-ramt' }, { id: '3', path: '/ticket/old' }];
  const index = indexPrograms([row, { ...row, repertoireId: '3', publicSlug: 'other' }]);
  assert.deepEqual(appendProgram(events, index.get('ramt')), events);
  assert.equal(appendProgram(events), events);
});
test('concurrent venue renders use one shared request and ignore other venues', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ actions: [row] }) }));
  assert.equal(await venueProgram('bolshoy-teatr'), undefined);
  assert.equal(request.mock.callCount(), 0);
  const [a, b] = await Promise.all([venueProgram('ramt'), venueProgram('ramt')]);
  assert.equal(a.size, 1);
  assert.equal(a, b);
  assert.equal(await venueProgram('ramt'), a);
  assert.equal(request.mock.callCount(), 1);
});
test('failure leaves the original links available', async t => {
  const fresh = await import('../lib/venue-program.js?unavailable');
  t.mock.method(globalThis, 'fetch', async () => { throw Error('timeout'); });
  const events = [{ id: '1', path: '/ticket/existing' }];
  assert.equal(appendProgram(events, await fresh.venueProgram('ramt')), events);
});
