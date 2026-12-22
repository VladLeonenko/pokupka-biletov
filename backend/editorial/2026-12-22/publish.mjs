// Run from backend after deploying images to uploads/images/art-1222.
// Default is a read-only preview. --undo only clears this release's URLs.
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

const rows = readFileSync(new URL('events.tsv', import.meta.url), 'utf8').trim().split('\n')
  .map(line => line.split('\t'));
assert.equal(new Set(rows.map(([id]) => id)).size, 47);
const ids = [], titles = [], urls = [];
for (const [id, name, title] of rows) {
  assert.match(id, /^[a-f0-9]{24}$/);
  assert.match(name, /^[a-z-]+$/);
  assert.ok(title && !/щелкунчик|большой театр/i.test(title));
  ids.push(id);
  titles.push(title);
  urls.push('/uploads/images/art-1222/' + name + '.webp');
}

export async function publish(pool, mode) {
  assert.ok(['--apply', '--undo', '--preview'].includes(mode));
  const undo = mode === '--undo';
  const source = 'unnest($1::text[], $2::text[], $3::text[]) AS art(id,title,url)';
  const where = `e.getbilet_external_id = art.id AND trim(e.title_manual) = art.title
    AND coalesce(e.venue_manual,'') !~* '(Большой театр|Большой Театр|большой театр|ГАБТ|bolshoi)'
    AND ${undo ? 'e.poster_url_web = art.url' : `e.poster_url_web IS NULL
      AND coalesce(trim(e.poster_url_manual),'') = ''
      AND coalesce(trim(e.banner_url_manual),'') = ''
      AND e.is_published AND NOT coalesce(e.storefront_hidden,false)`}`;
  const sql = mode === '--preview'
    ? `SELECT art.id FROM getbilet_events e, ${source} WHERE ${where}`
    : `UPDATE getbilet_events e SET poster_url_web = ${undo ? 'NULL' : 'art.url'}, updated_at = NOW()
       FROM ${source} WHERE ${where} RETURNING art.id`;
  return (await pool.query(sql, [ids, titles, urls])).rows.map(r => r.id);
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { default: pool } = await import('../../ticketDb.js');
  const mode = process.argv[2] || '--preview';
  try {
    if (mode === '--apply') {
      for (const url of new Set(urls)) {
        const image = readFileSync(new URL('../..' + url, import.meta.url));
        assert.equal(image.toString('ascii', 8, 12), 'WEBP');
      }
    }
    const result = await publish(pool, mode);
    console.log(mode, result.length, 'of', ids.length);
    if (mode === '--preview') console.log('Skipped', ids.filter(id => !result.includes(id)));
  } finally {
    await pool.end();
  }
}
