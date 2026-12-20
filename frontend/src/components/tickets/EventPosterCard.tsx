import { Link } from 'react-router-dom';
import { IconHeart } from './TicketsChromeIcons';
import { ticketCheckoutHref, type NormalizedBiletEvent } from '@/services/biletPublicApi';
import { explainEventCardDates, formatEventPosterDateBadge } from '@/utils/eventDateLabels';
import {
  eventCategoryPlaceholderUrl,
  resolveEventCoverUrl,
} from '@/utils/ticketsPlaceholders';
import { venueFromApiOnly } from '@/utils/venueHint';
import { venueSlugFromName } from '@/utils/venueSlug';
import { favoriteIdFromEvent, useTicketFavorites } from '@/hooks/useTicketFavorites';
import { formatRatingScore, ratingZone } from '@/utils/eventRating';
import { LOGO_LETTER } from './ticketsLogoPaths';
import { TicketEventPosterImg } from './TicketEventPosterImg';
import styles from './EventPosterCard.module.css';

type Props = {
  event: NormalizedBiletEvent;
  variant?: 'poster' | 'compact' | 'listing';
  /** Первые карточки каталога — eager + high fetchpriority (LCP) */
  priority?: boolean;
};

/** Подпись API «Разное» и т.п. заменяем на эвристическую категорию */
function displayGenreLine(ev: NormalizedBiletEvent): string | null {
  const raw = ev.genre?.trim();
  const inf = ev.inferredCategoryLabel?.trim();
  const junk = (s: string) => /^разное$/i.test(s) || s.length > 96;
  if (inf === 'Цирк') return inf;
  if (raw && !junk(raw)) return raw;
  if (inf) return inf;
  if (raw) return raw;
  return null;
}

/** Убираем повторяющиеся фрагменты (без учёта регистра). */
function dedupeParts(parts: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const k = p.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

/** Строка даты/время сеанса (без площадки — она отдельной строкой). */
function buildScheduleLine(ev: NormalizedBiletEvent): string | null {
  const sched = dedupeParts(
    [ev.weekday, ev.displayDate, ev.timeLabel]
      .map((s) => (typeof s === 'string' ? s.trim() : ''))
      .filter(Boolean),
  );
  if (sched.length === 0) return null;
  return sched.join(' · ');
}

export function EventPosterCard({ event, variant = 'poster', priority = false }: Props) {
  // Open the SSR document with the final cover and session, skipping the lazy SPA shell.
  const toPage = ticketCheckoutHref(event);
  const toHall = ticketCheckoutHref(event, { focusHall: true });
  const { isFavorite, toggleEvent } = useTicketFavorites();
  const favId = favoriteIdFromEvent(event);
  const liked = favId ? isFavorite(favId) : false;
  const coverInput = {
    title: event.title,
    subtitle: event.subtitle,
    genre: event.genre,
    categoryLabel: event.inferredCategoryLabel,
    venue: event.venue,
    imageUrl: event.imageUrl,
    bannerUrl: event.bannerUrl,
  };
  const posterSrc = resolveEventCoverUrl(coverInput);
  const placeholderSrc = eventCategoryPlaceholderUrl(coverInput);
  const posterBadge = formatEventPosterDateBadge({
    isoDate: event.isoDate,
    displayDate: event.displayDate,
    timeLabel: event.timeLabel,
    weekday: event.weekday,
    dateLabel: event.dateLabel,
  });
  const venueLine = venueFromApiOnly(event.venue);
  const venueAddrLine = venueFromApiOnly(event.venueAddress);
  const venueSlug = venueLine ? venueSlugFromName(venueLine) : '';
  const venueHref = venueSlug ? `/events/venue/${venueSlug}` : null;
  const scheduleLine = buildScheduleLine(event);
  const dates = explainEventCardDates({
    subtitle: event.subtitle,
    isoDate: event.isoDate,
    dateLabel: event.dateLabel,
    displayDate: event.displayDate,
    weekday: event.weekday,
    timeLabel: event.timeLabel,
  });

  const genreLine = displayGenreLine(event);
  const scoreLabel = formatRatingScore(event.ratingScore);
  const zone = ratingZone(event.ratingScore);

  return (
    <div className={`${styles.wrap} ${variant === 'compact' ? styles.compact : variant === 'listing' ? styles.listing : ''}`}>
      {favId ? (
        <button
          type="button"
          className={`${styles.favBtn} ${liked ? styles.favBtnActive : ''}`}
          aria-label={liked ? 'Убрать из избранного' : 'В избранное'}
          aria-pressed={liked}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleEvent(event);
          }}
        >
          <IconHeart width={22} height={22} fill={liked ? 'currentColor' : 'none'} />
        </button>
      ) : null}
      <div className={styles.imageWrap}>
        <Link reloadDocument to={toPage} className={styles.posterLink} aria-label={`Открыть «${event.title}»`}>
          <TicketEventPosterImg
            src={posterSrc}
            fallbackSrc={placeholderSrc}
            gradientId={event.id}
            className={styles.img}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            fetchPriority={priority ? 'high' : 'low'}
            role="card"
            width={240}
            height={360}
            sizes="(max-width: 600px) 50vw, (max-width: 1100px) 33vw, 240px"
            alt={`Постер «${event.title}»`}
          />
          <div className={styles.shade} />
          {scoreLabel && zone ? (
            <span className={`${styles.ratingBadge} ${styles[`zone_${zone}`]}`} title="Рейтинг зрителей">
              ★ {scoreLabel}
            </span>
          ) : null}
          <div className={styles.badges}>
            {posterBadge && <span className={styles.badgeDate}>{posterBadge}</span>}
            {event.age && <span className={styles.badgeAge}>{event.age}</span>}
          </div>
          {event.isPremiere && <span className={styles.ribbon}>Премьера</span>}
        </Link>
        <Link
          reloadDocument
          to={toHall}
          className={styles.buyStub}
          aria-label={`Купить билет: ${event.title}`}
          onClick={(e) => e.stopPropagation()}
        >
          <span className={styles.stubCap} aria-hidden>
            <svg className={styles.stubMark} viewBox="0 0 40 40">
              <path d={LOGO_LETTER} fill="#111" />
            </svg>
          </span>
          <span className={styles.stubBody}>
            <span className={styles.stubKicker}>в зал</span>
            <span className={styles.stubWord}>Купить билет</span>
            <span className={styles.stubBars} aria-hidden>
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          </span>
        </Link>
      </div>
      <div className={styles.body}>
        <Link reloadDocument to={toPage} className={styles.bodyLink}>
          {genreLine && <span className={styles.genre}>{genreLine}</span>}
          <h3 className={styles.title}>{event.title}</h3>
          {dates.sessionLine ? (
            <p className={styles.sessionLine}>
              {dates.runLine ? (
                <>
                  <span className={styles.sessionKicker}>Ближайшая</span>{' '}
                </>
              ) : null}
              {dates.sessionLine}
            </p>
          ) : scheduleLine ? (
            <p className={styles.whenWhere}>{scheduleLine}</p>
          ) : null}
          {dates.runLine ? <p className={styles.runLine}>{dates.runLine}</p> : null}
          {dates.prose ? <p className={styles.subtitle}>{dates.prose}</p> : null}
          {(event.author || event.director) && (
            <div className={styles.credits}>
              {event.author && <span>Автор — {event.author}</span>}
              {event.director && <span>Режиссёр — {event.director}</span>}
            </div>
          )}
        </Link>
        {venueLine || venueAddrLine ? (
          venueHref ? (
            <Link
              to={venueHref}
              className={styles.venueBlock}
              aria-label={`Афиша: ${venueLine || venueAddrLine}`}
              onClick={(e) => e.stopPropagation()}
            >
              {venueLine ? <span className={styles.venueName}>{venueLine}</span> : null}
              {venueAddrLine ? <span className={styles.venueAddress}>{venueAddrLine}</span> : null}
            </Link>
          ) : (
            <p className={styles.venueBlock}>
              {venueLine ? <span className={styles.venueName}>{venueLine}</span> : null}
              {venueAddrLine ? <span className={styles.venueAddress}>{venueAddrLine}</span> : null}
            </p>
          )
        ) : null}
      </div>
    </div>
  );
}
