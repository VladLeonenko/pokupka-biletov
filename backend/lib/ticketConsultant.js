import { nutcrackerId as fixedId } from './nutcrackerPreorder.js';
import { ticketInstant } from '../utils/ticketInstant.js';
import { filterPublicOffersPayload } from '../utils/filterPublicOffersPayload.js';

const normalize = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^а-яa-z0-9]+/g, ' ')
    .trim();
const money = (n) => n.toLocaleString('ru-RU') + ' ₽';
const moscow = (time) => new Date(time + 3 * 3600000).toISOString();
const months = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
const dayLabel = (time) =>
  new Date(time).toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });

function requestedDate(text, now) {
  const relative = text.match(/послезавтра|завтра|сегодня/)?.[0];
  if (relative)
    return moscow(now + ['сегодня', 'завтра', 'послезавтра'].indexOf(relative) * 86400000).slice(0, 10);
  const match = text.match(
    /(?:^|\s)(\d{1,2})(?:[./](\d{1,2})|\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря))(?:[./ ](20\d\d))?(?!\d)/,
  );
  if (!match) return;
  const month = Number(match[2]) || months.indexOf(match[3]) + 1;
  const md = String(month).padStart(2, '0') + '-' + match[1].padStart(2, '0');
  const today = moscow(now);
  return (match[4] || Number(today.slice(0, 4)) + Number(md < today.slice(5, 10))) + '-' + md;
}

function preferences(text, previous, now) {
  const state = { ...previous };
  const date = requestedDate(text, now);
  const time = text.match(/(?:^|\s)([01]?\d|2[0-3]):([0-5]\d)/);
  if (date || /любая дата|любую дату|другие даты|ближайш|другую дату|любой день/.test(text)) {
    state.date = date;
    delete state.time;
  }
  if (time) state.time = time[1].padStart(2, '0') + ':' + time[2];
  if (previous.step === 'alternative' && /^(да|подойд|давайте|соглас)/.test(text) && !date && !time) {
    const stamp = moscow(ticketInstant(previous.alternative));
    state.date = stamp.slice(0, 10);
    state.time = stamp.slice(11, 16);
  }
  const qty =
    text.match(/(?:^|\s)(\d{1,2})\s*(?:билет|мест|человек|шт|взросл|рядом)/) ||
    text.match(/^(\d{1,2})\s+(?:на|до|в|завтра|сегодня|послезавтра)/) ||
    text.match(/^(\d{1,2})[.!?]?$/);
  const words = {
    один: 1,
    одно: 1,
    одна: 1,
    двое: 2,
    два: 2,
    две: 2,
    двоих: 2,
    вдвоем: 2,
    трое: 3,
    троих: 3,
    три: 3,
    четыре: 4,
    четверых: 4,
    пять: 5,
    шесть: 6,
  };
  const word = normalize(text)
    .split(' ')
    .find((w) => Object.hasOwn(words, w));
  if (qty || word) state.count = qty ? Number(qty[1]) : words[word];
  if (/^(один|одно|одна|два|две|три|четыре|пять|шесть) тысяч/.test(text)) {
    state.count = previous.count;
    text = text.replace(word, String(words[word]));
  }
  // Keep the year in a date and a separate price in the same message distinct.
  const budgetText = date ? text.replace(/(?:^|[ ./])20\d{2}(?=\s|,|$)/, ' ') : text;
  const amount = budgetText.match(
    /(?:^|\s)(?:до\s*|по\s*|бюджет\s*|максимум\s*)?(\d{1,3}[ \u00a0]\d{3}|\d{3,7}|\d{1,2}(?=\s*(?:тыс|[кk](?![а-я]))))\s*(тыс|[кk](?![а-я]))?(?!\d)/,
  );
  if (amount) {
    state.budget = Number(amount[1].replace(/\s/g, '')) * (amount[2] ? 1000 : 1);
    state.totalBudget =
      (previous.step === 'budget' && !/за билет|за место|каждый|по /.test(text)) ||
      /всего|общий|на всех|на двоих|за (?:все|оба|два|двоих|три|четыре|\d)|суммарно/.test(text);
  }
  if (/без ограничений|любой бюджет/.test(text)) delete state.budget;
  if (/вместе|рядом|соседн/.test(text)) state.together = true;
  if (/раздельно|не рядом|по отдельности/.test(text)) state.together = false;
  return state;
}

function pageInfo(pageUrl) {
  try {
    const url = new URL(pageUrl, 'https://biletvsem.com');
    if (!['biletvsem.com', 'www.biletvsem.com'].includes(url.hostname)) return {};
    const path = url.pathname.match(/^\/ticket\/([^/]+)\/?$/);
    if (!path) return {};
    return { slug: decodeURIComponent(path[1]), hint: url.searchParams.get('eventDateTime') };
  } catch {
    return {};
  }
}

const bolshoi = /(?:^| )больш(?:ой|ого|ом|ому)(?: театр(?:а|е|у)?|$| на | есть | билеты)/;
const atBolshoi = (event) => /большой театр/.test(normalize(event.venue));

function matches(text, events, hasContext) {
  const query = ' ' + normalize(text).replace(/щелкунчик(?:а|е|у|ом)(?= |$)/g, 'щелкунчик') + ' ';
  const tokens = new Set(query.trim().split(' '));
  const ranked = events
    .map((event) => {
      const title = normalize(event.title);
      const exact = title.length >= 3 && query.includes(' ' + title + ' ');
      // A calendar month or sector in a follow-up is not a request to change shows.
      if (hasContext && !exact && !/щелкунчик/.test(query)) return { event, score: 0 };
      const words = new Set(normalize(event.title + ' ' + (event.venue || '')).split(' '));
      let score = exact ? 100 + title.length : 0;
      for (const word of words) {
        if (
          word.length >= 4 &&
          tokens.has(word) &&
          !months.includes(word) &&
          !/^(билеты|билет|концерт|театр|спектакль|москва|балет|шоу|детям|места|сегодня)$/.test(word)
        )
          score++;
      }
      return { event, score };
    })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score);
  return ranked.filter((x) => x.score === ranked[0].score).map((x) => x.event);
}

export function optionsFor(event, result, state, now) {
  const { payload, meta, context } = result;
  if (
    event.id === fixedId ||
    !['force', 'bypass', 'no_table'].includes(meta?.cache) ||
    payload?.Success === false ||
    !context ||
    /EventCancelled|EventPostponed/.test(context.eventStatus)
  )
    return [];
  const rows = filterPublicOffersPayload(payload, event.id)?.ResultData || [];
  const choices = [];
  for (const row of rows) {
    if (
      !row?.Id ||
      row.IsSoldOut ||
      row.isSoldOut ||
      row.ManualOffer ||
      row.LocalOffer ||
      row.localOffer ||
      /^manual-/.test(row.Id)
    )
      continue;
    if (row.RepertoireId && String(row.RepertoireId) !== event.id) continue;
    const raw = row.EventDateTime ?? row.eventDateTime ?? row.BeginDateTime ?? row.beginDateTime;
    const at = ticketInstant(raw);
    const original = ticketInstant(context.beginDateTime);
    if (
      !(at > now) ||
      (context.isSoldOut && (!Number.isFinite(original) || original === at)) ||
      (/EventRescheduled/.test(context.eventStatus) && original !== at)
    )
      continue;
    if (state.date && moscow(at).slice(0, 10) !== state.date) continue;
    if (state.time && moscow(at).slice(11, 16) !== state.time) continue;
    const unit = Number(row.AgentPrice ?? row.NominalPrice);
    if (!Number.isFinite(unit) || unit <= 0) continue;
    const list = row.SeatList ?? row.seatList ?? row.Seats ?? row.SeatNumbers;
    const seats = [
      ...new Set(
        (Array.isArray(list) ? list : String(list ?? '').split(/[,;\s]+/))
          .map((x) => String(x ?? '').trim())
          .filter((x) => /^\d{1,5}$/.test(x) && Number(x) > 0)
          .map(Number),
      ),
    ].sort((a, b) => a - b);
    const count = state.count || 1;
    if (seats.length < count) continue;
    const sector = String(row.Sector || '').trim();
    if (state.zone && !normalize(sector).includes(state.zone)) continue;
    const line = String(row.Row || '').trim();
    const start = line && sector ? seats.findIndex((n, i) => seats[i + count - 1] === n + count - 1) : -1;
    if (state.together && count > 1 && start < 0) continue;
    const picked = seats.slice(Math.max(0, start), Math.max(0, start) + count);
    choices.push({
      raw,
      at,
      unit,
      total: unit * count,
      sector,
      line,
      seats: picked,
      adjacent: count === 1 || start >= 0,
    });
  }
  return choices.sort((a, b) => a.unit - b.unit || Number(b.adjacent) - Number(a.adjacent) || a.at - b.at);
}

const pathFor = (event) => '/ticket/' + encodeURIComponent(event.slug);
const linkFor = (event, item) => ({
  href: pathFor(event) + '?eventDateTime=' + encodeURIComponent(item.raw),
  label: 'Выбрать места · ' + dayLabel(item.at),
});
export const handoff = (state = {}, reason = 'Подключаю менеджера.') => ({
  text: reason + ' Вопрос передан менеджеру в этом чате. Повторять детали не нужно.',
  state: { ...state, step: 'manager' },
});

// The Nutcracker in the Bolshoi is a prepaid request. The storefront tariff
// and its synthetic seat identifiers are never evidence of a successful purchase.
const preorderSlugs = new Set([
  fixedId,
  'schelkunchik-bolshoy',
  'shelkunchik-bolshoi',
  'shelkunchik-bolshoi-teatr',
]);
const preorderTerms =
  'На «Щелкунчика» в Большом театре мы принимаем предзаказы по предоплате. Места станут известны только после успешного выкупа. Заранее гарантировать билеты, сектор, ряд или места рядом нельзя.';

function preorderReply(text, previous, page, now) {
  // Retain wishes only. Discard any offer, total and assigned places from older chats.
  const wishes = preferences(text, previous.eventId === fixedId ? previous : {}, now);
  const { count, date, time, together, budget, totalBudget } = wishes;
  const state = {
    eventId: fixedId,
    title: 'Щелкунчик · Большой театр',
    page: page.slug,
    count,
    date,
    time,
    together,
    budget,
    totalBudget,
    step: 'preorder',
  };
  if (
    /менеджер|оператор|позвоните|перезвоните|оплатил|внесла? предоплату|списал|где билет|не приш|не получил|возврат|вернуть|отмен|мой заказ|статус|оформ|беру|берем|согласен|готов оплатить|как оплатить|условия предоплаты/.test(
      text,
    )
  )
    return handoff(state, preorderTerms);
  if (/^(спасибо|не надо|передумал|нет|подумаю)[.! ]*$/.test(text))
    return { text: 'Хорошо. Предзаказ в чате не оформлен.', state };
  const next =
    !date && !count
      ? 'На какую дату и сколько билетов вы хотели бы заказать?'
      : !date
        ? 'Какая дата вас интересует?'
        : !count
          ? 'Сколько билетов вы хотели бы заказать?'
          : 'Передать ваши пожелания менеджеру для обсуждения условий предзаказа?';
  if (
    previous.step === 'preorder' &&
    previous.count &&
    previous.date &&
    /^(да|давайте|передайте|хорошо)[.! ]*$/.test(text)
  )
    return handoff(state, preorderTerms);
  let explanation = preorderTerms;
  if (previous.step === 'preorder') {
    explanation = /рядом|вместе|сосед/.test(text)
      ? 'Места рядом можно указать как пожелание. Гарантировать их заранее нельзя.'
      : /ряд|мест|сектор|партер|лож[уа]|балкон/.test(text)
        ? 'До успешного выкупа мы не знаем, какие будут места. Предоплата не закрепляет конкретный ряд или сектор.'
        : /оплат|гарант|точно|билет|стоим|цен|выкуп|налич/.test(text) ? preorderTerms : '';
  }
  return { text: [explanation, next].filter(Boolean).join(' '), state, suggestions: ['Позвать менеджера'] };
}

export async function consult({
  message,
  pageUrl,
  previous = {},
  catalog,
  inventory,
  support,
  now = Date.now(),
}) {
  const text = message.toLowerCase().replace(/ё/g, 'е').trim();
  if (previous.step === 'manager') return null;
  const page = pageInfo(pageUrl);
  if (page.slug) page.slug = page.slug.toLowerCase();
  const query = normalize(text);
  const nutcracker = query.includes('щелкунчик');
  const asksBolshoi = bolshoi.test(query);
  if (
    preorderSlugs.has(page.slug) ||
    (previous.eventId === fixedId && !page.slug) ||
    (nutcracker && (asksBolshoi || previous.step === 'venue'))
  )
    return preorderReply(text, previous, page, now);
  const possibleShows = nutcracker && !page.slug && !previous.eventId && !asksBolshoi ? await catalog() : null;
  if (possibleShows?.some(e => e.id === fixedId))
    return {
      text: 'Вы имеете в виду «Щелкунчика» в Большом театре или на другой площадке?',
      state: { step: 'clarifyVenue' },
      suggestions: ['Щелкунчик в Большом театре', 'Позвать менеджера'],
    };
  if (
    previous.step === 'clarifyVenue' &&
    !page.slug &&
    (asksBolshoi || /^(да|верно|именно)[.! ]*$/.test(text))
  )
    return preorderReply(text, previous, page, now);
  if (/оператор|менеджер|живой человек|позвоните|перезвоните/.test(text)) return handoff(previous, 'Хорошо.');
  if (/^(да|ага|хорошо|ок)$/i.test(text) && previous.step === 'budget' && previous.date)
    return consult({ message: 'На любую дату', pageUrl, previous, catalog, inventory, support, now });
  const help = support(text);
  if (help) return { text: help, state: { step: 'support' } };
  if (/^(спасибо|благодарю|не надо|передумал|я подумаю|подумаю|нет, спасибо)[.! ]*$/.test(text))
    return { text: 'Хорошо. Если вернётесь к выбору, я проверю цены и места заново.', state: previous };
  if (
    /номер заказа|мой заказ|по заказу|заказ №|списали|не открыва|ошибк|проблем|не работает/.test(text) ||
    (previous.step === 'support' && !/купить|подобрать|выбрать/.test(text))
  )
    return handoff({}, 'Здесь нужна проверка заказа.');
  if (/как (?:оплатить|купить)|способ.*оплат/.test(text) && !previous.eventId && !page.slug)
    return {
      text: 'Откройте событие, выберите сеанс и места. Перед оплатой проверьте сумму и адрес почты для билетов. На какое мероприятие подобрать места?',
      links: [{ href: '/events', label: 'Открыть афишу' }],
      state: { step: 'event' },
    };
  const events = possibleShows || await catalog();
  const venueOnly = asksBolshoi || (previous.step === 'venue' && !page.slug);
  const scope = venueOnly ? events.filter(atBolshoi) : events;
  const onPage = events.find((x) => x.slug === page.slug || x.id === page.slug);
  const last = events.find((x) => x.id === previous.eventId);
  const changedPage = page.slug && page.slug !== previous.page;
  const current = changedPage ? onPage : last || onPage;
  const context = venueOnly && current && !atBolshoi(current) ? null : current;
  const found = matches(text, scope, Boolean(context));
  const event =
    found.length === 1 ? found[0] : found.length ? found.find((x) => x.id === context?.id) : context;
  if (event?.id === fixedId || (event && atBolshoi(event) && normalize(event.title).includes('щелкунчик')))
    return preorderReply(text, previous, page, now);
  const reset =
    (changedPage && previous.eventId && onPage?.id !== previous.eventId) ||
    (event && last && event.id !== last.id);
  const state = preferences(text, reset ? {} : previous, now);
  if (!event && previous.eventId && !last && !changedPage)
    return handoff(state, 'Событие больше не доступно для автоматического подбора.');
  state.page = page.slug;
  if (!event) {
    if (venueOnly) {
      const nut = scope.find((e) => e.id === fixedId);
      return {
        text:
          'На какой спектакль Большого театра хотите попасть?' +
          (nut
            ? ' На «Щелкунчика» действует предзаказ по предоплате без гарантии выкупа и конкретных мест.'
            : ''),
        suggestions: [...(nut ? ['Щелкунчик'] : []), 'Позвать менеджера'],
        state: { ...state, step: 'venue', eventId: undefined, title: undefined },
      };
    }
    if (previous.step === 'event' && !found.length)
      return handoff(state, 'Не удалось точно определить событие.');
    return {
      text: found.length
        ? 'Нашёл несколько событий. Откройте нужную карточку и продолжите подбор там.'
        : 'На какое мероприятие хотите попасть? Напишите название или откройте карточку из афиши.',
      links: found.length
        ? found
            .slice(0, 3)
            .map((e) => ({ href: pathFor(e), label: e.title + (e.venue ? ' · ' + e.venue : '') }))
        : [{ href: '/events', label: 'Открыть афишу' }],
      state: { ...state, step: 'event' },
    };
  }
  state.eventId = event.id;
  state.title = event.title;
  if (
    event === onPage &&
    page.hint &&
    previous.hint !== page.hint &&
    !requestedDate(text, now) &&
    Number.isFinite(ticketInstant(page.hint))
  ) {
    state.hint = page.hint;
    const stamp = moscow(ticketInstant(page.hint));
    state.date = stamp.slice(0, 10);
    state.time = stamp.slice(11, 16);
  }
  if (
    /выходн|понедельник|вторник|среду|четверг|пятниц|суббот|воскресен|вечерний|утренний/.test(text) &&
    !requestedDate(text, now)
  )
    return {
      text: 'Уточните дату и, если важно, время сеанса. Например, «25 декабря в 19:00».',
      state: { ...state, step: 'date' },
    };
  if (
    /детский билет|со скольки лет|можно с ребенком|льгот|инвалид|видно ли|ограничен.*обзор|есть ли гарант|не обман|подлинн/.test(
      text,
    )
  )
    return handoff(state, 'Уточню этот вопрос у специалиста.');
  if (state.count != null && (state.count < 1 || state.count > 10))
    return handoff(state, 'Уточню условия для вашей группы.');
  const title = '«' + event.title + '»' + (atBolshoi(event) ? ' · ' + event.venue : '');
  if (/бронь|забронируй|зарезервируй|отложи(?:те)? (?:билеты|места)/.test(text))
    return handoff(state, 'Чат не резервирует билеты.');
  if (/партер|балкон|бельэтаж|лож[аеу]|амфитеатр/.test(text))
    state.zone = text.match(/партер|балкон|бельэтаж|лож|амфитеатр/)[0];
  if (/любая зона|любой сектор|в любом секторе/.test(text)) delete state.zone;
  if (!state.count && !/цен|стоит|стоят|почем|дешев|наличи|есть|сколько/.test(text)) {
    if (previous.step === 'count' && !state.date && !state.budget)
      return handoff(state, 'Попрошу помочь с подбором.');
    return {
      text: title + '. Сколько билетов нужно?' + (state.date ? '' : ' Если есть удобная дата, напишите её.'),
      suggestions: ['Один билет', 'Два места рядом', 'Три места рядом'],
      state: { ...state, step: 'count' },
    };
  }
  let result;
  try {
    result = await inventory(event.id);
  } catch {
    return handoff(state, title + '. Сейчас не удаётся проверить места.');
  }
  const choices = optionsFor(event, result, state, now);
  if (!choices.length) {
    if (state.date || state.time) {
      const other = optionsFor(event, result, { ...state, date: null, time: null }, now)[0];
      if (other)
        return {
          text:
            title +
            '. На запрошенное время подходящих мест не нашёл. Подойдёт другой сеанс — ' +
            dayLabel(other.at) +
            ' МСК?',
          suggestions: ['Да, на другой сеанс', 'Позвать менеджера'],
          state: { ...state, step: 'alternative', alternative: other.raw },
        };
    }
    return handoff(state, title + '. Не удалось подтвердить подходящие места и цену.');
  }
  // Keep the last quoted option on confirmation if it is still available.
  const placeKey = (x) => [x.sector, x.line, ...x.seats].join('|');
  const same = (x) => previous.raw === x.raw && previous.place === placeKey(x);
  const wantsAnother = /другой вариант|другие места|еще вариант|что еще/.test(text);
  const verify = /беру|берем|подходит|проверить еще раз|готов купить|оформляем/.test(text);
  const item = wantsAnother
    ? choices.find(
        (x) => !same(x) && (state.budget == null || (state.totalBudget ? x.total : x.unit) <= state.budget),
      )
    : (verify && previous.step === 'offer' ? choices.find(same) : null) || choices[0];
  if (!item) return handoff(state, 'Другой вариант по этим условиям не нашёл.');
  if (state.budget != null && !state.count && !state.totalBudget && item.unit > state.budget)
    return {
      text:
        title +
        '. Сейчас билет от ' +
        money(item.unit) +
        '. Сколько билетов и какой общий бюджет рассмотреть?',
      state: { ...state, step: 'budget' },
    };
  if (!state.count)
    return {
      text:
        title +
        ' · ' +
        dayLabel(item.at) +
        ' МСК. Билет от ' +
        money(item.unit) +
        '. Сколько мест проверить?',
      suggestions: ['Один билет', 'Два места рядом', 'Три места рядом'],
      state: { ...state, step: 'count' },
    };
  const ceiling =
    state.budget == null ? Infinity : state.totalBudget ? state.budget : state.budget * state.count;
  if (
    previous.step === 'budget' &&
    item.total > ceiling &&
    previous.total === item.total &&
    previous.budget === state.budget &&
    !state.date
  )
    return handoff(state, 'В этом бюджете пока не нашёл подходящий вариант.');
  if (
    item.total > ceiling ||
    (/дорог|дешевле|скидк/.test(text) && previous.total && item.total >= previous.total)
  ) {
    return {
      text:
        title +
        '. Самый доступный вариант по этим условиям — ' +
        money(item.total) +
        (state.count === 2
          ? ' за двоих. '
          : ' за ' +
            state.count +
            (state.count === 1 ? ' билет. ' : state.count < 5 ? ' билета. ' : ' билетов. ')) +
        (state.date ? 'Проверить другие даты?' : 'Какой общий бюджет вам подходит?'),
      suggestions: [...(state.date ? ['На любую дату'] : []), 'Позвать менеджера'],
      state: { ...state, step: 'budget', total: item.total },
    };
  }
  const changed =
    !wantsAnother &&
    previous.step === 'offer' &&
    previous.count === state.count &&
    previous.eventId === event.id &&
    (previous.total !== item.total || previous.raw !== item.raw || previous.place !== placeKey(item));
  const detail = [
    item.sector,
    item.line && 'ряд ' + item.line,
    (state.count === 1 ? 'место ' : 'места ') + item.seats.join(', '),
  ]
    .filter(Boolean)
    .join(' · ');
  const accepting = /^(да[.! ]*$|беру|берем|подходит|оформ|готов|как (?:купить|оплатить)|хочу купить)/.test(
    text,
  );
  return {
    text:
      (changed
        ? 'Обновил подбор. Проверьте новый вариант.\n'
        : accepting
          ? 'Проверил ещё раз. Для покупки откройте сеанс.\n'
          : '') +
      title +
      ' · ' +
      dayLabel(item.at) +
      ' МСК\n' +
      detail +
      '\n' +
      (state.count > 1 ? state.count + ' × ' + money(item.unit) + ' = ' : '') +
      money(item.total) +
      (item.adjacent ? '' : '\nМеста могут быть не рядом.') +
      '\nОткройте сеанс и выберите места на схеме. Билеты не забронированы, цена и наличие могут измениться.',
    links: [linkFor(event, item)],
    suggestions: [
      'Проверить ещё раз',
      ...(choices.some((x) => x.total <= ceiling && (x.raw !== item.raw || placeKey(x) !== placeKey(item)))
        ? ['Другой вариант']
        : []),
      'Позвать менеджера',
    ],
    state: { ...state, step: 'offer', total: item.total, raw: item.raw, place: placeKey(item) },
  };
}
