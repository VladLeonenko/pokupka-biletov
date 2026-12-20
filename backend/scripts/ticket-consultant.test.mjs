import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consult, optionsFor } from '../lib/ticketConsultant.js';
import { replyToClient } from '../lib/chatSalesReply.js';

const event = { id: 'abc', slug: 'test', title: 'Тестовый концерт' };
const now = Date.parse('2026-12-20T21:15:00Z');
const raw = '2026-12-22T19:00:00+03:00';
const row = {
  Id: 'O1',
  Sector: 'Партер',
  Row: '3',
  SeatList: ['7', '5', '6'],
  AgentPrice: '3500',
  NominalPrice: 12,
  EventDateTime: raw,
};
const offers = (...rows) => ({
  meta: { cache: 'force' },
  context: {},
  payload: { Success: true, ResultData: rows },
});
const deps = {
  catalog: async () => [event],
  inventory: async () => offers(row),
  support: (t) => (t.includes('возврат') ? 'Помощь с возвратом' : null),
};
const ask = (message, previous, extra) =>
  consult({ now, pageUrl: '/ticket/test', ...deps, message, previous, ...extra });

test('one question at a time, remembers budget, Moscow date and adjacent seats', async () => {
  const a = await ask('Подобрать билеты на завтра, до 7 000 на всех');
  assert.equal(a.state.step, 'count');
  const b = await ask('Два места рядом', a.state);
  assert.equal(b.state.date, '2026-12-22');
  assert.equal(b.state.budget, 7000);
  assert.equal(b.state.total, 7000);
  assert.match(b.text, /ряд 3 · места 5, 6/);
  assert.equal(b.links[0].href, '/ticket/test?eventDateTime=' + encodeURIComponent(raw));
});
test('preserves preferences across catalog navigation and answers price first', async () => {
  const a = await ask('Два места рядом', {}, { pageUrl: '/events' });
  assert.equal(a.state.step, 'event');
  assert.equal((await ask('Тестовый концерт', a.state)).state.total, 7000);
  const price = await ask('Сколько стоит билет?', {}, { pageUrl: '/events', catalog: deps.catalog });
  assert.equal(price.state.step, 'event');
  assert.match((await ask('Цена?')).text, /3.500/);
});
test('ambiguous event title produces choices without reading inventory', async () => {
  const result = await ask(
    'Хочу на Щелкунчик',
    {},
    {
      pageUrl: '/events',
      catalog: async () => [
        { id: '1', slug: 'a', title: 'Щелкунчик в театре' },
        { id: '2', slug: 'b', title: 'Щелкунчик на льду' },
      ],
    },
  );
  assert.equal(result.links.length, 2);
});
test('date and time in page, override, date alternative rechecked on yes', async () => {
  const a = await ask('2 билета', {}, { pageUrl: '/ticket/test?eventDateTime=2026-12-23T12%3A00%3A00' });
  assert.equal(a.state.step, 'alternative');
  const b = await ask('Да, на другой сеанс', a.state);
  assert.equal(b.state.raw, raw);
  assert.equal(b.state.time, '19:00');
  const c = await ask('на 22 декабря 2026 в 19:00', b.state);
  assert.equal(c.state.total, 7000);
});
test('total vs unit budget, objections and flexible dates', async () => {
  const a = await ask('2 билета до 5 тыс за оба на 22.12');
  assert.equal(a.state.step, 'budget');
  assert.equal(a.links, undefined);
  const b = await ask('На любую дату', a.state, {
    inventory: async () => offers(row, { ...row, EventDateTime: '2026-12-25T18:00', AgentPrice: 2000 }),
  });
  assert.equal(b.state.total, 4000);
  const c = await ask('2 билета по 4к');
  assert.equal(c.state.total, 7000);
  assert.equal((await ask('Дорого', c.state)).state.step, 'budget');
});
test('price and stock are refreshed before purchase, withdrawn offer never repeated', async () => {
  const a = await ask('2 билета');
  const b = await ask('Беру', a.state, { inventory: async () => offers({ ...row, AgentPrice: 4500 }) });
  assert.equal(b.state.total, 9000);
  assert.match(b.text, /Обновил/);
  const c = await ask('беру', b.state, { inventory: async () => offers() });
  assert.equal(c.state.step, 'manager');
  assert.equal(c.links, undefined);
  assert.doesNotMatch(c.text, /9000|9.000/);
});
test('seats never combined across rows, gaps or repeated numbers', async () => {
  for (const seats of [['1', '3'], ['1', '1'], [], ['x', 'y']]) {
    const a = await ask(
      '2 места рядом',
      {},
      { inventory: async () => offers({ ...row, SeatList: seats }, { ...row, Row: '4', SeatList: ['2'] }) },
    );
    assert.equal(a.state.step, 'manager');
  }
});
test('sector request filters cheaper options', async () => {
  const a = await ask(
    '2 билета на балконе',
    {},
    { inventory: async () => offers(row, { ...row, AgentPrice: 4000, Sector: 'Балкон' }) },
  );
  assert.equal(a.state.total, 8000);
});
test('rejects stale, local, cancelled, past, invalid and sold-out offers', async () => {
  for (const data of [
    { ...offers(row), meta: { cache: 'manual_stale' } },
    { ...offers(row), context: { eventStatus: 'EventCancelled' } },
    { ...offers(row), context: { isSoldOut: true } },
    offers({ ...row, LocalOffer: true }),
    offers({ ...row, IsSoldOut: true }),
    offers({ ...row, AgentPrice: 0 }),
    offers({ ...row, EventDateTime: '2020-01-01T10:00' }),
    offers({ ...row, RepertoireId: 'wrong' }),
  ]) {
    assert.equal((await ask('2 билета', {}, { inventory: async () => data })).state.step, 'manager');
  }
});
test('support, explicit handoff and reservation never call supplier', async () => {
  const no = { inventory: () => assert.fail() };
  assert.equal((await ask('Возврат', {}, no)).state.step, 'support');
  const hand = await ask('Позвать менеджера', {}, no);
  assert.equal(hand.state.step, 'manager');
  assert.equal(await ask('есть 2 билета?', hand.state, no), null);
  assert.equal((await ask('забронируйте 2 места', {}, no)).state.step, 'manager');
});
test(
  'concurrency and timeouts with an isolated PostgreSQL schema',
  { skip: !process.env.CHAT_FIXTURE_SOCKET },
  async () => {
    const { default: pg } = await import('pg');
    const { randomBytes } = await import('node:crypto');
    const schema = 'chat_fixture_' + randomBytes(8).toString('hex');
    const db = new pg.Pool({
      host: process.env.CHAT_FIXTURE_SOCKET,
      port: 54839,
      database: 'postgres',
      options: '-c search_path=' + schema,
    });
    try {
      await db.query('CREATE SCHEMA ' + schema);
      await db.query(`CREATE TABLE chats(id int PRIMARY KEY,status text,assigned_to int);
    CREATE TABLE chat_messages(id serial PRIMARY KEY,chat_id int,sender_type text,message_text text,message_type text,is_bot_message boolean,metadata jsonb,created_at timestamptz DEFAULT now());
    INSERT INTO chats VALUES(1,'active',null),(2,'active',null),(3,'active',null),(4,'active',1);`);
      const send = async (id, type = 'client') =>
        (
          await db.query(
            'INSERT INTO chat_messages(chat_id,sender_type,message_text,metadata) VALUES($1,$2,\'2 билета\',\'{"pageUrl":"/ticket/test"}\') RETURNING *',
            [id, type],
          )
        ).rows[0];
      const services = { ...deps, now };
      const m = await send(1);
      const results = await Promise.all([replyToClient(db, m, services), replyToClient(db, m, services)]);
      assert.equal(results.filter(Boolean).length, 1);
      assert.equal(results.find(Boolean).metadata.sales.total, 7000);
      const slow = await send(2);
      const timeout = await replyToClient(
        db,
        slow,
        { ...services, inventory: () => new Promise(() => {}) },
        25,
      );
      assert.equal(timeout.metadata.sales.step, 'manager');
      assert.equal(await replyToClient(db, await send(2), services), null);
      const racing = await send(3);
      const result = await replyToClient(db, racing, {
        ...services,
        inventory: async () => {
          await send(3, 'admin');
          return offers(row);
        },
      });
      assert.equal(result, null);
      assert.equal(await replyToClient(db, await send(3), services), null);
      assert.equal(await replyToClient(db, await send(4), services), null);
    } finally {
      await db.query('DROP SCHEMA ' + schema + ' CASCADE');
      await db.end();
    }
  },
);
test('another option stays selected for the next price check', async () => {
  const extra = { inventory: async () => offers(row, { ...row, Row: '8', Id: 'O2', AgentPrice: 4200 }) };
  const first = await ask('Два билета 22 декабря 2026 до 9000 за два', {}, extra);
  assert.equal(first.state.budget, 9000);
  assert.ok(first.suggestions.includes('Другой вариант'));
  const next = await ask('Другой вариант', first.state, extra);
  assert.equal(next.state.total, 8400);
  const verified = await ask('Беру', next.state, extra);
  assert.equal(verified.state.total, 8400);
  assert.match(verified.text, /ряд 8/);
});
test('date clarification and failed refresh retain the manager brief', async () => {
  const a = await ask('Два билета в субботу');
  assert.equal(a.state.step, 'date');
  const b = await ask('22 декабря', a.state, {
    inventory: async () => {
      throw Error('offline');
    },
  });
  assert.equal(b.state.step, 'manager');
  assert.equal(b.state.count, 2);
  assert.equal(b.state.date, '2026-12-22');
  assert.equal(b.state.title, event.title);
});

const big = {
  id: 'novogodniy-balet-chaykovskogo-2026-12',
  title: 'Щелкунчик',
  venue: 'Большой театр — Историческая сцена',
  slug: 'schelkunchik-bolshoy',
};
const prepaid = {
  pageUrl: '/ticket/' + big.slug,
  catalog: async () => [
    big,
    { ...big, id: 'other', venue: 'Другой театр', slug: 'nut' },
    { ...big, title: 'Кармен', id: 'carmen' },
  ],
  inventory: async () => {
    throw Error('must not fetch');
  },
  support: () => 'Билет придёт после оплаты через 24 часа',
};
function verifyPreorder(answer) {
  assert.match(answer.text, /предзаказы по предоплате/);
  assert.match(answer.text, /только после успешного выкупа/);
  assert.match(answer.text, /гарантировать билеты, сектор, ряд или места рядом нельзя/);
  assert.doesNotMatch(
    answer.text,
    /₽|\d|партер|балкон|уточнит менеджер|закреп|пришлём|наличии|брон|в продаже|рядом будут/i,
  );
  assert.equal(answer.links, undefined);
  assert.equal(answer.state.total, undefined);
  assert.equal(answer.state.place, undefined);
  assert.equal(answer.state.raw, undefined);
}
test('Большой: предоплата, в том числе из афиши и при переходе из вопроса о площадке', async () => {
  const config = { ...prepaid, pageUrl: '/events', support: () => null };
  const intro = await ask('Что есть в Большом театре?', {}, config);
  assert.equal(intro.state.step, 'venue');
  const first = await ask('На Щелкунчика 22 декабря есть билеты?', intro.state, config);
  verifyPreorder(first);
  const two = await ask('Два места рядом, до 180 000 на двоих', first.state, config);
  assert.match(two.text, /Места рядом можно указать как пожелание/);
  assert.equal(two.links, undefined);
  assert.equal(two.state.total, undefined);
  assert.equal(two.state.count, 2);
  assert.equal(two.state.date, '2026-12-22');
  assert.equal(two.state.budget, 180000);
  assert.equal(two.state.together, true);
  assert.equal((await ask('да', two.state, config)).state.step, 'manager');
  verifyPreorder(await ask('Нужны два билета на Щелкунчика в Большом театре', {}, config));
  assert.equal((await ask('Щелкунчик', {}, config)).state.step, 'clarifyVenue');
});
test('Предзаказ не обращается к остаткам и не получает обычный ответ об оплате', async () => {
  let calls = 0;
  for (const slug of [big.slug, big.id, 'shelkunchik-bolshoi', 'shelkunchik-bolshoi-teatr']) {
    for (const text of [
      'Подобрать билеты',
      'Два места рядом',
      'Сколько стоит партер?',
      'Беру',
      'Билеты точно будут?',
      'Не пришёл билет',
      'Я уже оплатил предзаказ',
      'Есть балкон?',
      'Проверить ещё раз',
      'Когда пришлете билеты?',
    ]) {
      verifyPreorder(
        await ask(
          text,
          {},
          {
            ...prepaid,
            pageUrl: '/ticket/' + slug + '?eventDateTime=' + encodeURIComponent(raw),
            inventory: async () => {
              calls++;
              return offers(row);
            },
          },
        ),
      );
    }
  }
  assert.equal(calls, 0);
  for (const cache of ['local_fixed', 'force', 'bypass'])
    assert.deepEqual(optionsFor(big, { ...offers(row), meta: { cache } }, { count: 2 }, now), []);
});
test('Старое предложение аннулируется при следующей реплике, пожелания остаются', async () => {
  const previous = { eventId: big.id, step: 'offer', place: 'Партер|1|1|2', total: 999, raw, count: 2 };
  for (const text of ['Беру', 'Проверить ещё раз', 'Оплатил, где билеты?', 'Рядом?']) {
    const result = await ask(text, previous, { ...prepaid, pageUrl: '/events' });
    verifyPreorder(result);
    assert.equal(result.state.count, 2);
  }
  const manager = await ask('Позвать менеджера', previous, prepaid);
  assert.equal(manager.state.step, 'manager');
  assert.equal(await ask('Беру', manager.state, prepaid), null);
});

test('Предоплата: старое описание не обещает выдачу после оплаты, другие события не меняются',async()=>{
  const {preorderDescription}=await import('../lib/nutcrackerPreorder.js');
  const text='Семьям с детьми от шести лет и гостям Москвы: даты и зоны видны сразу, а электронный билет приходит на почту после оплаты.';
  const pack={totalChars:text.length,sections:[{paragraphs:[text]}]};
  const updated=preorderDescription(big.id,pack);
  assert.match(updated.sections[0].paragraphs[0],/гарантировать места рядом нельзя/);
  assert.equal(updated.sections[0].paragraphs[0].length,updated.totalChars);
  assert.equal(preorderDescription('other',pack),pack);
  assert.equal(pack.sections[0].paragraphs[0],text);
  assert.deepEqual(preorderDescription(big.id,updated),updated);
});
