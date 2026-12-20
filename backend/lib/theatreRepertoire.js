// Short, spoiler-free editorial notes. Never infer a production's form from a shared title.
// These keys identify public cards, not dates, cast, availability or sales policies.
const repertoire = new Map();
function add(slugs, genre, story) {
  for (const slug of slugs.split(' ')) repertoire.set(slug, { genre, story });
}
add(
  'schelkunchik-bolshoy schelkunchik-kremlevskiy-dvorets schelkunchik-muzykalnyy-stanislavskogo',
  'Балет',
  'В праздничную ночь игрушки оживают, и начинается путешествие в сказку под музыку Чайковского.',
);
add(
  'bayaderka-bolshoy',
  'Балет',
  'Любовь танцовщицы Никии и воина Солора проходит испытание ревностью. Особенно интересно следить за рисунком кордебалета.',
);
add('chayka-bolshoy', 'Балет', 'Чеховская история о любви и сцене рассказана языком танца.');
add(
  'romeo-i-dzhuletta-bolshoy',
  'Балет',
  'Двое влюблённых из враждующих семей пытаются сами решить свою судьбу.',
);
add(
  'chipollino-bolshoy',
  'Балет',
  'Маленький Чиполлино и его друзья противостоят несправедливости в сказочном городе.',
);
add(
  'doch-faraona-bolshoy',
  'Балет',
  'Эта история переносит зрителя в фантастический Древний Египет. Подойдёт любителям масштабных сцен.',
);
add(
  'lebedinoe-ozero-kremlevskiy-dvorets',
  'Балет',
  'Встреча Зигфрида и заколдованной Одетты становится испытанием верности. Обратите внимание на ансамбль лебедей.',
);
add(
  'evgeniy-onegin-bolshoy',
  'Опера',
  'В центре оперы Чайковского — письмо Татьяны и две встречи, после которых герои иначе смотрят на любовь.',
);
add(
  'karmen-bolshoy',
  'Опера',
  'Кармен дорожит свободой, а Хозе не может принять её выбор. В музыке Бизе много знакомых мелодий.',
);
add(
  'zhizn-za-tsarya-bolshoy',
  'Опера',
  'В опере Глинки история семьи Ивана Сусанина переплетается с судьбой страны.',
);
add(
  'knyaz-igor-bolshoy',
  'Опера',
  'Поход князя Игоря и ожидание Ярославны показаны на фоне противостояния двух миров.',
);
add(
  'volshebnaya-fleyta-gelikon-opera',
  'Опера',
  'В сказочной опере Моцарта принц Тамино и птицелов Папагено проходят испытания ради любви.',
);
add(
  'mademuazel-nitush-vahtangova',
  'Музыкальная комедия',
  'Воспитанница пансиона мечтает о сцене, а её учитель музыки ведёт двойную жизнь. Для лёгкого вечера с музыкой.',
);
add(
  'revizor-malyy revizor-rossiyskoy-armii revizor-pr-tabakova revizor-okolo-doma',
  'Комедия',
  'Городские чиновники принимают случайного гостя за ревизора. Чем сильнее они пугаются, тем смешнее путаница.',
);
add(
  'evgeniy-onegin-vahtangova',
  'Спектакль',
  'Татьяна, Онегин и Ленский встречаются в истории о первой любви и упущенных возможностях по роману Пушкина.',
);
add(
  'amadey-vahtangova',
  'Спектакль',
  'Каково встретить гения и понять, что самому так писать не дано? История Моцарта глазами Сальери.',
);
add(
  'voyna-i-mir-vahtangova',
  'Спектакль',
  'Война меняет судьбы нескольких семей. В центре внимания — взросление Наташи, поиски Пьера и выбор Андрея.',
);
add(
  'gamlet-mht gamlet-lenkom gamlet-mdt-evropy gamlet-okolo-doma',
  'Спектакль',
  'После смерти отца принц пытается выяснить правду и решить, кому из близких можно доверять.',
);
add(
  'chayka-mht chayka-mht-2',
  'Спектакль',
  'Молодой автор ставит пьесу у озера. Для него этот вечер — попытка найти свой голос и добиться признания.',
);
add(
  'tri-sestry-mht tri-sestry-bdt-a tri-sestry-prostranstvo-vnutri',
  'Спектакль',
  'Сёстры мечтают уехать в Москву. За обычными семейными разговорами постепенно проступает вопрос о том, на что уходит жизнь.',
);
add(
  'dyadya-vanya-vahtangova dyadya-vanya-mht dyadya-vanya-teatr-natsiy',
  'Спектакль',
  'Приезд профессора и его жены нарушает привычный уклад усадьбы. Герои впервые решаются сказать, о чём давно молчали.',
);
add(
  'master-i-margarita-mht master-i-margarita-teatr-natsiy',
  'Спектакль',
  'Появление Воланда переворачивает жизнь Москвы. Мистика и сатира соседствуют с историей любви Мастера и Маргариты.',
);
add(
  'vishnevyy-sad-lenkom',
  'Спектакль',
  'Семья может потерять родовое имение. Пока одни ищут способ спасти сад, другие не готовы проститься с прошлым.',
);
add(
  'kabala-svyatosh',
  'Спектакль',
  'В центре пьесы Булгакова — Мольер, его театр и цена расположения короля.',
);

add(
  'cherevichki-gelikon-opera',
  'Опера',
  'Кузнец Вакула отправляется за подарком для Оксаны. В опере Чайковского гоголевский юмор сочетается с лирическими сценами.',
);
add(
  'letuchaya-mysh-gelikon-opera',
  'Оперетта',
  'На балу под масками герои разыгрывают друг друга. Для вечера с юмором и вальсами Штрауса.',
);
export const editorialNote = (event) => repertoire.get(event.slug);

export function recommend(text, scope) {
  const interest = /комеди|посмея|весел|легк/.test(text)
    ? /комедия/i
    : /балет/.test(text)
      ? /Балет/
      : /опер[ауы]?($| )/.test(text)
        ? /Опера/
        : /драм|спектакл/.test(text)
          ? /Спектакль/
          : null;
  const seen = new Set();
  const result = [];
  let alternate;
  const picks =
    text === 'свидание'
      ? [
          'romeo-i-dzhuletta-bolshoy',
          'mademuazel-nitush-vahtangova',
          'evgeniy-onegin-vahtangova',
          'lebedinoe-ozero-kremlevskiy-dvorets',
          'evgeniy-onegin-bolshoy',
        ]
      : null;
  const list = picks ? picks.map((slug) => [slug, repertoire.get(slug)]) : repertoire;
  for (const [slug, note] of list) {
    if (interest && !interest.test(note.genre)) continue;
    const event = scope.find((e) => e.slug === slug);
    if (!event || seen.has(event.title) || !event.venue) continue;
    if (!interest && result.some((e) => editorialNote(e).genre === note.genre)) {
      alternate ??= event;
      continue;
    }
    seen.add(event.title);
    result.push(event);
    if (result.length === 2) break;
  }
  if (result.length === 1 && alternate) result.push(alternate);
  return result;
}
