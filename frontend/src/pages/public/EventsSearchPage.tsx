import { catalogQuery } from '@/services/catalogQuery';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { SeoMetaTags } from '@/components/common/SeoMetaTags';
import { isCatalogPage } from '@/services/catalogStartup';
import { EventPosterCard } from '@/components/tickets/EventPosterCard';
import {
  biletEventShowKey,
  dedupeBiletEventsByShow,
  fetchBiletVenues,
  isEventActual,
  normalizeBiletEventsPayload,
  normalizeVenuesPayload,
  filterEventsClient,
  uniqueVenuesFromEvents,
} from '@/services/biletPublicApi';
import styles from './EventsSearchPage.module.css';
import {
  MHT_CHEKHOV_MAIN_STAGE_ID,
  MHT_CHEKHOV_MAIN_STAGE_ID_ALIASES,
} from '@/constants/getbiletStages';
import { useTicketsCityId } from '@/hooks/useTicketsCityId';
import {
  buildVenueLandingList,
  canonicalizeVenueSlug,
  resolveVenueNameFromSlug,
  venueSlugFromName,
  VENUE_SLUG_LABELS,
} from '@/utils/venueSlug';
import { sortEventsByTheaterDemand } from '@/utils/eventDemandRank';

const GENRE_CHIPS = ['Театр', 'Концерт', 'Драма', 'Комедия', 'Детям', 'Спорт'];
const LANDING_CITIES = [
  { slug: 'moskva', label: 'Москва' },
  { slug: 'sankt-peterburg', label: 'Санкт-Петербург' },
  { slug: 'kazan', label: 'Казань' },
  { slug: 'ekaterinburg', label: 'Екатеринбург' },
  { slug: 'novosibirsk', label: 'Новосибирск' },
];
const LANDING_GENRES = [
  { slug: 'teatr', label: 'Театр' },
  { slug: 'koncert', label: 'Концерт' },
  { slug: 'komediya', label: 'Комедия' },
  { slug: 'detyam', label: 'Детям' },
  { slug: 'sport', label: 'Спорт' },
];

const LANDING_CITY_TO_Q: Record<string, string> = {
  moskva: 'Москва',
  'sankt-peterburg': 'Санкт-Петербург',
  kazan: 'Казань',
  ekaterinburg: 'Екатеринбург',
  novosibirsk: 'Новосибирск',
};
const LANDING_GENRE_TO_FILTER: Record<string, string> = {
  teatr: 'Театр',
  koncert: 'Концерт',
  komediya: 'Комедия',
  detyam: 'Детям',
  sport: 'Спорт',
};

/** Первая порция + догрузка при скролле (не монтируем сотни карточек сразу). */
const PAGE_SIZE = 24;

export function EventsSearchPage() {
  const { citySlug, genreSlug, venueSlug } = useParams();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const qUrl = searchParams.get('q') ?? '';
  const venueUrl = searchParams.get('venue') ?? '';
  // The landing filter must be present before the URL sync effect and first paint.
  const genreUrl = (genreSlug && LANDING_GENRE_TO_FILTER[genreSlug]) || searchParams.get('genre') || '';
  const stageUrl = searchParams.get('stageId') ?? '';

  const listing = Boolean(genreSlug && isCatalogPage(location.pathname));
  const [qInput, setQInput] = useState(qUrl);
  const [venueInput, setVenueInput] = useState(venueUrl);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setQInput(qUrl);
    setVenueInput(venueUrl);
  }, [qUrl, venueUrl]);

  useEffect(() => {
    document.body.setAttribute('data-page', '/events');
  }, []);

  useEffect(() => {
    if (!citySlug && !genreSlug && !venueSlug) return;
    const next = new URLSearchParams(searchParams);
    if (citySlug) {
      const cityQuery = LANDING_CITY_TO_Q[citySlug] || '';
      if (cityQuery) next.set('q', cityQuery);
    }
    if (genreSlug) {
      const genreFilter = LANDING_GENRE_TO_FILTER[genreSlug] || '';
      if (genreFilter) next.set('genre', genreFilter);
    }
    // venueSlug → venue filter выставляем после резолва имени (см. эффект ниже)
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [citySlug, genreSlug, searchParams, setSearchParams]);

  const cityId = useTicketsCityId();

  const { data: raw, isLoading, isError, isFetching } = useQuery(catalogQuery(cityId));

  const { data: venuesRaw } = useQuery({
    queryKey: ['bilet-venues-public', cityId],
    queryFn: async () => {
      try {
        return await fetchBiletVenues();
      } catch {
        return null;
      }
    },
    staleTime: 300_000,
    retry: false,
  });

  const allEvents = useMemo(() => {
    if (isError) return [];
    return normalizeBiletEventsPayload(raw).filter(isEventActual);
  }, [raw, isError]);
  const apiVenues = useMemo(() => {
    if (!venuesRaw) return [];
    return normalizeVenuesPayload(venuesRaw);
  }, [venuesRaw]);

  const venueOptions = useMemo(() => {
    const fromEvents = uniqueVenuesFromEvents(allEvents);
    const fromApi = apiVenues.map((v) => v.name);
    return Array.from(new Set([...fromApi, ...fromEvents])).sort((a, b) =>
      a.localeCompare(b, 'ru'),
    );
  }, [allEvents, apiVenues]);

  const resolvedVenueName = useMemo(() => {
    if (!venueSlug) return null;
    return (
      resolveVenueNameFromSlug(venueSlug, venueOptions) ||
      VENUE_SLUG_LABELS[canonicalizeVenueSlug(venueSlug)] ||
      VENUE_SLUG_LABELS[venueSlug] ||
      null
    );
  }, [venueSlug, venueOptions]);

  const landingVenues = useMemo(() => {
    const all = buildVenueLandingList(venueOptions);
    // В футере страницы — топ по числу событий, иначе первые 24
    const counts = new Map<string, number>();
    const names = new Map<string, number>();
    for (const ev of allEvents) {
      const name = ev.venue?.trim();
      if (name) names.set(name, (names.get(name) || 0) + 1);
    }
    for (const [name, count] of names) {
      const slug = venueSlugFromName(name);
      if (!slug) continue;
      counts.set(slug, (counts.get(slug) || 0) + count);
    }
    return [...all]
      .sort((a, b) => (counts.get(b.slug) || 0) - (counts.get(a.slug) || 0) || a.label.localeCompare(b.label, 'ru'))
      .slice(0, 24);
  }, [venueOptions, allEvents]);

  useEffect(() => {
    if (!venueSlug || !resolvedVenueName) return;
    const next = new URLSearchParams(searchParams);
    if (next.get('venue') === resolvedVenueName) return;
    next.set('venue', resolvedVenueName);
    setSearchParams(next, { replace: true });
  }, [venueSlug, resolvedVenueName, searchParams, setSearchParams]);

  const filtered = useMemo(
    () =>
      filterEventsClient(allEvents, {
        q: qUrl || undefined,
        venue: venueUrl || undefined,
        genre: genreUrl || undefined,
        stageId: stageUrl || undefined,
      }),
    [allEvents, qUrl, venueUrl, genreUrl, stageUrl],
  );

  const uniqueFiltered = useMemo(() => {
    const deduped = dedupeBiletEventsByShow(filtered);
    const genreNorm = (genreUrl || '').trim().toLowerCase();
    if (genreNorm === 'театр') return sortEventsByTheaterDemand(deduped);
    return deduped;
  }, [filtered, genreUrl]);
  const uniqueCatalogTotal = useMemo(() => new Set(allEvents.map(biletEventShowKey)).size, [allEvents]);

  // Сброс окна при смене фильтра
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [qUrl, venueUrl, genreUrl, stageUrl, citySlug, genreSlug, venueSlug]);

  // Paint the first rows before mounting cards below the fold. The full page
  // is appended without waiting for the user to scroll.
  const [firstRowsOnly, setFirstRowsOnly] = useState(true);
  useEffect(() => {
    if (!firstRowsOnly || !uniqueFiltered.length) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setFirstRowsOnly(false));
    });
    return () => cancelAnimationFrame(frame);
  }, [firstRowsOnly, uniqueFiltered.length]);

  const visibleEvents = useMemo(
    () => uniqueFiltered.slice(0, firstRowsOnly ? 8 : visibleCount),
    [uniqueFiltered, firstRowsOnly, visibleCount],
  );
  const hasMore = visibleCount < uniqueFiltered.length;

  const loadMore = useCallback(() => {
    setVisibleCount((n) => Math.min(n + PAGE_SIZE, uniqueFiltered.length));
  }, [uniqueFiltered.length]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (firstRowsOnly || !el || !hasMore) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) loadMore();
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [firstRowsOnly, hasMore, loadMore, visibleEvents.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = new URLSearchParams();
    if (qInput.trim()) p.set('q', qInput.trim());
    if (venueInput.trim()) p.set('venue', venueInput.trim());
    if (genreUrl.trim()) p.set('genre', genreUrl.trim());
    if (!qInput.trim() && stageUrl.trim()) p.set('stageId', stageUrl.trim());
    setSearchParams(p, { replace: true });
  };

  const setStageFilter = (id: string | null) => {
    const p = new URLSearchParams(searchParams);
    if (id) p.set('stageId', id);
    else p.delete('stageId');
    setSearchParams(p, { replace: true });
  };

  const toggleGenre = (g: string) => {
    const p = new URLSearchParams(searchParams);
    if (p.get('genre') === g) {
      p.delete('genre');
    } else {
      p.set('genre', g);
    }
    setSearchParams(p, { replace: true });
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const seo = useMemo(() => {
    if (citySlug && LANDING_CITY_TO_Q[citySlug]) {
      const city = LANDING_CITY_TO_Q[citySlug];
      return {
        title: `Афиша ${city} — билеты на мероприятия`,
        description: `События в ${city}: театр, концерты и шоу с онлайн-покупкой билетов.`,
        h1: `Афиша — ${city}`,
        intro: `События в ${city}: театр, концерты и спорт. Выберите мероприятие, места на схеме и оплатите онлайн.`,
      };
    }
    if (genreSlug && LANDING_GENRE_TO_FILTER[genreSlug]) {
      const genre = LANDING_GENRE_TO_FILTER[genreSlug];
      return {
        title: `${genre} — афиша и билеты`,
        description: `Подборка событий в жанре «${genre}»: актуальные мероприятия и покупка билетов онлайн.`,
        h1: genre,
        intro: `Подборка «${genre}»: даты, площадки и покупка билетов онлайн со схемой зала.`,
      };
    }
    if (venueSlug && resolvedVenueName) {
      return {
        title: `${resolvedVenueName} — афиша площадки, билеты онлайн`,
        description: `События на площадке «${resolvedVenueName}»: расписание и цены. Схема зала, выбор мест онлайн, оплата, электронный билет.`,
        h1: resolvedVenueName,
        intro: `Афиша «${resolvedVenueName}»: ближайшие спектакли и концерты, выбор мест на схеме и электронный билет после оплаты.`,
      };
    }
    if (venueSlug) {
      return {
        title: 'Афиша площадки — билеты онлайн',
        description: 'Расписание событий на площадке, схема зала и покупка билетов онлайн.',
        h1: 'Афиша площадки',
        intro: 'Подборка событий площадки. Если список пуст — площадка временно без дат в каталоге.',
      };
    }
    return {
      title: 'Поиск мероприятий',
      description: 'Поиск событий по названию, площадке и жанру.',
      h1: 'Мероприятия',
      intro:
        'Поиск по названию, площадке и жанру. Фильтр «Спорт» включает футбол, хоккей, матчи и турниры — в том числе когда в категории из API указано «Футбол».',
    };
  }, [citySlug, genreSlug, venueSlug, resolvedVenueName]);

  const showInitialSkeleton = isLoading && !raw;
  const isVenueLanding = Boolean(venueSlug);

  const mainStage = (MHT_CHEKHOV_MAIN_STAGE_ID_ALIASES as readonly string[]).includes(stageUrl);

  return (
    <>
      <SeoMetaTags
        title={seo.title}
        description={seo.description}
        noindexFollow={/^\/events\/*$/.test(location.pathname) && searchParams.has('q')}
        url={`${origin}${location.pathname}`}
      />

      <main className={styles.main}>
        <header className={styles.header}>
          <p className={styles.overline}>{isVenueLanding ? 'Площадка' : 'Каталог событий'}</p>
          <h1 className={styles.h1}>{seo.h1}</h1>
          <p className={styles.intro}>{seo.intro}</p>
          <div className={styles.headerLinks}>
            <Link to="/events/map" className={styles.mapLink}>
              На карте — что рядом на этой неделе →
            </Link>
            <Link to="/events/venues" className={styles.mapLink}>
              Все площадки и театры →
            </Link>
          </div>
        </header>

        <form className={styles.filters} onSubmit={handleSubmit}>
          <input
            className={styles.query}
            type="search"
            aria-label="Название, автор, площадка"
            placeholder="Название, автор, площадка…"
            value={qInput}
            onChange={e => setQInput(e.target.value)}
          />
          <label className={styles.venue}>
            <span>Площадка</span>
            <select value={venueInput} onChange={e => setVenueInput(e.target.value)}>
              <option value="">Все площадки</option>
              {venueOptions.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <button type="submit" className={styles.submit}>
            Найти
          </button>
        </form>

        <div className={styles.chips}>
          <span className={styles.chipsLabel}>Зал:</span>
          <button
            type="button"
            className={styles.chip}
            aria-pressed={mainStage}
            onClick={() => setStageFilter(mainStage ? null : MHT_CHEKHOV_MAIN_STAGE_ID)}
          >
            Основной зал МХТ
          </button>
        </div>

        {genreUrl === 'Спорт' && (
          <p className={styles.genreHint} role="note">
            В «Спорт» входят события с категорией «Футбол» и другие игровые форматы — отбор по афише и
            названию, не только по полю жанра из билетной системы.
          </p>
        )}

        <div className={styles.chips}>
          <span className={styles.chipsLabel}>Жанр:</span>
          {GENRE_CHIPS.map((g) => (
            <button type="button" key={g} className={styles.chip}
              aria-pressed={genreUrl === g} onClick={() => toggleGenre(g)}>
              {g}
            </button>
          ))}
        </div>

        {showInitialSkeleton && (
          <div className={styles.grid} aria-busy="true" aria-label="Загрузка каталога">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className={styles.cardSkeleton} />
            ))}
          </div>
        )}

        {isError && !isLoading && (
          <p className={styles.warn}>
            Не удалось загрузить афишу. Проверьте соединение и{' '}
            <button type="button" className={styles.retryBtn} onClick={() => window.location.reload()}>
              обновите страницу
            </button>
            .
          </p>
        )}

        {!showInitialSkeleton && !isError && (
          <p className={styles.count}>
            Найдено: {uniqueFiltered.length} из {uniqueCatalogTotal}
            {isFetching && uniqueFiltered.length === 0 ? ' · обновляем…' : ''}
          </p>
        )}

        {!showInitialSkeleton && !isError && uniqueFiltered.length === 0 && (
          <p className={styles.empty}>Ничего не найдено — смените запрос или сбросьте фильтры.</p>
        )}

        {!showInitialSkeleton && visibleEvents.length > 0 && (
          <>
            <div className={styles.grid}>
              {visibleEvents.map((ev, i) => (
                <EventPosterCard
                  key={ev.id}
                  event={ev}
                  variant={listing ? 'listing' : 'poster'}
                  priority={i < (listing ? 1 : 4)}
                />
              ))}
            </div>
            {hasMore ? (
              <div ref={loadMoreRef} className={styles.loadMoreSentinel} aria-hidden>
                <div className={styles.loadMoreHint}>Загружаем ещё…</div>
              </div>
            ) : (
              <p className={styles.endHint}>Показаны все {uniqueFiltered.length} событий</p>
            )}
          </>
        )}

        <section className={styles.seoLinksSection} aria-labelledby="seo-links-title">
          <h2 id="seo-links-title" className={styles.seoLinksTitle}>
            Популярные подборки
          </h2>
          <p className={styles.seoLinksIntro}>
            Быстрые переходы к тематическим подборкам по городам, жанрам и площадкам.
          </p>
          <div className={styles.seoLinksGrid}>
            <div>
              <p className={styles.seoLinksLabel}>Города</p>
              <div className={styles.seoLinksList}>
                {LANDING_CITIES.map((item) => (
                  <Link key={item.slug} className={styles.seoLink} to={`/events/city/${item.slug}`}>
                    Афиша {item.label}
                  </Link>
                ))}
              </div>
            </div>
            <div>
              <p className={styles.seoLinksLabel}>Жанры</p>
              <div className={styles.seoLinksList}>
                {LANDING_GENRES.map((item) => (
                  <Link key={item.slug} className={styles.seoLink} to={`/events/genre/${item.slug}`}>
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>
            <div>
              <p className={styles.seoLinksLabel}>Площадки</p>
              <div className={styles.seoLinksList}>
                {landingVenues.map((item) => (
                  <Link key={item.slug} className={styles.seoLink} to={`/events/venue/${item.slug}`}>
                    {item.label}
                  </Link>
                ))}
                <Link className={styles.seoLink} to="/events/venues">
                  Все площадки →
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
