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
  assert.match(answer.text, /Гарантируем выбранный уровень мест/);
  assert.match(answer.text, /Сам выкуп и места рядом заранее не гарантируем/);
  assert.doesNotMatch(
    answer.text,
    /₽|\d|уточнит менеджер|закреп|пришлём|наличии|брон|в продаже|рядом будут/i,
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

test('Предоплата: старое описание не обещает выдачу после оплаты, другие события не меняются', async () => {
  const { preorderDescription } = await import('../lib/nutcrackerPreorder.js');
  const text =
    'Семьям с детьми от шести лет и гостям Москвы: даты и зоны видны сразу, а электронный билет приходит на почту после оплаты.';
  const pack = { totalChars: text.length, sections: [{ paragraphs: [text] }] };
  const updated = preorderDescription(big.id, pack);
  assert.match(updated.sections[0].paragraphs[0], /гарантировать места рядом нельзя/);
  assert.equal(updated.sections[0].paragraphs[0].length, updated.totalChars);
  assert.equal(preorderDescription('other', pack), pack);
  assert.equal(pack.sections[0].paragraphs[0], text);
  assert.deepEqual(preorderDescription(big.id, updated), updated);
});

const nut = {
  sessions: [raw],
  ...big,
  address: 'Театральная пл., 1',
  subtitle: '6+',
  facts: [{ label: 'Музыка', value: 'Пётр Чайковский' }],
};
const otherNut = {
  ...big,
  id: 'kremlin',
  slug: 'schelkunchik-kremlevskiy-dvorets',
  venue: 'Кремлевский дворец',
  address: 'Адрес Кремля',
};
const drama = {
  sessions: [raw],
  ...event,
  title: 'Гамлет',
  slug: 'gamlet-mht',
  venue: 'МХТ им. Чехова',
  genre: 'Спектакль · Трагедия · 16+',
  facts: [{ label: 'Режиссёр', value: 'Режиссёр из карточки' }],
};
const opera = {
  sessions: [raw],
  title: 'Евгений Онегин',
  id: 'opera',
  slug: 'evgeniy-onegin-bolshoy',
  venue: big.venue,
  subtitle: '12+',
};
const shows = [
  nut,
  otherNut,
  drama,
  opera,
  { ...opera, id: 'stage', slug: 'evgeniy-onegin-vahtangova', venue: 'Театр им. Вахтангова', genre: 'Опера' },
];
const guide = (message, previous = {}, pageUrl = '/events', extra = {}) =>
  ask(message, previous, { pageUrl, catalog: async () => shows, ...extra });

test('Уровень гарантирован, точный ряд и соседство неизвестны, на балконах только первые ряды', async () => {
  const a = await guide('Щелкун в ГАБТ, пару мест в амфике рядышком');
  verifyPreorder(a);
  assert.equal(a.state.zone, 'амфитеатр');
  assert.equal(a.state.count, 2);
  assert.equal(a.state.together, true);
  const b = await guide('На балконе какой ряд?', a.state);
  assert.match(b.text, /только первые ряды/);
  assert.match(b.text, /Стараемся выкупить лучшие места/);
  assert.match(b.text, /только после успешного выкупа/);
  assert.doesNotMatch(b.text, /ряд [0-9]|места будут|сектор не гарантируем/);
  assert.equal(b.state.zone, 'амфитеатр');
  const c = await guide('Тогда хочу балкон', b.state);
  assert.equal((await guide('Беру', c.state)).state.zone, 'балкон');
});
test('Предзаказ не мешает узнать возраст, адрес и композитора', async () => {
  const a = await guide('Щелкунчик в ГАБТ, чей это балет, кто композитор?');
  assert.match(a.text, /Чайковский/);
  const b = await guide('А возраст и адрес?', a.state);
  assert.match(b.text, /6\+/);
  assert.match(b.text, /Театральная/);
  assert.equal(b.state.step, 'preorder');
  assert.equal((await guide('Пустят с ребенком 5 лет?', b.state)).state.step, 'manager');
});
test('Кремль отделён от Большого при уточнении площадки', async () => {
  const start = await guide('Щелкунчик');
  const reply = await guide('В ГКД, какой адрес?', start.state);
  assert.equal(reply.state.eventId, otherNut.id);
  assert.match(reply.text, /Адрес Кремля/);
  assert.doesNotMatch(reply.text, /предоплат/);
});
test('Репертуар различает произведение и постановку, не доверяет одиночной метке', async () => {
  assert.match((await guide('Евгений Онегин в Большом, это опера?')).text, /— опера/);
  assert.match((await guide('Евгений Онегин у Вахтангова, это опера?')).text, /— спектакль/);
  assert.match((await guide('Кто режиссёр Гамлета?', {}, '/ticket/gamlet-mht')).text, /из карточки/);
});
test('Подбор по интересам, выбор номером и уточнение без повторного ввода названия', async () => {
  const a = await guide('Что посоветуете для первого похода в театр?');
  assert.equal(a.links.length, 2);
  const b = await guide('Второй', a.state);
  assert.equal(b.state.eventId, opera.id);
  assert.equal(b.state.count, undefined);
  assert.match((await guide('Про что?', b.state)).text, /Татьяны/);
  const c = await guide('Хочу на балет в Большой');
  assert.equal(c.links.length, 1);
  assert.equal((await guide('Щелкунчик', c.state)).state.step, 'preorder');
});
test('Семейный подбор не предлагает неподходящий или неизвестный возраст', async () => {
  const a = await guide('Что посмотреть с детьми?');
  assert.equal(a.state.step, 'childAge');
  const b = await guide('7', a.state);
  assert.deepEqual(
    b.links.map((x) => x.href),
    ['/ticket/' + nut.slug],
  );
  assert.equal(b.state.count, undefined);
  assert.match(b.text, /6\+/);
  assert.equal((await guide('5 лет', a.state)).state.step, 'manager');
  assert.equal((await guide('Что посмотреть с ребенком 5 лет?')).state.step, 'manager');
});
test('Справка без обращения к остаткам и возврат к подбору с тем же количеством', async () => {
  let calls = 0;
  const inventory = async () => {
    calls++;
    return offers(row);
  };
  const a = await guide(
    'Пара мест на завтра. Чем отличается партер от амфитеатра?',
    {},
    '/ticket/gamlet-mht',
    { inventory },
  );
  assert.match(a.text, /Амфитеатр/);
  assert.match(a.text, /Партер/);
  assert.equal(a.state.zone, undefined);
  assert.equal(calls, 0);
  const b = await guide('Давайте партер', a.state, '/ticket/gamlet-mht', { inventory });
  assert.equal(b.state.total, 7000);
  assert.equal(calls, 1);
});
test('Словарь не превращает вопрос в обещание видимости или наличия', async () => {
  for (const word of [
    'бенуар',
    'кордебалет',
    'либретто',
    'галёрка',
    'антракт',
    'бельэтаж',
    'капустник',
    'суртитры',
  ]) {
    const a = await guide('Что такое ' + word + '?');
    assert.match(a.text, new RegExp(word, 'i'));
    assert.equal(a.links, undefined);
  }
});
test('Противоречивый возраст, точный состав, длительность и условия входа требуют проверки', async () => {
  for (const text of [
    'Со скольки лет?',
    'Кто играет сегодня?',
    'Сколько длится спектакль?',
    'Есть ли антракт?',
    'Пустят с ребенком?',
    'Можно без билета?',
  ]) {
    const a = await guide(text, {}, '/ticket/gamlet-mht', {
      catalog: async () => [{ ...drama, subtitle: '6+' }],
    });
    assert.equal(a.state.step, 'manager');
    assert.doesNotMatch(a.text, /6\+|16\+/);
  }
});

test('Семантический подбор ограничен опубликованными постановками, поддерживает продолжение', async () => {
  const comedy = {
    ...drama,
    id: 'comedy',
    slug: 'mademuazel-nitush-vahtangova',
    title: 'Мадемуазель Нитуш',
    venue: 'Театр им. Вахтангова',
  };
  const predict = async () => ({ intent: 'laugh', score: 0.8, margin: 0.2 });
  const config = { catalog: async () => [...shows, comedy], predict };
  const a = await guide('Очень хочется посмеяться от души', {}, '/events', config);
  assert.deepEqual(
    a.links.map((x) => x.href),
    ['/ticket/' + comedy.slug],
  );
  const b = await guide('Первый', a.state, '/events', config);
  assert.equal(b.state.eventId, comedy.id);
  const c = await guide('Что там за история, только не спойлерите', b.state, '/events', {
    ...config,
    predict: async () => ({ intent: 'story', score: 0.8, margin: 0.2 }),
  });
  assert.match(c.text, /воспитанница/i);
  assert.equal(c.state.eventId, comedy.id);
});
test('Предоплата и гарантия уровня сохраняются для вопросов о видимости', async () => {
  const a = await guide('Хочу видеть мимику артистов', {}, '/ticket/' + nut.slug, {
    predict: async () => ({ intent: 'faces', score: 0.8, margin: 0.1 }),
  });
  assert.match(a.text, /мимику/);
  assert.match(a.text, /Гарантируем выбранный уровень/);
  assert.match(a.text, /после успешного выкупа/);
  assert.equal(a.state.step, 'preorder');
  assert.equal(a.links, undefined);
});
test('Модель не изменяет заказ, цену и наличие, не получает контакты', async () => {
  let called = 0;
  const predict = async () => {
    called++;
    return { intent: 'laugh', score: 1, margin: 1 };
  };
  for (const q of [
    'Два билета в партер на завтра',
    'Беру, телефон +7 000 000 00 00',
    'Когда пришлете мой заказ?',
    'Моя почта test@example.com',
  ]) {
    await guide(q, {}, '/events', { predict });
  }
  assert.equal(called, 0);
  const a = await ask('Два билета на завтра', {}, { predict });
  assert.equal(a.state.total, 7000);
});
test('Сбой ИИ, слабое совпадение и неизвестный ответ безопасно возвращают обычный сценарий', async () => {
  const q = 'Что есть в Большом театре?';
  for (const result of [
    null,
    { intent: 'laugh', score: 0.99, margin: 0.1 },
    { intent: 'view', score: 0.1, margin: 0 },
    { intent: '__proto__', score: 1, margin: 1 },
    new Error('offline'),
  ]) {
    const a = await guide(q, {}, '/events', {
      predict: async () => {
        if (result instanceof Error) throw result;
        return result;
      },
    });
    assert.equal(a.state.step, 'venue');
  }
});
test('В рекомендациях только будущие сеансы с подходящей датой, кэш не подтверждает наличие', async () => {
  const catalog = async () => [
    { ...nut, sessions: ['2026-10-28T15:00:00Z'] },
    { ...otherNut, sessions: [] },
    opera,
  ];
  const a = await guide('Что посоветуете на завтра?', {}, '/events', { catalog });
  assert.deepEqual(
    a.links.map((x) => x.href),
    ['/ticket/' + opera.slug],
  );
  assert.doesNotMatch(a.text, /в наличии|₽/);
  for (const q of ['Что посоветуете на сегодня?', 'Что посоветуете на 27 декабря?']) {
    const b = await guide(q, {}, '/events', { catalog });
    assert.equal(b.links, undefined);
  }
});
test('Вопрос о сцене не является запросом цены или остатков', async () => {
  let inventoryCalls = 0;
  const a = await guide('А кто будет на сцене в этот вечер?', {}, '/ticket/gamlet-mht', {
    inventory: async () => {
      inventoryCalls++;
    },
  });
  assert.equal(inventoryCalls, 0);
  assert.match(a.text, /Состав/);
});
