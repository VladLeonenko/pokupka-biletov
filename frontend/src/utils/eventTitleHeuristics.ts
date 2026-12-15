/**
 * Эвристики категории события — лента витрины, поиск, фильтры.
 * Дублируется в backend/services/eventTitleHeuristics.js (обновлять вместе).
 *
 * Подсказки из subtitle/description и из поля genre API сильно повышают попадание,
 * когда в названии только «Команда А — Команда Б» или нейтральная формулировка.
 */

export type EventTitleKind =
  | 'sport'
  | 'football'
  | 'concert'
  | 'theater'
  | 'kids'
  | 'default';

export type ClassifyContext = {
  subtitle?: string;
  /** Нормальный текст жанра из билетной системы (не ObjectId) */
  genre?: string;
  /** Площадка: «Театр кукол» без слова «детский» в названии. */
  venue?: string;
};

function norm(s: string | undefined): string {
  return (s || '').trim();
}

/** Объединённый текст для regex (название + описание + жанр API) */
export function buildClassificationCorpus(title: string, ctx?: ClassifyContext): string {
  const parts = [norm(title)];
  const sub = norm(ctx?.subtitle);
  const g = norm(ctx?.genre);
  if (sub) parts.push(sub);
  if (g) parts.push(g);
  return parts.join('\n');
}

function lo(s: string): string {
  return s.toLowerCase();
}

/** Явные маркеры «не спорт» в строке дня (название целиком) */
function looksTheaterishNotSport(title: string): boolean {
  return /спектакль|читает\s|театр\.?\s*$|опера\.?\s*$|лекци|экскурс|чехов|гоголь|пьес|актёр|трагед|комедия\s*$/i.test(
    title,
  );
}

/**
 * Два непустых фрагмента по длинному/среднему тире — типичный шаблон матча.
 * Отсекаем театр/лекции по ключевым словам.
 */
function likelyTeamVersusTitle(title: string): boolean {
  const t = norm(title);
  if (!/[—–-]/.test(t)) return false;
  if (looksTheaterishNotSport(t)) return false;
  const chunks = t.split(/\s*[—–-]\s*/).map((x) => x.trim()).filter(Boolean);
  if (chunks.length < 2) return false;
  const a = chunks[0].replace(/[()]/g, ' ').trim();
  const b = chunks[1].replace(/[()]/g, ' ').trim();
  if (a.length < 2 || b.length < 2) return false;
  if (a.length > 90 || b.length > 90) return false;
  return true;
}

function genreHintsSport(genre: string | undefined): boolean {
  const g = lo(norm(genre));
  if (!g) return false;
  return /спорт|футбол|футзал|хоккей|баскет|волейб|теннис|гандбол|регби|сборн|матч|match|soccer|football|hockey|ufc|mma|khl|nhl|\bnba\b|\bnfl\b/i.test(
    g,
  );
}

function genreHintsTheater(genre: string | undefined): boolean {
  const g = lo(norm(genre));
  if (!g) return false;
  return /театр|спектакль|балет|опера|мюзикл|постановк|драма|комедия|трагикомед|эстрадн\w*\s+(театр|постанов|трупп)/i.test(
    g,
  );
}

function genreHintsConcert(genre: string | undefined): boolean {
  const g = lo(norm(genre));
  if (!g) return false;
  return /^эстрада$|эстрада\b|шансон|эстрадн\w*\s+концерт|поп\s*-?\s*рок|chanson|концерт|музык|рэп|rap\b|хип/i.test(
    g,
  );
}

/**
 * Короткое имя для meta/карточек: длинные title (70–90) режем по смыслу, без «…».
 * Приоритет: часть до первого —. / . / (гастроли…)
 */
export function shortEventTitle(title: string, max = 48): string {
  let t = norm(title).replace(/\s+/g, ' ');
  // Empty → '' (not «Мероприятие»), иначе пустой venue утекает в meta.
  if (!t) return '';
  if (t.length <= max) return t;
  const paren = t.match(/^(.+?)\s*\([^)]{8,}\)\s*$/);
  if (paren && paren[1].trim().length >= 8 && paren[1].trim().length <= max) {
    t = paren[1].trim();
    if (t.length <= max) return t;
  }
  for (const sep of [' — ', ' – ', ' - ', '. ', ': ']) {
    const i = t.indexOf(sep);
    if (i >= 10 && i <= max) return t.slice(0, i).trim();
  }
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > Math.floor(max * 0.45) ? cut.slice(0, sp) : cut).replace(/[,:;.\-–—]\s*$/g, '').trim();
}

export function classifyEventTitle(
  title: string,
  ctx?: ClassifyContext,
): {
  categoryLabel: string;
  kind: EventTitleKind;
  descriptionBlurb: string;
} {
  const t = norm(title);
  const corpus = buildClassificationCorpus(title, ctx);
  const c = lo(corpus);
  const titleOnly = lo(t);

  const musicalOrRockOpera =
    /юнона\s+и\s+авось|рок[- ]?опера|рок\s+опера|мюзикл|оперетт|мюз\.|балет\s+в\s+двух/i.test(c);

  /** Гала у балетной труппы / в театре — не «чистый концерт» */
  const galaBalletOrTheaterGala =
    /гала/i.test(c) &&
    /балет|балета|ейфман|эйфман|ейфмана|ballet|teatr|театр\s+балета|хореограф/i.test(c);

  /** Ёлки, Щелкунчик, Буратино — без слова «детский» в названии. Не новогодние концерты и балы. */
  const kidsHoliday =
    /(?<![а-яё])[её]лк[аеиоуы]|буратино|золушк|дюймовоч|колобок|теремок|чебурашк|карлсон|винни[-\s]?пух|маугли|щелкунчик|денискин|маша\s+и\s+(вит|медвед)|новогодн\S*\s+(представлен|приключен|лабиринт|[её]лк|сказ)/i.test(
      t,
    );
  const venueKids = /кукол|детск|для дет/i.test(norm(ctx?.venue));
  const kids =
    (/детск|кукол|сказк|сказок|мульт|семейн|для дет|kids\s|children/i.test(c) ||
      kidsHoliday ||
      venueKids) &&
    !/детск\w*\s+футбол/i.test(c);

  /**
   * ЦСКА / «Динамо» есть и в футболе, и в хоккее — без контекста клубный список даёт ложный «футбол».
   */
  const hockeyMarkers =
    /\bхоккей\b|\bhockey\b|\bkhl\b|кхл|чемпионат\s+кхл|шайб|gagarin\s+cup|\bхк\b/i.test(c);

  const khlMatchWithoutFootballWord =
    likelyTeamVersusTitle(t) &&
    /авангард|салават\s*юлаев|ак\s+барс|металлург\s*\(|торпедо\s*\(|нефтехим|северсталь|трактор\s*\(|барыс|амур\s*\(|хк\s+сибирь/i.test(
      c,
    ) &&
    !/футбол|football|soccer|рпл\s|премьер\s*-\s*лиг/i.test(c);

  const hockeyContext = hockeyMarkers || khlMatchWithoutFootballWord;

  const football =
    !hockeyContext &&
    (/футбол|football|soccer|futbol/i.test(c) ||
      /\bрпл\b|\bрфпл\b|суперкубок\s+россии/i.test(c) ||
      (genreHintsSport(ctx?.genre) &&
        /футбол|soccer|football|рпл/i.test(c + ' ' + lo(ctx?.genre || ''))) ||
      (likelyTeamVersusTitle(t) &&
        (/футбол|матч|турнир|кубок|champions|liga|league|uefa|fifa|fc\b|серия\s+[аa]|\bсборн/i.test(c) ||
          /(спартак|цска|cska|динамо|зенит|локомотив|краснодар|рубин|урал|сочи|ахмат|ростов|крылья|оренбург|monaco|juventus|milan|inter|barcelona|real\s*madrid|liverpool|manchester|chelsea|arsenal|bayern|psg|porto|celtic)/i.test(
            c,
          ))));

  const sportCore =
    /\bхоккей\b|\bhockey\b|\bкхл\b|\bkhl\b|\bnhl\b|баскетбол|basketball|\bnba\b|волейбол|volleyball|теннис|tennis|биатлон|фигурн|самбо|борьб|единоборств|боев(ые|ых)\s+искусств|бои\b|fight|легкоатлет|лёгк(ая|ой)\s+атлет|футзал|rugby|регби|гандбол|handball|олимпиад|olympiad|champions\s+league|лига\s+чемпион|серия\s+[aа]\b|суперкубок|super\s+cup|play[\s-]?off|плей\W*оф|stadium|стадион\b|арена\s+спорт|\bufc\b|\bmma\b|бокс\b|boxing|padel|кёрлинг|curling|финал\s+кубка|derby|дерби|формула[\s-]?1|\bf1\b|мото|ралли|rally|шахмат|chess|шайб/i.test(
      c,
    );

  const sport =
    football ||
    sportCore ||
    (likelyTeamVersusTitle(t) &&
      !looksTheaterishNotSport(t) &&
      (genreHintsSport(ctx?.genre) || /матч|match|турнир|tournament|vs\.| vs |против/i.test(c))) ||
    genreHintsSport(ctx?.genre);

  const classicPlayTitle =
    /^(«)?(вий|дон\s*кихот|васса|дядя\s*ваня|три\s*сестры|ревизор|гроза|поминальная\s*молитва|собачье\s*сердце|пигмалион|гамлет|король\s*лир|чайка|вишн[её]вый\s*сад|маскарад|горе\s*от\s*ума|иванов|платонов|на\s*дне|мещане|враги|дети\s*солнца|фро|защита\s*лужина|господа\s*головлевы|день\s*закрытых\s*дверей|8\s*разгневанных\s*женщин|чуковский|кролик\s*эдвард|я\s*хочу\s*в\s*школу|как\s*я\s*стал\s*художником|ветер\s*шумит\s*в\s*тополях|король-олень|питер\s*пэн|ласточка\s*моя)(»)?(\s|\.|$)/i.test(
      t,
    );

  const theaterWords =
    /спектакль|театр|опера\b|балет|мюзикл|премьер|мхат|сцена|постановк|режисс|режис|балетмейст|choreograph|dramatic|performance|playbill/i.test(
      c,
    ) ||
    /(драма|комедия|трагедия)\b/i.test(c) ||
    galaBalletOrTheaterGala ||
    classicPlayTitle;

  const circus =
    /\bцирк\w*\b|\bcircus\b|на\s+манеже|дрессиров|канатоход|трапеци|клоун/i.test(c) &&
    !/большой\s+театр|bolshoi/i.test(c);

  const theater =
    !circus && (musicalOrRockOpera || theaterWords || genreHintsTheater(ctx?.genre));

  const concertCore =
    /концерт|фестиваль|фест\b|fest\b|ту[рр]\b|live\s|шоу\b|symphony|симфон|оркестр|arena\s+тур|стендап|standup|рэп\b|\brap\b|хип[\s-]?хоп/i.test(
      c,
    ) ||
    /шуфутинск|пресняков|розенбаум|мацуев|кипелов|гагарин[аы]|носков|бутусов|ваенг|газманов|агутин|польна|крутой|dimash|димаш/i.test(
      c,
    ) ||
    (/[—\-–]/.test(t) &&
      /(basta|баста|guf|гуф|morgenshtern|морген|рэп|hip[\s-]?hop|хип[\s-]?хоп)/i.test(c));

  /** Sqwoz Bab / Lumen / латиница-артист без театральных маркеров */
  const latinArtistTitle =
    /^[A-Za-z][A-Za-z0-9 .'+&-]{1,48}$/.test(t) &&
    !/match|cup|fc\b|vs\b/i.test(t);

  const concert =
    (genreHintsConcert(ctx?.genre) || concertCore || latinArtistTitle) &&
    !galaBalletOrTheaterGala &&
    !musicalOrRockOpera &&
    !genreHintsTheater(ctx?.genre) &&
    !theaterWords;

  let kind: EventTitleKind = 'default';
  let categoryLabel = 'Мероприятие';

  if (kids) {
    kind = 'kids';
    categoryLabel = 'Детям';
  } else if (musicalOrRockOpera) {
    kind = 'theater';
    categoryLabel = 'Мюзикл';
  } else if (galaBalletOrTheaterGala) {
    kind = 'theater';
    categoryLabel = /балет|ballet|эйфман|ейфман/i.test(c) ? 'Балет' : 'Театр';
  } else if (hockeyContext) {
    kind = 'sport';
    categoryLabel = 'Хоккей';
  } else if (football) {
    kind = 'football';
    categoryLabel = 'Футбол';
  } else if (circus) {
    kind = 'default';
    categoryLabel = 'Цирк';
  } else if (theater) {
    kind = 'theater';
    if (/балет|ballet/i.test(c) && !/опера\b/i.test(titleOnly)) categoryLabel = 'Балет';
    else if (/опера\b|opera/i.test(c)) categoryLabel = 'Опера';
    else categoryLabel = 'Театр';
  } else if (concert) {
    kind = 'concert';
    categoryLabel = 'Концерт';
  } else if (sport) {
    kind = 'sport';
    categoryLabel = 'Спорт';
  }

  const short = shortEventTitle(t, 52);
  const descriptionBlurb =
    categoryLabel === 'Мероприятие'
      ? `${short}: билеты онлайн, схема зала и оплата на сайте.`
      : `«${short}» — ${categoryLabel.toLowerCase()}. Дата, места и оплата на странице события.`;

  return { categoryLabel, kind, descriptionBlurb };
}
