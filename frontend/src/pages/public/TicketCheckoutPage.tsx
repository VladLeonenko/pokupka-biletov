import { registerCard, ticketEvent, watchPicker } from '@/utils/ticketFunnel';
import { allowSeatPins } from '@/utils/hallSeatPins';
import { NUTCRACKER_ID, PREORDER_TERMS } from '@/utils/nutcrackerPreorder';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  Autocomplete,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Slider,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import EventSeatIcon from '@mui/icons-material/EventSeat';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import IosShareIcon from '@mui/icons-material/IosShare';
import { SeoMetaTags } from '@/components/common/SeoMetaTags';
import { EventJsonLd } from '@/components/common/EventJsonLd';
import { resolveTicketSeo } from '@/seo/ticketSeoCatalog';
import { TicketEventPosterImg } from '@/components/tickets/TicketEventPosterImg';
import {
  ensurePublicSessionForCheckout,
  fetchBiletResolveSlug,
  fetchRepertoirePageBundle,
  fetchStageMap,
  type NormalizedBiletEvent,
  type RepertoireOfferSession,
} from '@/services/biletPublicApi';
import {
  eventCategoryPlaceholderUrl,
  resolveEventCoverUrl,
  resolveEventHeroUrl,
} from '@/utils/ticketsPlaceholders';
import { resolveHeroObjectPosition } from '@/utils/heroObjectPosition';
import {
  footballStadiumStageMapKeyForRepertoire,
  isFootballStadiumCheckoutLayout,
  isFootballStadiumRepertoire,
  isLuzhnikiConcertRepertoire,
  isSupercupNnRepertoire,
  LUZHNIKI_FOOTBALL_STAGE_MAP_KEY,
  SUPERKUP_NN_STAGE_MAP_KEY,
  LUKOIL_ARENA_STAGE_EXTERNAL_ID,
  parseOmitClientSeatCoordinateCloud,
  parseHallPreviewSectorCheckout,
  parseHideSeatList,
  parsePbiletCategoryCheckout,
} from '@/utils/luzhnikiStadiumMap';
import {
  getOfferSeatList,
  isNamedTicketOfferRow,
  isOfferListedOnCheckout,
  isSeatlessOfferRow,
  sessionHasListedSeats,
} from '@/utils/ticketOfferSeats';
import {
  type OfferFilterState,
  filterOffers,
  priceBounds,
  ZONE_OPTIONS,
  type ZoneFilterId,
  type OfferRowLike,
} from '@/utils/ticketOfferFilters';
import { isMhtChekhovMainStageId } from '@/constants/getbiletStages';
import { performanceHall, hodzhaHall, circusHall, GREAT_CIRCUS, alternateVakhtangovStage, ramtNeedsList, SHALOM_MAIN, needsSeatConfirmation } from '@/utils/performanceHall';
import { mhtRestrictedSeats } from '@/utils/mhtSeatAliases';
import type { HallSelectedSeat } from '@/components/tickets/TicketHallInteractiveBlock';
import {
  TicketPriceFilterCarousel,
  type PriceFilterChip,
} from '@/components/tickets/TicketPriceFilterCarousel';
import { buildPriceColorMap, colorForPriceIndex } from '@/utils/ticketPriceColors';
import { normalizeSectorLabel } from '@/utils/ticketHallSectorNormalize';
import { isOwnOfferLike } from '@/utils/ownOfferPrefer';

const TicketHallInteractiveBlock = lazy(() =>
  import('@/components/tickets/TicketHallInteractiveBlock').then((m) => ({
    default: m.TicketHallInteractiveBlock,
  })),
);
const TicketCheckoutPageExtras = lazy(() =>
  import('@/components/tickets/TicketCheckoutPageExtras').then((m) => ({
    default: m.TicketCheckoutPageExtras,
  })),
);
import {
  heroSublineWithoutDuplicateVenue,
  resolveHeroSublineForTicketPage,
} from '@/utils/ticketHeroSubline';
import { slugify } from '@/utils/slugify';
import { TicketReadLimit, ticketRetryDelay } from '@/utils/ticketReadLimit';
import { followOfferRefresh, needsOfferConfirmation, refreshPending } from '@/utils/ticketOfferRefresh';
import { repertoirePageKey } from '@/utils/repertoirePageKey';
import { smoothScrollToElement } from '@/utils/smoothScroll';
import { submitForm } from '@/services/cmsApi';
import { reachMetrikaGoal } from '@/utils/yandexMetrika';
import {
  FAN_ID_NOTICE,
  isBlockedTicketSlug,
  isFanIdRequiredForRepertoire,
  isFanIdRequiredForSlug,
  isNamedTicketUxEnabledForRepertoire,
  isNamedTicketUxEnabledForSlug,
  legacyTicketRedirectPath,
  repertoireIdForTicketSlug,
} from '@/utils/fanIdRequiredEvents';
import { useTicketCart, type TicketCartSnapshot } from '@/context/TicketCartContext';
import { TicketPriceAlertForm } from '@/components/tickets/TicketPriceAlertForm';
import styles from './TicketCheckoutPage.module.css';

const OFFER_ROWS_PREVIEW = 5;
/** Лужники: не обрезать список до 5 строк офферов — иначе «11 мест в API», в UI только d227/c143…. */
const LUZHNIKI_OFFER_ROWS_PREVIEW = 500;
/** Пока /map не пришёл: чаша сразу, без 11k SVG и без ожидания GetBilet. */
const LUZHNIKI_CONCERT_FALLBACK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1356" viewBox="0 0 11413 9676"><rect width="11413" height="9676" fill="#f1f5f9"/></svg>';
const LUZHNIKI_CONCERT_FALLBACK_LAYOUT = {
  stadiumMapKey: 'luzhniki-concert',
  luzhnikiStadiumCheckout: true,
  omitClientSeatCoordinateCloud: true,
  hallBackgroundRasterUrl: '/hall-maps/luzhniki-football-gray-bowl.png',
  maskFieldBackgroundDots: true,
  hideSeatList: true,
  sectorMode: { enabled: false, sectors: [] },
};

function HallMapLoadingPane() {
  return (
    <div
      className={styles.hallMapLoading}
      role="status"
      aria-live="polite"
      aria-label="Загрузка схемы"
    >
      <div className={styles.hallMapLoadingCard}>
        <span className={styles.hallMapLoadingSpinner} aria-hidden="true" />
        <span>Загрузка схемы</span>
      </div>
    </div>
  );
}

type OfferRow = {
  Id?: string;
  RepertoireId?: string;
  EventDateTime?: string;
  Sector?: string;
  Row?: string;
  SeatList?: string[];
  NominalPrice?: string;
  AgentPrice?: string;
  PlaceName?: string;
  placeName?: string;
  VenueName?: string;
  venueName?: string;
  StageName?: string;
  stageName?: string;
  Address?: string;
  address?: string;
  PlaceAddress?: string;
  placeAddress?: string;
  Extra?: string[];
  OwnOffer?: boolean;
  ownOffer?: boolean;
  ManualOffer?: boolean;
};

function firstVenueFromOffers(rows: OfferRow[]): string | null {
  for (const o of rows) {
    const cands = [o.PlaceName, o.placeName, o.VenueName, o.venueName, o.StageName, o.stageName];
    for (const v of cands) {
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
  }
  return null;
}

function firstAddressFromOffers(rows: OfferRow[]): string | null {
  for (const o of rows) {
    const cands = [o.Address, o.address, o.PlaceAddress, o.placeAddress];
    for (const v of cands) {
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
  }
  return null;
}

function parseOffers(raw: unknown): OfferRow[] {
  if (!raw || typeof raw !== 'object') return [];
  const o = raw as Record<string, unknown>;
  const arr = o.ResultData;
  if (!Array.isArray(arr)) return [];
  return arr.map((row) => {
    if (!row || typeof row !== 'object') return row as OfferRow;
    const r = row as OfferRow;
    return { ...r, SeatList: getOfferSeatList(r) };
  }) as OfferRow[];
}

/** Единый ключ цены: 29000 и "29000.00" → "29000", иначе чипы и схема расходятся. */
function normalizePriceKey(raw: unknown): string {
  const n = Number(raw);
  return Number.isFinite(n) ? String(n) : String(raw ?? '0');
}

function priceKey(o: OfferRow): string {
  return normalizePriceKey(o.AgentPrice ?? o.NominalPrice ?? '0');
}

function minPriceForOffers(rows: OfferRow[]): number | null {
  const nums = rows.map((r) => Number(priceKey(r))).filter((n) => Number.isFinite(n));
  if (nums.length === 0) return null;
  return Math.min(...nums);
}

function ownOffersHint(rows: OfferRow[]): {
  priceKey: string;
  minPrice: number;
  count: number;
  label: string;
} | null {
  const own = rows.filter((r) => isOwnOfferLike(r) && getOfferSeatList(r).length > 0);
  if (own.length === 0) return null;
  const minPrice = minPriceForOffers(own);
  if (minPrice == null) return null;
  const priceKeyStr = String(minPrice);
  const group = own.filter((r) => Number(priceKey(r)) === minPrice);
  const cheapest = [...group].sort((a, b) => Number(priceKey(a)) - Number(priceKey(b)))[0];
  const seats = getOfferSeatList(cheapest);
  const sector = String(cheapest.Sector ?? '').trim() || 'зал';
  const row = String(cheapest.Row ?? '').trim();
  const seatPart =
    seats.length === 0
      ? ''
      : seats.length <= 4
        ? `, ${row ? `${row} ряд, ` : ''}места ${seats.join(' и ')}`
        : row
          ? `, ${row} ряд`
          : '';
  return {
    priceKey: priceKey(cheapest) || priceKeyStr,
    minPrice,
    count: own.reduce((n, o) => n + getOfferSeatList(o).length, 0),
    label: `${sector}${seatPart}`,
  };
}

function normSessionHintSeg(s: string) {
  return s.replace(/\s+/g, '').trim();
}

// The supplier sends both ISO timestamps and Moscow wall times without a zone.
function sessionDate(value: string) {
  return new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value) ? value + '+03:00' : value);
}

function moscowDay(date: Date) {
  return Math.floor((date.getTime() + 3 * 3600000) / 86400000);
}

function sessionMatchesHint(entryKey: string, hint: string | null | undefined): boolean {
  if (!hint) return false;
  if (entryKey === hint || normSessionHintSeg(entryKey) === normSessionHintSeg(hint)) return true;
  const ta = sessionDate(entryKey).getTime();
  const tb = sessionDate(hint).getTime();
  return Number.isFinite(ta) && Number.isFinite(tb) && ta === tb;
}

// Only compare verified calendar entries for Nitush and Anna Karenina (Maly).
function cheaperDate(
  repertoireId: string,
  sessions: RepertoireOfferSession[] | undefined,
  selected: string | null,
  price: number | null,
) {
  if (repertoireId !== '6735c3a8569a15f2087b9a98' && repertoireId !== '68853b0c58f79d0030278bce') return null;
  if (!sessions || !selected || !price || !Number.isFinite(price) || price <= 0) return null;
  const now = Date.now();
  const current = sessionDate(selected);
  if (!(current.getTime() > now)) return null;
  let best: { key: string; date: Date; price: number } | null = null;
  for (const { eventDateTime, minPrice, offerCount, seatCount } of sessions) {
    if (!minPrice || !Number.isFinite(minPrice) || minPrice <= 0 || minPrice >= price ||
        !(offerCount > 0 && seatCount > 0)) continue;
    const date = sessionDate(eventDateTime);
    if (!(date.getTime() > now) || moscowDay(date) === moscowDay(current)) continue;
    if (!best || minPrice < best.price || (minPrice === best.price && date < best.date)) {
      best = { key: eventDateTime, date, price: minPrice };
    }
  }
  return best;
}

function formatSessionCard(dt: string): { time: string; dateLine: string } {
  if (dt === '_') return { time: '—', dateLine: 'Дата уточняется' };
  const d = sessionDate(dt);
  if (Number.isNaN(d.getTime())) return { time: '—', dateLine: dt };
  return {
    time: d.toLocaleTimeString('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit' }),
    dateLine: d
      .toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', weekday: 'short', day: 'numeric', month: 'long' })
      .replace(/\.$/, ''),
  };
}

function absoluteUrl(origin: string, pathOrUrl: string | null | undefined): string | undefined {
  if (!pathOrUrl?.trim()) return undefined;
  const s = pathOrUrl.trim();
  if (/^https?:\/\//i.test(s)) return s;
  return `${origin}${s.startsWith('/') ? '' : '/'}${s}`;
}

function looksLikeGetbiletId(s: string): boolean {
  return /^[a-f0-9]{24}$/i.test(s.trim());
}

/**
 * Репертуарный ключ из URL (`luzhniki-cup-final-2026`): есть в getbilet_catalog_cache, но может отсутствовать в общей выдаче /events (кэш, только что засидили).
 */
function looksLikeManualTicketRouteKey(s: string): boolean {
  const t = s.trim();
  if (t.length < 8 || t.length > 130) return false;
  if (looksLikeGetbiletId(t)) return false;
  return /^[a-z0-9][a-z0-9-]*$/i.test(t) && t.includes('-');
}

/** Совпадает с TBANK_DEMO_REPERTOIRE_ID на backend (seed-tbank-demo-event). */
const demoRepEnv = import.meta.env.VITE_TBANK_DEMO_REPERTOIRE_ID;
const DEMO_REPERTOIRE_ID =
  typeof demoRepEnv === 'string' && demoRepEnv.trim() ? demoRepEnv.trim() : 'tbank-demo-event';

/** Репертуарный id для API: mongo GetBilet или ручной ключ (seed luzhniki-cup-final-2026 и т.п.). */
function eventRepId(ev: NormalizedBiletEvent | null | undefined): string {
  if (!ev) return '';
  const rep = ev.repertoireId?.trim() || '';
  if (looksLikeGetbiletId(rep)) return rep;
  if (rep && looksLikeManualTicketRouteKey(rep)) return rep;
  const head = ev.id.includes('::') ? ev.id.split('::')[0]?.trim() || '' : '';
  if (looksLikeGetbiletId(head)) return head;
  if (head && looksLikeManualTicketRouteKey(head)) return head;
  const bareId = ev.id.trim();
  if (bareId && looksLikeManualTicketRouteKey(bareId)) return bareId;
  return '';
}

export function TicketCheckoutPage() {
  const { eventSlug = '', repertoireId: legacyRepertoireId = '', slug: legacySlug } = useParams<{
    eventSlug?: string;
    repertoireId?: string;
    slug?: string;
  }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { cart, purchaseOpen, setCart, clearCart, setPurchaseOpen, ensureSeatHold, reservePending, reserveError } =
    useTicketCart();
  const routeKey = legacyRepertoireId || eventSlug;
  const routeKeyIsId = looksLikeGetbiletId(routeKey);
  const routeSlug = routeKeyIsId ? legacySlug?.trim() || '' : routeKey.trim();
  const routeSlugIsManual = looksLikeManualTicketRouteKey(routeSlug);
  const slugAliasRep = useMemo(() => repertoireIdForTicketSlug(routeSlug), [routeSlug]);

  /** Старый суперфинал Лужники / его id → актуальный Суперкубок. */
  useEffect(() => {
    const to =
      legacyTicketRedirectPath(routeKey) ||
      legacyTicketRedirectPath(routeSlug) ||
      legacyTicketRedirectPath(legacyRepertoireId);
    if (!to) return;
    const q = location.search || '';
    navigate(`${to}${q}`, { replace: true });
  }, [routeKey, routeSlug, legacyRepertoireId, location.search, navigate]);

  const { data: resolvedSlugApi, isFetched: slugResolveFetched, failureReason: slugFailure, isFetching: slugFetching } = useQuery({
    retryDelay: ticketRetryDelay,
    queryKey: ['bilet-resolve-slug', routeSlug],
    queryFn: () => fetchBiletResolveSlug(routeSlug),
    enabled: Boolean(routeSlug && !routeKeyIsId),
    staleTime: 120_000,
    retry: 1,
  });

  const resolvedEventFromSlug = useMemo((): NormalizedBiletEvent | null => {
    if (resolvedSlugApi?.repertoireId) {
      return {
        id: resolvedSlugApi.repertoireId,
        repertoireId: resolvedSlugApi.repertoireId,
        publicSlug: resolvedSlugApi.publicSlug || undefined,
        title: resolvedSlugApi.title ?? 'Мероприятие',
        stageId: resolvedSlugApi.stageId ?? undefined,
        imageUrl: resolvedSlugApi.posterUrl ?? undefined,
        bannerUrl: resolvedSlugApi.bannerUrl ?? undefined,
        isoDate: resolvedSlugApi.beginDateTime ?? undefined,
      };
    }
    if (slugAliasRep) {
      return {
        id: slugAliasRep,
        repertoireId: slugAliasRep,
        title: routeSlug.replace(/-/g, ' '),
      };
    }
    return null;
  }, [resolvedSlugApi, slugAliasRep, routeSlug]);

  const repertoireId = useMemo(() => {
    const rk = routeKey.trim();
    if (!rk) return '';
    if (looksLikeGetbiletId(rk)) return rk;
    const leg = legacyRepertoireId.trim();
    if (leg) return leg;
    if (rk === DEMO_REPERTOIRE_ID) return rk;
    if (slugAliasRep) return slugAliasRep;
    const fromSlug = eventRepId(resolvedEventFromSlug);
    if (fromSlug) return fromSlug;
    return '';
  }, [routeKey, legacyRepertoireId, resolvedEventFromSlug, slugAliasRep]);

  const prepaid = repertoireId === NUTCRACKER_ID;
  const titleHint =
    searchParams.get('title') ??
    resolvedEventFromSlug?.title ??
    (routeSlug && !routeSlugIsManual ? routeSlug.replace(/-/g, ' ') : null) ??
    'Мероприятие';
  const posterQ = searchParams.get('poster')?.trim() || null;
  const bannerQ = searchParams.get('banner')?.trim() || null;
  const sessionHint = searchParams.get('eventDateTime')?.trim() || null;
  const paymentFailed = searchParams.get('payment') === 'failed';

  /** Ручной выбор сеанса; null = сервер сам scoped к ближайшему / hint. */
  const [userSessionKey, setUserSessionKey] = useState<string | null>(null);
  useEffect(() => {
    setUserSessionKey(null);
  }, [repertoireId]);

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const {
    data: pageBundle,
    isLoading: pageLoading,
    isPlaceholderData: pagePlaceholder,
    isError: pageError,
    failureReason: pageFailure,
    isSuccess: pageSuccess,
    isFetching: pageFetching,
    refetch: refetchPage,
  } = useQuery({
    retryDelay: ticketRetryDelay,
    queryKey: repertoirePageKey(repertoireId, userSessionKey ?? sessionHint),
    queryFn: () =>
      fetchRepertoirePageBundle(repertoireId, {
        eventDateTime: userSessionKey ?? sessionHint,
      }),
    enabled: Boolean(repertoireId),
    staleTime: 15_000,
    gcTime: 5 * 60_000,
    // always: SSR может отдать offers=[] (ssrOffersOmitted) — без always зал залипает пустым
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
    retry: 1,
  });

  // Refresh a long-lived tab when the first scheduled show starts, even if a
  // later date is selected. Keep the requested performance during refetch.
  const nextStart = pagePlaceholder ? undefined : pageBundle?.sessions?.[0]?.eventDateTime;
  const eventStart = pagePlaceholder ? undefined : pageBundle?.seoEvent?.startDate;
  useEffect(() => {
    const time = nextStart && nextStart !== '_' ? sessionDate(nextStart).getTime() : Date.parse(eventStart || '');
    if (!Number.isFinite(time) || !repertoireId) return;
    let timer: number;
    function refreshAtStart() {
      const ms = time - Date.now();
      if (ms <= 0) {
        void refetchPage({ cancelRefetch: false });
        return;
      }
      timer = window.setTimeout(refreshAtStart, Math.min(ms, 2147483647));
    }
    refreshAtStart();
    return () => window.clearTimeout(timer);
  }, [nextStart, eventStart, repertoireId, refetchPage]);

  const followRefresh = !(pageFailure instanceof TicketReadLimit) && !pagePlaceholder && !pageBundle?.offersMeta?.ssrOffersOmitted &&
    refreshPending(pageBundle?.offersMeta?.cache);
  useEffect(() => {
    if (!repertoireId || !followRefresh) return;
    return followOfferRefresh(() => refetchPage({ cancelRefetch: false }));
  }, [repertoireId, sessionHint, userSessionKey, followRefresh, refetchPage]);

  const slugResolving = Boolean(routeSlug && !routeKeyIsId && !slugResolveFetched);
  const ctx = pageBundle?.context;
  const ctxLoading = pageLoading || slugResolving;
  const ctxError = pageError && !(pageFailure instanceof TicketReadLimit);
  // Keep the calendar and retry loop, but don't list unconfirmed seats or prices.
  const staleSchedule = needsOfferConfirmation(pageBundle?.offersMeta?.cache);
  const raw = staleSchedule ? undefined : pageBundle?.offers;
  const waitingForOffers = !pageError && pageBundle?.offersMeta?.ssrOffersOmitted === true;
  const isLoading = pageLoading || waitingForOffers;
  const isError = pageError;

  const isSuccess = pageSuccess;

  const stageIdEff =
    searchParams.get('stageId')?.trim() || ctx?.stageId?.trim() || null;
  const newSpace = stageIdEff === '6052f7c813cd03003015deb3';
  const guestStage = stageIdEff === '67166ff158f79d00302775bf';
  const historicalShow = stageIdEff === '60b862f1cffddd0030ca265d' && repertoireId === '6a38e68f46a4d000309ed012';
  const vipCenterShow = stageIdEff === '61ee2dfc594206004ea0247a' && repertoireId === '6b071bd451b48d261fefb71e';
  const partialPlanNote = historicalShow
    ? <Typography variant="body2" sx={{ px: 2, py: 1 }}>Расположение ориентировочное. Ряды 4 и 5 не показаны из-за расхождения в нумерации.</Typography>
    : vipCenterShow
    ? <Typography variant="body2" sx={{ px: 2, py: 1 }}>Показан только сектор VIP Center. Расстояние до сцены условное.</Typography>
    : stageIdEff === '6b0040869cdb910030e37c59' && repertoireId === '6b004146d75a849eeddc4b7f'
    ? <Typography variant="body2" sx={{ px: 2, py: 1 }}>Расположение ориентировочное. Показаны первые два ряда партера и балкон.</Typography>
    : stageIdEff === '603ad0e413cd03003015d809'
    ? <Typography variant="body2" sx={{ px: 2, py: 1 }}>На схеме показан партер. Билеты в ложи без номера ложи доступны в списке.</Typography>
    : newSpace && repertoireId === '6735c3a7569a15f2087b8891'
    ? <Typography variant="body2" sx={{ px: 2, py: 1 }}>Расположение мест ориентировочное. Показана общая часть двух схем зала.</Typography>
    : null;
  const promenade = newSpace && repertoireId === '6735c3a7569a15f2087b8890';
  const contextHallSvgTrimmed =
    ctx?.stageId === stageIdEff ? ctx?.stageMap?.svg_markup?.trim() ?? '' : '';
  const svgDeferred = Boolean(ctx?.stageMap?.svg_markup_deferred);
  const hasUsableHallSvgFromContext = Boolean(contextHallSvgTrimmed);
  const pageOffersReady = useMemo(() => {
    if (!raw || typeof raw !== 'object') return false;
    const arr = (raw as { ResultData?: unknown }).ResultData;
    return Array.isArray(arr) && arr.length > 0;
  }, [raw]);

  const isFootballStadiumStageEarly = useMemo(() => {
    if (isFootballStadiumRepertoire(repertoireId)) return true;
    if (stageIdEff === LUZHNIKI_FOOTBALL_STAGE_MAP_KEY) return true;
    if (stageIdEff === SUPERKUP_NN_STAGE_MAP_KEY) return true;
    if (stageIdEff === LUKOIL_ARENA_STAGE_EXTERNAL_ID) return true;
    if (isFootballStadiumCheckoutLayout(ctx?.stageMap?.layout_json)) return true;
    return false;
  }, [repertoireId, stageIdEff, ctx?.stageMap?.layout_json]);

  const stageMapQueryId = useMemo(() => {
    const fromRepertoire = footballStadiumStageMapKeyForRepertoire(repertoireId);
    if (fromRepertoire) return fromRepertoire;
    if (stageIdEff === LUZHNIKI_FOOTBALL_STAGE_MAP_KEY) return LUZHNIKI_FOOTBALL_STAGE_MAP_KEY;
    if (stageIdEff === SUPERKUP_NN_STAGE_MAP_KEY) return SUPERKUP_NN_STAGE_MAP_KEY;
    if (isFootballStadiumCheckoutLayout(ctx?.stageMap?.layout_json)) {
      const key = (ctx?.stageMap?.layout_json as Record<string, unknown> | undefined)?.stadiumMapKey;
      if (typeof key === 'string' && key.trim()) return key.trim();
    }
    return stageIdEff;
  }, [repertoireId, stageIdEff, ctx?.stageMap?.layout_json]);

  const { data: mapByStageId, isFetched: stageMapFetched, failureReason: mapFailure, isFetching: mapFetching } = useQuery({
    retry: (count, error) => count < (error instanceof TicketReadLimit ? 1 : 3),
    retryDelay: ticketRetryDelay,
    queryKey: ['bilet-stage-map', stageMapQueryId, repertoireId ?? '', pageOffersReady ? 'o' : 'n'],
    queryFn: () => fetchStageMap(stageMapQueryId!, repertoireId),
    enabled:
      !waitingForOffers && Boolean(stageMapQueryId) &&
      ((isFootballStadiumStageEarly && Boolean(repertoireId?.trim())) ||
        (!ctxLoading &&
          (svgDeferred ||
            ctx?.stageId !== stageIdEff ||
            !hasUsableHallSvgFromContext))),
    staleTime: isFootballStadiumStageEarly ? 30_000 : 120_000,
    refetchInterval: (query) => {
      if (query.state.fetchFailureReason instanceof TicketReadLimit) return false;
      const layout = query.state.data?.layout_json;
      if (layout && typeof layout === 'object' && (layout as { sellableSeatsPending?: boolean }).sellableSeatsPending) {
        return 600;
      }
      return false;
    },
  });

  const limitedRead = [
    { error: slugFailure, pending: slugFetching },
    { error: pageFailure, pending: pageFetching },
    { error: mapFailure, pending: mapFetching },
  ].find(read => read.error instanceof TicketReadLimit);

  const isFootballStadiumStage = useMemo(() => {
    if (isFootballStadiumStageEarly) return true;
    if (isFootballStadiumCheckoutLayout(mapByStageId?.layout_json)) return true;
    return false;
  }, [isFootballStadiumStageEarly, mapByStageId?.layout_json]);

  /** Все офферы GetBilet как пришли — без среза по сеансу/цене на фронте (сеанс → выбор даты, сектор → только список). */
  const offers = useMemo(() => parseOffers(raw), [raw]);
  const namedTicketUxEnabled = useMemo(
    () =>
      isNamedTicketUxEnabledForRepertoire(repertoireId) &&
      isNamedTicketUxEnabledForSlug(routeSlug),
    [repertoireId, routeSlug],
  );
  const visibleOffers = useMemo(
    () => offers.filter((row) => isOfferListedOnCheckout(row, namedTicketUxEnabled)),
    [offers, namedTicketUxEnabled],
  );
  // Never turn a supplier placeholder into a purchasable seat, including pairs of zeroes.
  const listableOffers = useMemo(() => visibleOffers.filter(o =>
    !needsSeatConfirmation(stageIdEff, getOfferSeatList(o))), [visibleOffers, stageIdEff]);
  const pb = useMemo(() => priceBounds(listableOffers as OfferRowLike[]), [listableOffers]);

  /** Площадка: офферы GetBilet → контекст репертуара → строка из афиши (slug), чтобы герой не был пустым. */
  const venueFromCatalog = useMemo(
    () => resolvedEventFromSlug?.venue?.trim() || null,
    [resolvedEventFromSlug],
  );

  const venueAddressFromCatalog = useMemo(
    () => resolvedEventFromSlug?.venueAddress?.trim() || null,
    [resolvedEventFromSlug],
  );

  const mergedVenue = useMemo(() => {
    const o = firstVenueFromOffers(offers as OfferRow[]);
    if (o) return o;
    const c = ctx?.venueLabel?.trim();
    if (c) return c;
    if (venueFromCatalog) return venueFromCatalog;
    return null;
  }, [offers, ctx?.venueLabel, venueFromCatalog]);

  const mergedVenueAddress = useMemo(() => {
    const a = firstAddressFromOffers(offers as OfferRow[]);
    if (a) return a;
    const c = ctx?.venueAddress?.trim();
    if (c) return c;
    if (venueAddressFromCatalog) return venueAddressFromCatalog;
    return null;
  }, [offers, ctx?.venueAddress, venueAddressFromCatalog]);

  /**
   * Расписание: предпочтительно sessions[] с API (все даты + minPrice без 1100 SeatList).
   * Fallback — группировка текущих offers (старые ответы / 1 сеанс).
   */
  const allSessionsSorted = useMemo(() => {
    const apiSessions = pageBundle?.sessions?.filter(sessionHasListedSeats);
    if (Array.isArray(apiSessions) && apiSessions.length > 0) {
      let entries = apiSessions.map((s) => {
        const stub: OfferRow = {
          EventDateTime: s.eventDateTime,
          AgentPrice: s.minPrice != null ? String(s.minPrice) : undefined,
          NominalPrice: s.minPrice != null ? String(s.minPrice) : undefined,
          SeatList: [],
        };
        return [s.eventDateTime, [stub]] as [string, OfferRow[]];
      });
      if (sessionHint) {
        const idx = entries.findIndex(([e]) => sessionMatchesHint(e, sessionHint));
        if (idx > 0) {
          const [hit] = entries.splice(idx, 1);
          entries = [hit, ...entries];
        }
      }
      return entries;
    }
    const m = new Map<string, OfferRow[]>();
    for (const o of visibleOffers as OfferRow[]) {
      const k = o.EventDateTime ?? '_';
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(o);
    }
    const entries = Array.from(m.entries());
    entries.sort((a, b) => {
      if (a[0] === '_') return 1;
      if (b[0] === '_') return -1;
      const ta = sessionDate(a[0]).getTime();
      const tb = sessionDate(b[0]).getTime();
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
      return String(a[0]).localeCompare(String(b[0]));
    });
    if (sessionHint) {
      const idx = entries.findIndex(([e]) => sessionMatchesHint(e, sessionHint));
      if (idx > 0) {
        const [hit] = entries.splice(idx, 1);
        entries.unshift(hit);
      }
    }
    return entries;
  }, [pageBundle?.sessions, visibleOffers, sessionHint]);

  const [filterState, setFilterState] = useState<OfferFilterState>({
    zone: 'all',
    priceRange: [0, 1],
    adjacent: 0,
    hidePassage: false,
  });
  /** Лужники: фильтр по сектору стадиона (A101, C143…), не театральные «Партер/Балкон». */
  const [stadiumSectorFilter, setStadiumSectorFilter] = useState<string>('all');
  /** Фильтр ценовой группы на схеме (карусель над картой, как portalbilet). */
  const [mapSelectedPriceKeys, setMapSelectedPriceKeys] = useState<string[]>([]);
  const [ownSeatsFocusNonce, setOwnSeatsFocusNonce] = useState(0);
  const [ownHintDismissed, setOwnHintDismissed] = useState(false);
  const [showAllOfferRows, setShowAllOfferRows] = useState(false);

  const filterInitRepRef = useRef<string | null>(null);
  useEffect(() => {
    filterInitRepRef.current = null;
    setStadiumSectorFilter('all');
  }, [repertoireId]);

  const stadiumSectorOptions = useMemo(() => {
    if (!isFootballStadiumStage) return [];
    const byNorm = new Map<string, string>();
    for (const o of listableOffers as OfferRow[]) {
      const raw = String(o.Sector ?? '').trim();
      if (!raw) continue;
      const norm = normalizeSectorLabel(raw);
      if (!byNorm.has(norm)) byNorm.set(norm, raw);
    }
    return [...byNorm.entries()]
      .sort((a, b) => a[1].localeCompare(b[1], 'ru'))
      .map(([norm, label]) => ({ norm, label }));
  }, [isFootballStadiumStage, listableOffers]);

  useEffect(() => {
    if (!isSuccess || !repertoireId) return;
    if (listableOffers.length === 0) {
      setFilterState({
        zone: 'all',
        priceRange: [0, 1],
        adjacent: 0,
        hidePassage: false,
      });
      return;
    }
    if (filterInitRepRef.current === repertoireId) return;
    filterInitRepRef.current = repertoireId;
    setFilterState({
      zone: 'all',
      priceRange: [pb.min, pb.max],
      adjacent: 0,
      hidePassage: false,
    });
  }, [repertoireId, isSuccess, listableOffers.length, pb.min, pb.max]);

  /** До layoutJsonForStage: Bolshoi hallPreview уже в context/map layout. */
  const zonePreorderHallEarly = useMemo(
    () =>
      parseHallPreviewSectorCheckout(ctx?.stageMap?.layout_json) ||
      parseHallPreviewSectorCheckout(mapByStageId?.layout_json),
    [ctx?.stageMap?.layout_json, mapByStageId?.layout_json],
  );

  const filteredOffers = useMemo(() => {
    // Большой (zone preorder со схемы): фильтр зона/цена/проход не нужен — только схема.
    if (zonePreorderHallEarly || promenade) return listableOffers as OfferRow[];
    if (isFootballStadiumStage) {
      if (stadiumSectorFilter === 'all') return listableOffers as OfferRow[];
      return (listableOffers as OfferRow[]).filter(
        (o) => normalizeSectorLabel(o.Sector) === stadiumSectorFilter,
      );
    }
    // Старт [0,1] до useEffect — иначе SSR/первый кадр режет все офферы (11 900+) → пустой список.
    const [lo, hi] = filterState.priceRange;
    const priceUninitialized = lo === 0 && hi <= 1 && pb.max > 1;
    const state: OfferFilterState = priceUninitialized
      ? { ...filterState, priceRange: [pb.min, pb.max] }
      : filterState;
    return filterOffers(listableOffers as OfferRowLike[], state) as OfferRow[];
  }, [
    zonePreorderHallEarly,
    promenade,
    isFootballStadiumStage,
    listableOffers,
    filterState,
    stadiumSectorFilter,
    pb.min,
    pb.max,
  ]);

  const priceColorMap = useMemo(() => {
    const sorted = Array.from(new Set(listableOffers.map(priceKey))).sort(
      (a, b) => Number(a) - Number(b),
    );
    return buildPriceColorMap(sorted);
  }, [listableOffers]);

  const bySession = useMemo(() => {
    const m = new Map<string, OfferRow[]>();
    for (const o of filteredOffers as OfferRow[]) {
      const k = o.EventDateTime ?? '_';
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(o);
    }
    return m;
  }, [filteredOffers]);

  const sessionEntriesSorted = useMemo(() => {
    const entries = Array.from(bySession.entries());
    if (!sessionHint) return entries;
    return [...entries].sort((a, b) => {
      const ma = sessionMatchesHint(a[0], sessionHint) ? 0 : 1;
      const mb = sessionMatchesHint(b[0], sessionHint) ? 0 : 1;
      return ma - mb;
    });
  }, [bySession, sessionHint]);

  const defaultSessionKey = useMemo(() => {
    if (allSessionsSorted.length === 0) return null;
    if (sessionHint) {
      const hit = allSessionsSorted.find(([e]) => sessionMatchesHint(e, sessionHint));
      if (hit) return hit[0];
    }
    return allSessionsSorted[0][0];
  }, [allSessionsSorted, sessionHint]);

  const selectedSessionKey =
    (pagePlaceholder ? userSessionKey : pageBundle?.offersMeta?.scopedToSession) ??
    defaultSessionKey;
  const pendingNumbers = useMemo(() => visibleOffers.filter(o =>
    (o.EventDateTime ?? '_') === selectedSessionKey && needsSeatConfirmation(stageIdEff, getOfferSeatList(o))),
    [visibleOffers, selectedSessionKey, stageIdEff]);
  const confirmOnly = pendingNumbers.length > 0 && !listableOffers.some(o => (o.EventDateTime ?? '_') === selectedSessionKey);
  const confirmationDate = pendingNumbers.length && selectedSessionKey && selectedSessionKey !== '_'
    ? sessionDate(selectedSessionKey).toLocaleString('ru-RU', {timeZone:'Europe/Moscow'}) : '';
  const setSelectedSessionKey = (next: string) => {
    if (next !== selectedSessionKey) ticketEvent(repertoireId, 'session_selected');
    setUserSessionKey(next);
  };
  const [mapDialogOpen, setMapDialogOpen] = useState(false);
  const [scheduleCollapsed, setScheduleCollapsed] = useState(false);
  const [offerId, setOfferId] = useState<string | null>(null);
  const [seats, setSeats] = useState<string[]>([]);
  const [mapSelectedSeats, setMapSelectedSeats] = useState<HallSelectedSeat[]>([]);
  const [ticketRequest, setTicketRequest] = useState({
    name: '',
    phone: '',
    email: '',
    comment: '',
  });
  const [ticketRequestStatus, setTicketRequestStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [ticketRequestError, setTicketRequestError] = useState<string | null>(null);
  const viewedGoalKeyRef = useRef<string | null>(null);
  const addToCartSnapshotRef = useRef<string | null>(null);
  const hallMapRef = useRef<HTMLDivElement | null>(null);
  const theme = useTheme();
  const fullScreenMap = useMediaQuery(theme.breakpoints.down('sm'));
  const isMobileViewport = useMediaQuery(theme.breakpoints.down('md'));
  useEffect(() => {
    if (!repertoireId) return;
    setOwnHintDismissed(false);
  }, [repertoireId]);

  const flatSessionRows = useMemo(() => {
    const sessionKey = selectedSessionKey ?? defaultSessionKey;
    const out: { dt: string; row: OfferRow }[] = [];
    for (const [dt, rows] of sessionEntriesSorted) {
      if (sessionKey && dt !== sessionKey) continue;
      for (const row of rows) {
        out.push({ dt, row });
      }
    }
    out.sort((a, b) => {
      const ownDelta = Number(isOwnOfferLike(b.row)) - Number(isOwnOfferLike(a.row));
      if (ownDelta !== 0) return ownDelta;
      const pa = Number(priceKey(a.row));
      const pb = Number(priceKey(b.row));
      if (Number.isFinite(pa) && Number.isFinite(pb) && pa !== pb) return pa - pb;
      return 0;
    });
    return out;
  }, [sessionEntriesSorted, selectedSessionKey, defaultSessionKey]);

  const offerRowsPreviewLimit = isFootballStadiumStage ? LUZHNIKI_OFFER_ROWS_PREVIEW : OFFER_ROWS_PREVIEW;

  const groupedOfferRowsForList = useMemo(() => {
    const sliced = showAllOfferRows
      ? flatSessionRows
      : flatSessionRows.slice(0, offerRowsPreviewLimit);
    const order: string[] = [];
    const m = new Map<string, OfferRow[]>();
    for (const { dt, row } of sliced) {
      if (!m.has(dt)) {
        order.push(dt);
        m.set(dt, []);
      }
      m.get(dt)!.push(row);
    }
    return order.map((dt) => {
      const rows = m.get(dt)!;
      rows.sort((a, b) => {
        const ownDelta = Number(isOwnOfferLike(b)) - Number(isOwnOfferLike(a));
        if (ownDelta !== 0) return ownDelta;
        const pa = Number(priceKey(a));
        const pb = Number(priceKey(b));
        if (Number.isFinite(pa) && Number.isFinite(pb) && pa !== pb) return pa - pb;
        return 0;
      });
      return [dt, rows] as [string, OfferRow[]];
    });
  }, [flatSessionRows, showAllOfferRows, offerRowsPreviewLimit]);

  const prevSessionKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (selectedSessionKey === null) return;
    if (prevSessionKeyRef.current !== null && prevSessionKeyRef.current !== selectedSessionKey) {
      setOfferId(null);
      setSeats([]);
      setMapSelectedSeats([]);
      clearCart();
    }
    prevSessionKeyRef.current = selectedSessionKey;
  }, [selectedSessionKey, clearCart]);

  useEffect(() => {
    ensurePublicSessionForCheckout().catch(() => {});
  }, []);

  const toggleSeat = (oid: string, seat: string, available: string[]) => {
    if (offerId !== oid || !seats.includes(seat)) ticketEvent(repertoireId, 'seat_selected');
    setMapSelectedSeats([]);
    if (offerId !== oid) {
      setOfferId(oid);
      setSeats([seat]);
      return;
    }
    setSeats((prev) => {
      if (prev.includes(seat)) return prev.filter((s) => s !== seat);
      if (!available.includes(seat)) return prev;
      return [...prev, seat];
    });
  };

  const handleMapSelectionChange = useCallback((details: HallSelectedSeat[]) => {
    setMapSelectedSeats(details);
    if (details.length === 0) {
      setOfferId(null);
      setSeats([]);
      setPurchaseOpen(false);
      clearCart();
      return;
    }
    ticketEvent(repertoireId, 'seat_selected');
    const primaryOfferId = details[0].offerId;
    setOfferId(primaryOfferId);
    setSeats(details.filter((d) => d.offerId === primaryOfferId).map((d) => d.seat));
  }, [clearCart, setPurchaseOpen, repertoireId]);

  const submitTicketRequest = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = ticketRequest.name.trim();
    const phone = ticketRequest.phone.trim();
    const email = ticketRequest.email.trim();
    const comment = [pendingNumbers.length ? 'Уточнить номера мест на ' + confirmationDate : '',
      ticketRequest.comment.trim()].filter(Boolean).join('\n');
    if (!phone && !email) {
      setTicketRequestStatus('error');
      setTicketRequestError('Оставьте телефон или email, чтобы мы могли ответить.');
      return;
    }
    setTicketRequestStatus('sending');
    setTicketRequestError(null);
    try {
      await submitForm('ticket-request', {
        name,
        phone,
        email,
        comment,
        eventTitle: displayTitle,
        repertoireId,
        venue: mergedVenue,
        venueAddress: mergedVenueAddress,
        pageUrl: typeof window !== 'undefined' ? window.location.href : '',
        source: pendingNumbers.length ? 'ticket_seat_confirmation' : zonePreorderHall && offers.length > 0 ? 'ticket_zone_preorder' : 'ticket_empty_offers',
      });
      ticketEvent(repertoireId, 'no_ticket_submit', true);
      reachMetrikaGoal('no_ticket_submit', {
        repertoire_id: repertoireId || undefined,
        event_title: displayTitle,
      });
      setTicketRequestStatus('sent');
      setTicketRequest({ name: '', phone: '', email: '', comment: '' });
    } catch (err) {
      setTicketRequestStatus('error');
      setTicketRequestError(err instanceof Error ? err.message : 'Не удалось отправить заявку');
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const displayTitle = useMemo(
    () => ctx?.title?.trim() || titleHint,
    [ctx?.title, titleHint],
  );

  const showSeatPins = !prepaid && allowSeatPins(
    stageIdEff, ctx?.stageId, ctx?.stageMap?.stage_external_id, mapByStageId?.stage_external_id,
    ctx?.stageMap?.title, mapByStageId?.title, ctx?.venueLabel, mergedVenue, displayTitle, routeSlug,
  );

  const shareEvent = useCallback(async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    const title = displayTitle || 'Билеты';
    const text = `Билеты: ${title}`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title, text, url });
        return;
      }
      if (url && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
    } catch {
      /* user cancel / clipboard denied */
    }
  }, [displayTitle]);

  const baseTotalRub = useMemo(() => {
    if (mapSelectedSeats.length > 0) {
      /** Ложа целиком: все места в выборе, но цена зоны один раз. */
      const pricedBoxZones = new Set<string>();
      let sum = 0;
      for (const seat of mapSelectedSeats) {
        const price = Number(seat.priceKey);
        if (!Number.isFinite(price) || price <= 0) continue;
        if (seat.boxWhole) {
          const z = seat.sector || '';
          if (pricedBoxZones.has(z)) continue;
          pricedBoxZones.add(z);
        }
        sum += price;
      }
      return sum;
    }
    if (!offerId || seats.length === 0) return 0;
    const row = (offers as OfferRow[]).find((o) => String(o.Id ?? '') === offerId);
    if (!row) return 0;
    const u = Number(priceKey(row));
    if (!Number.isFinite(u)) return 0;
    return u * seats.length;
  }, [mapSelectedSeats, offerId, seats, offers]);

  const mapOfferSelections = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const item of mapSelectedSeats) {
      const list = groups.get(item.offerId) ?? [];
      if (!list.includes(item.seat)) list.push(item.seat);
      groups.set(item.offerId, list);
    }
    return [...groups.entries()].map(([selectionOfferId, selectionSeats]) => ({
      offerId: selectionOfferId,
      seats: selectionSeats,
    }));
  }, [mapSelectedSeats]);

  const purchaseSeats = useMemo(
    () => (mapSelectedSeats.length > 0 ? mapSelectedSeats.map((s) => s.seat) : seats),
    [mapSelectedSeats, seats],
  );

  const purchaseSeatLabels = useMemo(() => {
    if (mapSelectedSeats.length === 0) {
      if (seats.length === 0) return undefined;
      const row = (offers as OfferRow[]).find((o) => String(o.Id ?? '') === offerId);
      if (promenade) return [`Вход без закреплённых мест · ${seats.length} шт.`];
      const sector = String(row?.Sector ?? '').trim();
      const rowLabel = String(row?.Row ?? '').trim();
      if (!sector && !rowLabel) return undefined;
      return seats.map(
        (seat) => `${sector ? `${sector}, ` : ''}${rowLabel ? `${rowLabel} ряд, ` : ''}место ${seat}`,
      );
    }
    /** Зоны: ряд/место — внутренняя бронь, покупателю показываем только зону и количество. */
    if (mapSelectedSeats.every((s) => s.zoneOnly)) {
      const byZone = new Map<string, { qty: number; box: boolean }>();
      for (const s of mapSelectedSeats) {
        const zone = s.sector || 'Зона';
        const cur = byZone.get(zone) ?? { qty: 0, box: false };
        cur.qty += 1;
        if (s.boxWhole) cur.box = true;
        byZone.set(zone, cur);
      }
      return [...byZone].map(([zone, { qty, box }]) =>
        box ? zone : qty > 1 ? `${zone} — ${qty} за билет` : zone,
      );
    }
    return mapSelectedSeats.map(
      (s) => `${s.sector ? `${s.sector}, ` : ''}${s.row ? `${s.row} ряд, ` : ''}место ${s.seat}`,
    );
  }, [mapSelectedSeats, seats, offers, offerId, promenade]);

  /** Дата/время выбранного оффера — для модалки оформления. */
  const purchaseSessionLabel = useMemo(() => {
    if (!offerId) return null;
    const row = (offers as OfferRow[]).find((o) => String(o.Id ?? '') === offerId);
    const dt = row?.EventDateTime;
    if (!dt || dt === '_') return 'Дата сеанса уточняется';
    const { dateLine, time } = formatSessionCard(dt);
    return `${dateLine} · ${time}`;
  }, [offerId, offers]);

  /** Лид героя: только смысловой текст, не склейка заголовков из полного описания. */
  const heroLeadDisplay = useMemo(() => {
    const s = ctx?.heroLead?.trim() || ctx?.descriptionSnippet?.trim();
    if (!s) return null;
    if (s.length <= 360) return s;
    const cut = s.slice(0, 357).trimEnd();
    const lastSpace = cut.lastIndexOf(' ');
    const base = lastSpace > 220 ? cut.slice(0, lastSpace) : cut;
    return `${base}…`;
  }, [ctx?.heroLead, ctx?.descriptionSnippet]);

  const heroKickerDisplay = ctx?.heroKicker?.trim() || null;
  const heroSublineDisplay = useMemo(
    () => resolveHeroSublineForTicketPage(ctx?.heroSubline, mergedVenue),
    [ctx?.heroSubline, mergedVenue],
  );
  const heroDateSublineOnly = useMemo(
    () => heroSublineWithoutDuplicateVenue(heroSublineDisplay, mergedVenue),
    [heroSublineDisplay, mergedVenue],
  );

  const ticketHref = `${location.pathname}${location.search}`;
  const requiresFanId = useMemo(
    () =>
      ctx?.requiresFanId === true ||
      isFanIdRequiredForRepertoire(repertoireId) ||
      isFanIdRequiredForSlug(routeSlug),
    [ctx?.requiresFanId, repertoireId, routeSlug],
  );

  const buildCartSnapshot = useCallback((): TicketCartSnapshot | null => {
    if (!repertoireId || !offerId || purchaseSeats.length === 0) return null;
    return {
      repertoireId,
      offerId,
      seats: purchaseSeats,
      mapSelectedSeats,
      eventTitle: displayTitle,
      baseTotalRub,
      sessionLabel: purchaseSessionLabel,
      seatLabels: purchaseSeatLabels,
      mapOfferSelections: mapOfferSelections.length > 0 ? mapOfferSelections : undefined,
      descriptionLead:
        heroLeadDisplay ??
        (mergedVenue
          ? `Площадка: ${mergedVenue}${mergedVenueAddress ? `, ${mergedVenueAddress}` : ''}`
          : null),
      venueLabel: mergedVenue || null,
      ticketHref,
      requiresFanId,
      requiresPassportManager:
        mapSelectedSeats.length > 0 && mapSelectedSeats.every((s) => s.zoneOnly === true),
    };
  }, [
    repertoireId,
    offerId,
    purchaseSeats,
    mapSelectedSeats,
    displayTitle,
    baseTotalRub,
    purchaseSessionLabel,
    purchaseSeatLabels,
    mapOfferSelections,
    heroLeadDisplay,
    mergedVenue,
    mergedVenueAddress,
    ticketHref,
    requiresFanId,
  ]);

  const openPurchaseWithHold = useCallback(async () => {
    const snapshot = cart ?? buildCartSnapshot();
    if (!snapshot) return;
    const ok = await ensureSeatHold(snapshot);
    if (ok) setPurchaseOpen(true);
  }, [cart, buildCartSnapshot, ensureSeatHold, setPurchaseOpen]);

  const cartRestoreRef = useRef(false);
  /** Предыдущий cart: чистим локальный выбор только при реальном clearCart (null ← non-null). */
  const prevCartRef = useRef(cart);

  useEffect(() => {
    cartRestoreRef.current = false;
  }, [repertoireId]);

  useEffect(() => {
    if (!repertoireId || cartRestoreRef.current) return;
    if (cart?.repertoireId === repertoireId && cart.seats.length > 0) {
      setOfferId(cart.offerId);
      setSeats(cart.seats);
      setMapSelectedSeats(cart.mapSelectedSeats ?? []);
      cartRestoreRef.current = true;
    }
  }, [repertoireId, cart]);

  useEffect(() => {
    const prev = prevCartRef.current;
    prevCartRef.current = cart;
    // Раньше: cart===null + уже есть seats → wipe. На первом клике setCart ещё в другом
    // effect → гонка: выбор сбрасывался, плашка жила из sessionStorage, схема/модалка — 0.
    if (prev != null && cart == null) {
      setOfferId(null);
      setSeats([]);
      setMapSelectedSeats([]);
      setPurchaseOpen(false);
    }
  }, [cart, setPurchaseOpen]);

  useEffect(() => {
    if (!repertoireId || !offerId || purchaseSeats.length === 0) return;
    setCart({
      repertoireId,
      offerId,
      seats: purchaseSeats,
      mapSelectedSeats,
      eventTitle: displayTitle,
      baseTotalRub,
      sessionLabel: purchaseSessionLabel,
      seatLabels: purchaseSeatLabels,
      mapOfferSelections: mapOfferSelections.length > 0 ? mapOfferSelections : undefined,
      descriptionLead:
        heroLeadDisplay ??
        (mergedVenue
          ? `Площадка: ${mergedVenue}${mergedVenueAddress ? `, ${mergedVenueAddress}` : ''}`
          : null),
      venueLabel: mergedVenue || null,
      ticketHref,
      requiresFanId,
      requiresPassportManager:
        mapSelectedSeats.length > 0 && mapSelectedSeats.every((s) => s.zoneOnly === true),
    });
  }, [
    repertoireId,
    offerId,
    purchaseSeats,
    mapSelectedSeats,
    displayTitle,
    baseTotalRub,
    purchaseSessionLabel,
    purchaseSeatLabels,
    mapOfferSelections,
    heroLeadDisplay,
    mergedVenue,
    mergedVenueAddress,
    ticketHref,
    requiresFanId,
    setCart,
  ]);

  const coverPlaceholder = useMemo(
    () => eventCategoryPlaceholderUrl({ title: displayTitle }),
    [displayTitle],
  );

  /** Широкий hero — баннер (landscape), иначе постер. */
  const coverUrl = useMemo(() => {
    const poster = ctx?.posterUrl || posterQ || null;
    const banner = ctx?.bannerUrl || bannerQ || null;
    return resolveEventHeroUrl({
      title: displayTitle,
      venue: mergedVenue,
      imageUrl: poster,
      bannerUrl: banner,
    });
  }, [ctx?.bannerUrl, ctx?.posterUrl, bannerQ, posterQ, displayTitle, mergedVenue]);

  const heroFocus = useMemo(() => resolveHeroObjectPosition(coverUrl), [coverUrl]);

  const posterSideUrl = useMemo(() => {
    return resolveEventCoverUrl({
      title: displayTitle,
      venue: mergedVenue,
      imageUrl: ctx?.posterUrl || posterQ,
      bannerUrl: ctx?.bannerUrl || bannerQ,
    });
  }, [ctx?.posterUrl, ctx?.bannerUrl, posterQ, bannerQ, displayTitle, mergedVenue]);

  const sessionChipLabel = useMemo(() => {
    const n = allSessionsSorted.length;
    if (n <= 0) return null;
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return `${n} сеанс`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} сеанса`;
    return `${n} сеансов`;
  }, [allSessionsSorted.length]);

  // The hero and JSON-LD must describe the same verified performance.
  const currentPage = pagePlaceholder || pageError ? undefined : pageBundle;
  // The SSR payload deliberately omits seat rows. Only the API count or an
  // unconfirmed source can establish request mode before hydration.
  const requestOnly = confirmOnly || Boolean(currentPage && (staleSchedule || currentPage.offersMeta?.offersFullCount === 0));
  const minPriceHero = currentPage?.seoEvent?.offers?.lowPrice ?? null;

  const alternativeCard = useRef<HTMLButtonElement>(null);
  const alternative = !currentPage || requestOnly || cart || seats.length || mapSelectedSeats.length ||
    currentPage.context.repertoireId !== repertoireId || currentPage.offersMeta?.scopedToSession !== selectedSessionKey
    ? null
    : cheaperDate(repertoireId, currentPage.sessions, selectedSessionKey, minPriceHero);

  const isSupercupSportCheckout = isSupercupNnRepertoire(repertoireId);

  useEffect(() => {
    if (isSupercupSportCheckout) setScheduleCollapsed(true);
  }, [isSupercupSportCheckout]);

  const supercupDaysLeftLabel = useMemo(() => {
    if (!isSupercupSportCheckout) return null;
    const dt = allSessionsSorted[0]?.[0];
    if (!dt || dt === '_') return null;
    const eventDay = sessionDate(dt);
    if (Number.isNaN(eventDay.getTime())) return null;
    const diff = moscowDay(eventDay) - moscowDay(new Date());
    if (diff < 0) return 'Матч прошёл';
    if (diff === 0) return 'Сегодня';
    if (diff === 1) return 'Остался 1 день';
    const mod10 = diff % 10;
    const mod100 = diff % 100;
    let word = 'дней';
    if (mod10 === 1 && mod100 !== 11) word = 'день';
    else if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) word = 'дня';
    return `Осталось ${diff} ${word}`;
  }, [isSupercupSportCheckout, allSessionsSorted]);

  /** Срочность для HOT LP (Баядерка до 13.11 и др. ≤3 дня). */
  const hotUrgencyLabel = useMemo(() => {
    const slug = String(routeKey || repertoireId || '').toLowerCase();
    const isHotUrgent =
      slug.includes('bayaderka') ||
      slug.includes('turandot') ||
      slug.includes('chaika-2026') ||
      slug.includes('kabala') ||
      slug === 'gamlet';
    if (!isHotUrgent) return null;
    const iso =
      allSessionsSorted[0]?.[0] ||
      ctx?.beginDateTime ||
      resolvedEventFromSlug?.isoDate ||
      null;
    if (!iso || iso === '_') return null;
    const eventDay = sessionDate(iso);
    if (Number.isNaN(eventDay.getTime())) return null;
    const diff = moscowDay(eventDay) - moscowDay(new Date());
    if (diff < 0 || diff > 3) return null;
    if (diff === 0) return 'Сегодня';
    if (diff === 1) return 'Завтра';
    return `Через ${diff} дня`;
  }, [
    routeKey,
    repertoireId,
    allSessionsSorted,
    ctx?.beginDateTime,
    resolvedEventFromSlug?.isoDate,
  ]);

  const stageSvg = useMemo(() => {
    if (isFootballStadiumStageEarly) {
      const fromMap = mapByStageId?.svg_markup?.trim();
      if (fromMap) return fromMap;
      if (isLuzhnikiConcertRepertoire(repertoireId)) return LUZHNIKI_CONCERT_FALLBACK_SVG;
      if (!stageMapFetched) return null;
      return mapByStageId?.svg_markup ?? ctx?.stageMap?.svg_markup ?? null;
    }
    if (!stageIdEff) return ctx?.stageMap?.svg_markup ?? null;
    if (ctx?.stageId === stageIdEff && ctx?.stageMap?.svg_markup) {
      return ctx.stageMap.svg_markup;
    }
    if (!stageMapFetched) {
      return ctx?.stageId === stageIdEff ? ctx?.stageMap?.svg_markup ?? null : null;
    }
    return (
      mapByStageId?.svg_markup ??
      (ctx?.stageId === stageIdEff ? ctx?.stageMap?.svg_markup ?? null : null)
    );
  }, [
    isFootballStadiumStageEarly,
    repertoireId,
    stageIdEff,
    stageMapFetched,
    mapByStageId?.svg_markup,
    ctx?.stageId,
    ctx?.stageMap,
    ctx?.stageMap?.svg_markup,
  ]);

  const stageLayout = useMemo(() => {
    if (!stageIdEff) return ctx?.stageMap?.layout_json;
    const ctxLayout =
      ctx?.stageId === stageIdEff ? (ctx?.stageMap?.layout_json as Record<string, unknown> | null) : null;
    const mapLayout = mapByStageId?.layout_json as Record<string, unknown> | undefined;

    /** Лужники: sellableSeats с GET /map (adaptLuzhniki + live offers), тяжёлое — из контекста. */
    if (isLuzhnikiConcertRepertoire(repertoireId) && !stageMapFetched) {
      return { ...(ctxLayout ?? {}), ...LUZHNIKI_CONCERT_FALLBACK_LAYOUT };
    }

    if (isFootballStadiumStage && mapLayout && stageMapFetched) {
      const omitSeatCloud = parseOmitClientSeatCoordinateCloud(mapLayout);
      return {
        ...(ctxLayout ?? mapLayout),
        ...mapLayout,
        pbiletCategoryCheckout:
          mapLayout.pbiletCategoryCheckout === true || ctxLayout?.pbiletCategoryCheckout === true,
        omitClientSeatCoordinateCloud:
          mapLayout.omitClientSeatCoordinateCloud === true || omitSeatCloud,
        sellableSeats: Array.isArray(mapLayout.sellableSeats) ? mapLayout.sellableSeats : [],
        sellableSeatsFromLiveOffers: mapLayout.sellableSeatsFromLiveOffers === true,
        allSeatCoordinates: omitSeatCloud
          ? undefined
          : (ctxLayout?.allSeatCoordinates ?? mapLayout.allSeatCoordinates),
        seats: ctxLayout?.seats ?? mapLayout.seats,
        sectorMode: ctxLayout?.sectorMode ?? mapLayout.sectorMode,
        svg_markup: ctxLayout?.svg_markup ?? mapLayout.svg_markup,
      };
    }

    if (ctxLayout) return ctxLayout;
    if (!stageMapFetched) {
      return ctx?.stageId === stageIdEff ? ctx?.stageMap?.layout_json ?? null : null;
    }
    return mapLayout ?? (ctx?.stageId === stageIdEff ? ctx?.stageMap?.layout_json ?? null : null);
  }, [
    stageIdEff,
    stageMapFetched,
    isFootballStadiumStage,
    repertoireId,
    mapByStageId?.layout_json,
    ctx?.stageId,
    ctx?.stageMap,
    ctx?.stageMap?.layout_json,
  ]);

  const production = performanceHall(repertoireId, stageIdEff);
  const specialMap = useMemo(
    () => stageIdEff === GREAT_CIRCUS && stageSvg ? circusHall(stageLayout,stageSvg) :
      production === 'hodzha' && stageSvg ? hodzhaHall(stageLayout) : null,
    [stageIdEff, production, stageSvg, stageLayout],
  );
  const otherStage = alternateVakhtangovStage(stageIdEff);
  const ramtList = stageIdEff === '5f4d7f1d9a3e0700303116ba' && ramtNeedsList(
    stageIdEff, stageLayout, (listableOffers as OfferRow[]).filter(
      o => (o.EventDateTime ?? '_') === (selectedSessionKey ?? defaultSessionKey),
    ),
  );
  const productionLayout = stageLayout as {
    productionStage?: string; productionId?: string; productionHall?: string; productionDates?: string[]; restrictedStalls?: string[];
  } | null;
  const verifiedShow = Boolean(repertoireId && productionLayout?.productionStage === stageIdEff &&
    productionLayout?.productionId === repertoireId &&
    (!guestStage || productionLayout.productionDates?.includes((selectedSessionKey ?? defaultSessionKey ?? '').slice(0,10))));
  // The small stage also hosts a regular end-stage layout. Reject cached maps
  // from a different production in both directions.
  const specialLayout = historicalShow || vipCenterShow || stageIdEff === '603ad0e413cd03003015d809' ||
    stageIdEff === '6b1929e99cdb910030e37c83' ||
    stageIdEff === '6557c5863bd226003014fbcb' ||
    stageIdEff === '639ca356d6cfc5004d20dd17' ||
    stageIdEff === '5f5f29bedfdc28003038f107' ||
    stageIdEff === '5f917bba35dae10030191e22' ||
    stageIdEff === '6b0040869cdb910030e37c59' ||
    stageIdEff === '656a40763bd226003014fd52' ||
    stageIdEff === '656b34263bd226003014fdaa' ||
    stageIdEff === '66f15e6f09a369003081a002' ||
    stageIdEff === '6993101446a4d000309ecc60' ||
    stageIdEff === '5fc3774c7da1fe003118c5d8' ||
    stageIdEff === '60af38ff261aed00321035ae' ||
    stageIdEff === '6ad23ff0e7a769003011e9d1' ||
    stageIdEff === '6adf09809cdb910030e37c15' ||
    stageIdEff === '6557ca9a3bd226003014fbd5' ||
    stageIdEff === '6557ca3f3bd226003014fbd3' ||
    stageIdEff === '66f1711109a369003081a03a' ||
    stageIdEff === '5eedcef80d3a2a00310b4c90' || stageIdEff === '5fd89ce97da1fe003118c7fc' ||
    stageIdEff === '6027aa90cd73ba0030c21d08' ||
    stageIdEff === '6027aad2cd73ba0030c21d0c' || stageIdEff === '6910b34346a4d000309ec8ca' ||
    (stageIdEff === '603ad47e13cd03003015d813' && (productionLayout?.productionId ||
      repertoireId === '6735c3a7569a15f2087b7e81' || repertoireId === '6735c3a7569a15f2087b7e6c'));
  const requiresShow = specialLayout || guestStage || newSpace || otherStage === 'Симоновская сцена' || stageIdEff === '5f4d7fb59a3e0700303116be';
  const wrongStage = (requiresShow && !verifiedShow) || (otherStage && (
    (stageLayout as {pbilet?:{layoutId?:string}} | null)?.pbilet?.layoutId === '1564' ||
    mapByStageId?.stage_external_id === '5f3dedaa08192a003157dc6d'
  ));
  const staleShalom = stageIdEff === SHALOM_MAIN &&
    (stageLayout as {seats?:unknown[]} | null)?.seats?.length === 139;
  const hallSvg = wrongStage || ramtList || staleShalom ? null : specialMap?.svg ?? stageSvg;
  const layoutJsonForStage = specialMap?.layout ?? stageLayout;

  const restrictedSeat = useMemo(
    () => isMhtChekhovMainStageId(stageIdEff) ? mhtRestrictedSeats(layoutJsonForStage) : null,
    [stageIdEff, layoutJsonForStage],
  );
  const restrictedPlaces = new Set(verifiedShow ? productionLayout?.restrictedStalls : []);
  const viewNotes = new Set<string>();
  if (restrictedPlaces.size) {
    for (const offer of listableOffers as OfferRow[]) {
      if ((offer.EventDateTime ?? '_') !== (selectedSessionKey ?? defaultSessionKey)) continue;
      for (const n of offer.SeatList ?? []) {
        if (restrictedPlaces.has(offer.Row + ':' + n)) viewNotes.add('ряд ' + offer.Row + ', место ' + n);
      }
    }
  }
  function viewWarning(row: OfferRow, seats: string[]) {
    const restricted = seats.filter(seat => restrictedPlaces.has(row.Row + ':' + seat) ||
      restrictedSeat?.(row.Sector, row.Row, seat));
    return restricted.length ? (
      <Typography variant="body2" sx={{ fontWeight: 700, mb: 1 }}>
        Ограниченный обзор · {restricted.length === 1 ? 'место' : 'места'} {restricted.join(', ')}
      </Typography>
    ) : null;
  }

  const seatSelectionDisabledUi = useMemo(() => {
    const lj = layoutJsonForStage;
    if (!lj || typeof lj !== 'object') return false;
    return (lj as Record<string, unknown>).seatSelectionDisabled === true;
  }, [layoutJsonForStage]);

  /**
   * Большой театр: в продаже зоны, а не конкретные места. Нужной зоны может
   * не быть в наличии — тогда предлагаем оформить предзаказ заявкой.
   */
  const zonePreorderHall = useMemo(
    () => parseHallPreviewSectorCheckout(layoutJsonForStage),
    [layoutJsonForStage],
  );

  const hideSeatListUi = useMemo(() => {
    if (ctx?.checkoutHideSeatList === true) return true;
    if (parseHideSeatList(layoutJsonForStage)) return true;
    if (isSupercupNnRepertoire(repertoireId)) return true;
    if (isLuzhnikiConcertRepertoire(repertoireId)) return true;
    if (parsePbiletCategoryCheckout(layoutJsonForStage)) return true;
    if (parseHallPreviewSectorCheckout(layoutJsonForStage)) return true;
    return false;
  }, [ctx?.checkoutHideSeatList, layoutJsonForStage, repertoireId]);

  /** Контекст /page уже без карты (не deferred) — не ждём вторичный fetch, чтобы не рисовать 56vh «Загрузка». */
  const contextSaysNoHallMap =
    Boolean(ctx) &&
    !ctxLoading &&
    ctx?.stageMap == null &&
    !svgDeferred &&
    !isFootballStadiumStageEarly;

  /** Не показывать «план недоступен», пока ждём контекст или fetch карты по stageId (избегаем ложной заглушки). */
  const hallMapLoadSettled = useMemo(() => {
    if (ctxLoading) return false;
    if (isFootballStadiumStageEarly && repertoireId.trim()) return stageMapFetched;
    if (!stageIdEff) return true;
    if (hasUsableHallSvgFromContext) return true;
    if (contextSaysNoHallMap) return true;
    return stageMapFetched;
  }, [
    ctxLoading,
    stageIdEff,
    hasUsableHallSvgFromContext,
    stageMapFetched,
    isFootballStadiumStageEarly,
    repertoireId,
    contextSaysNoHallMap,
  ]);

  const showHallMissingCard = Boolean(!hallSvg && hallMapLoadSettled);

  /** Блок схемы сразу, пока тянем SVG/layout (Лужники deferred и т.п.). */
  const showHallMapShell = useMemo(() => {
    if (showHallMissingCard) return false;
    if (!stageIdEff && !isFootballStadiumStageEarly) return false;
    // Нет карты в page-context — не оставляем белую «Загрузка схемы» на полэкрана.
    if (contextSaysNoHallMap && !hallSvg) return false;
    return Boolean(hallSvg) || !hallMapLoadSettled || svgDeferred || isFootballStadiumStage;
  }, [
    showHallMissingCard,
    stageIdEff,
    isFootballStadiumStageEarly,
    hallMapLoadSettled,
    hallSvg,
    svgDeferred,
    isFootballStadiumStage,
    contextSaysNoHallMap,
  ]);

  /** Без схемы список мест раскрыт сразу (не accordion). Расписание всегда выше, под баннером. */
  const seatListPrimary = Boolean(!hallSvg && !showHallMapShell);

  /** После ответа API офферов нет (конец продажи / пусто) — всё равно можно показать схему зала. */
  const noOffersAfterFetch =
    !isLoading && !pageFetching && (isSuccess || isError) && offers.length === 0;

  /** Смена сеанса: keepPreviousData ещё держит чужой EventDateTime — не рисуем чужие места. */
  const sessionOffersPending = useMemo(() => {
    if (waitingForOffers) return true;
    if (!pageFetching || !selectedSessionKey || selectedSessionKey === '_') return false;
    if (offers.length === 0) return true;
    return !(offers as OfferRow[]).some((o) => (o.EventDateTime ?? '_') === selectedSessionKey);
  }, [waitingForOffers, pageFetching, selectedSessionKey, offers]);

  /** Ключ сеанса для карты: без офферов используем «_», чтобы отрисовать подложку без выбора даты. */
  const hallMapSessionKey = useMemo(() => {
    const key = selectedSessionKey ?? defaultSessionKey;
    if (key) return key;
    if (noOffersAfterFetch) return '_';
    if (isFootballStadiumStageEarly) return '_';
    return null;
  }, [selectedSessionKey, defaultSessionKey, noOffersAfterFetch, isFootballStadiumStageEarly]);

  const alertSessionDt =
    hallMapSessionKey && hallMapSessionKey !== '_' ? hallMapSessionKey : null;

  const hallMapReady = Boolean(hallSvg?.trim() && hallMapSessionKey);

  /**
   * CWV: don't parse/paint TicketHallInteractiveBlock until near viewport + idle.
   * Fixed-height stage → no CLS when chunk mounts.
   */
  const hallStageRef = useRef<HTMLDivElement | null>(null);
  const [hallInView, setHallInView] = useState(false);
  const [hallIdleReady, setHallIdleReady] = useState(false);
  useEffect(() => {
    if (!hallMapReady || sessionOffersPending) {
      setHallInView(false);
      return;
    }
    const el = hallStageRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setHallInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setHallInView(true);
          io.disconnect();
        }
      },
      // No large rootMargin: keeps hall JS off first paint / LH lab (map is below hero).
      { root: null, rootMargin: '0px', threshold: 0.05 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hallMapReady, sessionOffersPending]);
  useEffect(() => {
    if (!hallInView) {
      setHallIdleReady(false);
      return;
    }
    let cancelled = false;
    const arm = () => {
      if (!cancelled) setHallIdleReady(true);
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(arm, { timeout: 900 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(id);
      };
    }
    const t = window.setTimeout(arm, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [hallInView]);
  const mountHallInteractive = hallMapReady && hallInView && hallIdleReady;

  /** Офферы выбранного сеанса для схемы (при архивном событии список пустой, секторный режим остаётся ориентиром). */
  const offersForMap = useMemo(() => {
    if (!hallMapSessionKey) return [];
    return (listableOffers as OfferRow[]).filter(
      (o) => (o.EventDateTime ?? '_') === hallMapSessionKey,
    );
  }, [hallMapSessionKey, listableOffers]);

  /** Фокус карты — только клик по сектору на схеме, не фильтр списка. */
  const mapFocusSectorNorm: string | null = null;

  const mapSessionShortDate = useMemo(() => {
    const dt = hallMapSessionKey;
    if (!dt || dt === '_') return null;
    const d = sessionDate(dt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit' });
  }, [hallMapSessionKey]);

  const categoryPreviewImageUrl = useMemo(
    () => absoluteUrl(origin, coverUrl || posterSideUrl) ?? null,
    [origin, coverUrl, posterSideUrl],
  );

  useEffect(() => {
    setMapSelectedPriceKeys([]);
  }, [hallMapSessionKey]);

  const priceChipsForMap = useMemo((): PriceFilterChip[] => {
    // Только офферы с конкретными местами: иначе чип ведёт на «0 мест» на схеме.
    const displayableOffers = offersForMap.filter((o) => getOfferSeatList(o).length > 0);
    const keys = Array.from(new Set(displayableOffers.map(priceKey))).filter(
      (pk) => Number.isFinite(Number(pk)) && Number(pk) > 0,
    );
    const ownPriceKeys = new Set(
      displayableOffers
        .filter((o) => isOwnOfferLike(o))
        .map(priceKey)
        .filter((pk) => Number.isFinite(Number(pk)) && Number(pk) > 0),
    );
    keys.sort((a, b) => {
      const ownA = ownPriceKeys.has(a) ? 0 : 1;
      const ownB = ownPriceKeys.has(b) ? 0 : 1;
      if (ownA !== ownB) return ownA - ownB;
      return Number(a) - Number(b);
    });
    const maxPrice = Math.max(0, ...keys.map((pk) => Number(pk)));
    return keys.map((pk, i) => ({
      priceKey: pk,
      price: Number(pk),
      color: priceColorMap.get(pk) ?? colorForPriceIndex(i),
      showPlus: keys.length > 1 && Number(pk) === maxPrice,
      ownBest: ownPriceKeys.has(pk),
    }));
  }, [offersForMap, priceColorMap]);

  const ownHint = useMemo(() => ownOffersHint(offersForMap), [offersForMap]);
  const ownHintColor = ownHint
    ? priceColorMap.get(ownHint.priceKey) ?? colorForPriceIndex(0)
    : null;

  /**
   * Чипы: multi-select. Офферы на схему всегда полные — фильтр только подсвечивает
   * цены (иначе МХТ терял места: subset офферов не матчился с SVG → всё серое).
   */
  const handleMapPriceSelect = useCallback((pk: string) => {
    const key = normalizePriceKey(pk);
    setMapSelectedPriceKeys((cur) =>
      cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key],
    );
  }, []);

  const handleMapPriceReset = useCallback(() => {
    setMapSelectedPriceKeys([]);
  }, []);

  const showOwnBestPriceGroup = useCallback(() => {
    if (!ownHint) return;
    setOwnSeatsFocusNonce((v) => v + 1);
    hallMapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (isMobileViewport) setMapDialogOpen(true);
  }, [ownHint, isMobileViewport]);

  const dismissOwnHint = useCallback(() => {
    setOwnHintDismissed(true);
  }, []);

  const hallSchemeSubtitle = useMemo(() => {
    if (confirmOnly) return 'Схема для ориентира. Доступные ряды и цены указаны под схемой.';
    if (prepaid) return PREORDER_TERMS;
    if (parseHallPreviewSectorCheckout(layoutJsonForStage)) {
      return 'Партер, амфитеатр, бельэтаж, ярус или ложа. В секторе — число мест, ложу берут целиком. Билеты пришлём после старта продаж.';
    }
    if (seatSelectionDisabledUi) {
      const lj = layoutJsonForStage as Record<string, unknown> | undefined;
      const pbilet = lj?.pbilet as Record<string, unknown> | undefined;
      const seatsArr = Array.isArray(lj?.seats) ? lj.seats : [];
      if (String(pbilet?.previewMode ?? '') === 'coordinates_background_only') {
        return 'План трибун для ориентира (как у билетного оператора). Отметки отдельных мест появятся после выгрузки координат из билетной системы или сохранения снимка API pbilet.';
      }
      if (
        seatsArr.length >= 2 &&
        lj?.grayHallWhenNoOffers !== false &&
        offersForMap.length === 0
      ) {
        return 'Все места на схеме показаны серым для ориентира. Когда появятся данные GetBilet, доступность и цены подсветятся на этих же координатах.';
      }
      return 'Схема для ориентира: при включённой модели мест — точки могут быть упрощёнными; выбор мест и покупка появятся после запуска продаж.';
    }
    if (noOffersAfterFetch) {
      return 'Продажа билетов по этому мероприятию сейчас недоступна — схема мест проведения для ориентира.';
    }
    if (isLuzhnikiConcertRepertoire(repertoireId)) {
      return 'Сектор → места; танцпол/фан-зона → количество → «К оплате». Бронь ~13 мин; у оператора места закрепятся после оплаты.';
    }
    return 'Кликните по свободному месту на схеме, затем нажмите «Забронировать» — бронь сохранится у нас ~13 мин для оплаты; у оператора места закрепятся после оплаты.';
  }, [
    prepaid,
    confirmOnly,
    layoutJsonForStage,
    noOffersAfterFetch,
    offersForMap.length,
    seatSelectionDisabledUi,
    repertoireId,
  ]);

  useEffect(() => {
    if (!offerId) return;
    const still = offersForMap.some((o) => String(o.Id ?? '') === offerId);
    if (!still) {
      setOfferId(null);
      setSeats([]);
      setMapSelectedSeats([]);
    }
  }, [offersForMap, offerId]);

  const colorSeat = useCallback(
    (p: string) => priceColorMap.get(p) ?? colorForPriceIndex(0),
    [priceColorMap],
  );

  const selectedOfferForMap = useMemo(
    () => (offerId ? (offersForMap.find((o) => String(o.Id ?? '') === offerId) ?? null) : null),
    [offerId, offersForMap],
  );

  const resetSelectedSeats = useCallback(() => {
    setOfferId(null);
    setSeats([]);
    setMapSelectedSeats([]);
    setPurchaseOpen(false);
    clearCart();
  }, [clearCart, setPurchaseOpen]);

  const navigateToPlacesList = useCallback(() => {
    setMapDialogOpen(false);
    requestAnimationFrame(() => {
      document.getElementById('ticket-places-and-prices')?.scrollIntoView({ behavior: 'smooth' });
    });
  }, []);

  // До ответа /page в DOM есть только начало расписания. Запоминаем намерение,
  // а цель прокрутки выбираем после появления схемы или подтверждения режима списка.
  const [seatPickKey, setSeatPickKey] = useState<string | null>(null);
  const seatPickPending = seatPickKey === location.key;

  useEffect(() => {
    setSeatPickKey(location.hash === '#hall' ? location.key : null);
  }, [location.key, location.hash]);

  useEffect(() => {
    if (!seatPickPending || !repertoireId || ctxLoading) return;
    if (requestOnly ? isLoading : !hallMapLoadSettled || sessionOffersPending) return;
    const frame = requestAnimationFrame(() => {
      const target = requestOnly
        ? document.getElementById('ticket-request')
        : showHallMapShell
          ? hallMapRef.current
          : document.getElementById('ticket-places-and-prices');
      if (target) {
        smoothScrollToElement(target, { offsetExtra: 16, minMs: 720, maxMs: 1500 });
      }
      setSeatPickKey(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [seatPickPending, repertoireId, ctxLoading, hallMapLoadSettled, sessionOffersPending, showHallMapShell, requestOnly, isLoading]);

  const ogImage = absoluteUrl(origin, coverUrl || posterSideUrl);

  const canonicalSourceTitle = useMemo(
    () => ctx?.title?.trim() || resolvedEventFromSlug?.title?.trim() || '',
    [ctx?.title, resolvedEventFromSlug],
  );

  /**
   * Канон — public_slug (название + площадка, без даты).
   * Пока колонка пустая, manual-ключ остаётся как есть, чтобы не уехать в slugify(title) и 404.
   */
  const canonicalSlug = useMemo(() => {
    const pub = (ctx?.publicSlug || resolvedEventFromSlug?.publicSlug || '').trim().toLowerCase();
    if (pub && !looksLikeGetbiletId(pub)) return pub;
    const rid = repertoireId.trim();
    // SSR and sitemap use the ID until the server publishes a routable slug.
    if (routeKeyIsId && rid) return rid;
    if (rid && looksLikeManualTicketRouteKey(rid)) return rid.toLowerCase();
    if (routeSlugIsManual && routeSlug) return routeSlug.trim().toLowerCase();
    return slugify(canonicalSourceTitle) || 'event';
  }, [
    ctx?.publicSlug,
    resolvedEventFromSlug?.publicSlug,
    routeKeyIsId,
    repertoireId,
    routeSlug,
    routeSlugIsManual,
    canonicalSourceTitle,
  ]);

  const canonicalTicketPath = useMemo(() => {
    if (!canonicalSlug || canonicalSlug === 'event') return '/events';
    return `/ticket/${canonicalSlug}`;
  }, [canonicalSlug]);

  const searchStrForCanonical = useMemo(() => searchParams.toString(), [searchParams]);

  const alertTicketPath = useMemo(() => {
    const q = searchStrForCanonical?.trim();
    return q ? `${canonicalTicketPath}?${q}` : canonicalTicketPath;
  }, [canonicalTicketPath, searchStrForCanonical]);

  useEffect(() => {
    registerCard(repertoireId, displayTitle, mergedVenue);
    ticketEvent(repertoireId, 'view_event_page', true);
    if (new URLSearchParams(location.search).get('payment') === 'failed') ticketEvent(repertoireId, 'payment_return_failed');
    return watchPicker(repertoireId);
  }, [repertoireId, displayTitle, mergedVenue, location.search, isLoading]);

  useEffect(() => {
    if (!repertoireId || !displayTitle) return;
    if (pageError) ticketEvent(repertoireId, 'offers_error');
    else if (!pageFetching && !waitingForOffers && (requestOnly || noOffersAfterFetch)) ticketEvent(repertoireId, 'no_tickets');
    if (mapFailure && !mapFetching) ticketEvent(repertoireId, 'map_error');
  }, [repertoireId, displayTitle, pageError, pageFetching, waitingForOffers, requestOnly, noOffersAfterFetch, mapFailure, mapFetching]);

  useEffect(() => {
    if (!displayTitle || !repertoireId) return;
    const key = repertoireId;
    if (viewedGoalKeyRef.current === key) return;
    reachMetrikaGoal('view_event_page', {
      repertoire_id: repertoireId || undefined,
      event_title: displayTitle,
    });
    viewedGoalKeyRef.current = key;
  }, [repertoireId, displayTitle]);

  useEffect(() => {
    if (!purchaseOpen || purchaseSeats.length === 0) return;
    const snapshot = `${repertoireId || 'no-rep'}::${offerId || 'no-offer'}::${purchaseSeats.join(',')}`;
    if (addToCartSnapshotRef.current === snapshot) return;
    reachMetrikaGoal('add_to_cart', {
      repertoire_id: repertoireId || undefined,
      offer_id: offerId || undefined,
      items_count: purchaseSeats.length,
      total_rub: baseTotalRub,
    });
    addToCartSnapshotRef.current = snapshot;
  }, [purchaseOpen, purchaseSeats, repertoireId, offerId, baseTotalRub]);

  useEffect(() => {
    document.body.setAttribute('data-page', '/ticket');
    return () => document.body.removeAttribute('data-page');
  }, []);

  useEffect(() => {
    if (slugFailure instanceof TicketReadLimit || routeKeyIsId || !routeSlug || !slugResolveFetched) return;
    if (legacyRepertoireId.trim() && (legacySlug?.trim() || '')) return;
    if (routeSlug === DEMO_REPERTOIRE_ID) return;
    if (repertoireId) return;
    if (isBlockedTicketSlug(routeSlug)) {
      navigate('/events', { replace: true });
      return;
    }
    if (!resolvedEventFromSlug) {
      navigate('/events', { replace: true });
    }
  }, [
    navigate,
    resolvedEventFromSlug,
    repertoireId,
    routeKeyIsId,
    routeSlug,
    slugResolveFetched,
    slugFailure,
    legacyRepertoireId,
    legacySlug,
  ]);

  useEffect(() => {
    setShowAllOfferRows(false);
  }, [repertoireId]);

  /** Используем опубликованный адрес карточки, сохраняя параметры и якорь. */
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!routeKey || !canonicalSourceTitle || canonicalSlug === 'event') return;
    if (!routeKeyIsId && !resolvedEventFromSlug && !repertoireId) return;
    if (routeKeyIsId && !ctx?.title?.trim()) return;
    const wantSlug = canonicalSlug;
    const search = searchStrForCanonical ? `?${searchStrForCanonical}` : '';
    const hash = window.location.hash || '';
    const target = `/ticket/${wantSlug}${search}${hash}`;
    const cur = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (cur !== target) {
      navigate(target, { replace: true });
    }
  }, [
    routeKey,
    canonicalSourceTitle,
    canonicalSlug,
    searchStrForCanonical,
    routeKeyIsId,
    resolvedEventFromSlug,
    ctx?.title,
    navigate,
  ]);

  const pageMeta = currentPage?.seoMeta;
  const catalogSeo = useMemo(() => {
    const facts = currentPage?.seoEvent;
    const opts = {
      minPrice: facts?.offers?.lowPrice ?? null,
      venueLabel: ctx?.venueLabel ?? null,
      beginDateTime: facts?.startDate ?? null,
    };
    const keys = [canonicalSlug, repertoireId, routeKey].filter(Boolean) as string[];
    for (const k of keys) {
      const hit = resolveTicketSeo(k, opts);
      if (hit) return hit;
    }
    return null;
  }, [
    canonicalSlug,
    repertoireId,
    routeKey,
    currentPage?.seoEvent,
    ctx?.venueLabel,
  ]);

  const heroH1 = pageMeta?.h1 || catalogSeo?.h1 || displayTitle;

  return (
    <>
      <SeoMetaTags
        noindexFollow={Boolean(searchStrForCanonical)}
        title={
          pageMeta?.title ||
          catalogSeo?.title ||
          `Купить билеты на ${displayTitle}`
        }
        description={
          pageMeta?.description ||
          catalogSeo?.description ||
          (ctx?.heroLead?.trim() || ctx?.descriptionSnippet?.trim())?.slice(0, 160) ||
          'Выберите места на схеме зала, оформите заказ онлайн и получите электронный билет сразу после оплаты.'
        }
        keywords={catalogSeo?.keywords}
        image={ogImage}
        url={origin ? `${origin}${canonicalTicketPath}` : canonicalTicketPath}
      />
      <EventJsonLd
        name={displayTitle}
        description={ctx?.heroLead?.trim() || ctx?.descriptionSnippet?.trim() || null}
        url={origin ? `${origin}${canonicalTicketPath}` : canonicalTicketPath}
        image={ogImage}
        pending={!pageBundle && !pageError}
        facts={pagePlaceholder || pageError ? null : pageBundle?.seoEvent}
        venueName={mergedVenue || null}
        venueAddress={mergedVenueAddress || null}
      />
      <Box className={styles.page}>
        <div className={`${styles.hero} ${isSupercupSportCheckout ? styles.heroSport : ''}`}>
          <div className={styles.heroMedia} style={{ ['--hero-focus' as string]: heroFocus }}>
            <TicketEventPosterImg
              src={coverUrl}
              fallbackSrc={coverPlaceholder}
              gradientId={repertoireId || 'x'}
              className={styles.heroImg}
              loading="eager"
              decoding="async"
              fetchPriority="high"
              role="cover"
              width={1200}
              height={675}
              sizes="100vw"
              alt={`Постер «${displayTitle}»`}
            />
            <div className={styles.heroVignette} />
            <div className={styles.heroGradientBottom} />
          </div>
          <div className={styles.heroShell}>
            <div className={styles.heroGrid}>
              <div className={styles.heroCopy}>
                <div className={styles.heroTopActions}>
                  <Link to="/events" className={styles.heroCrumb}>
                    ← К афише
                  </Link>
                </div>
                {heroKickerDisplay ? <p className={styles.heroKicker}>{heroKickerDisplay}</p> : null}
                {isSupercupSportCheckout ? (
                  <div className={styles.heroSportMeta}>
                    <span className={styles.heroChip}>0+</span>
                    {heroDateSublineOnly ? (
                      <span className={styles.heroChip}>{heroDateSublineOnly}</span>
                    ) : null}
                    {supercupDaysLeftLabel ? (
                      <span className={`${styles.heroChip} ${styles.heroChipSport}`}>
                        {supercupDaysLeftLabel}
                      </span>
                    ) : null}
                    {requiresFanId ? (
                      <span className={`${styles.heroChip} ${styles.heroChipFanId}`}>FAN ID</span>
                    ) : null}
                  </div>
                ) : null}
                <Typography variant="h4" component="h1" className={styles.heroTitle}>
                  {heroH1}
                </Typography>
                {mergedVenue || mergedVenueAddress ? (
                  <div className={styles.heroVenueBlock}>
                    <Typography variant="caption" component="p" className={styles.heroVenueKicker}>
                      Площадка проведения
                    </Typography>
                    {mergedVenue ? (
                      <Typography variant="body2" component="p" className={styles.heroVenue}>
                        {mergedVenue}
                      </Typography>
                    ) : null}
                    {mergedVenueAddress ? (
                      <Typography variant="body2" component="p" className={styles.heroVenueAddress}>
                        {mergedVenueAddress}
                      </Typography>
                    ) : null}
                  </div>
                ) : null}
                {heroDateSublineOnly ? (
                  <Typography variant="body2" component="p" className={styles.heroSubline}>
                    {heroDateSublineOnly}
                  </Typography>
                ) : null}
                {heroLeadDisplay ? (
                  <Typography variant="body2" component="p" className={styles.heroLead}>
                    {heroLeadDisplay}
                  </Typography>
                ) : null}
                {(minPriceHero != null || sessionChipLabel || hotUrgencyLabel) && (
                  <div className={styles.heroChips}>
                    {minPriceHero != null ? (
                      <span
                        className={`${styles.heroChip} ${
                          isSupercupSportCheckout ? styles.heroChipSportPrice : styles.heroChipAccent
                        }`}
                      >
                        от {minPriceHero.toLocaleString('ru-RU')} ₽
                      </span>
                    ) : null}
                    {hotUrgencyLabel ? (
                      <span className={`${styles.heroChip} ${styles.heroChipAccent}`}>
                        {hotUrgencyLabel}
                      </span>
                    ) : null}
                    {sessionChipLabel ? (
                      <span className={styles.heroChip}>{sessionChipLabel}</span>
                    ) : null}
                  </div>
                )}
                <p className={styles.heroTrust} aria-label="Доверие">
                  {confirmOnly ? 'Номера мест и наличие уточним по заявке' : prepaid ? PREORDER_TERMS : minPriceHero != null
                    ? 'Места в наличии · Оплата онлайн · Электронный билет · Поддержка'
                    : staleSchedule
                      ? 'Цены и наличие мест требуют уточнения'
                      : requestOnly
                        ? 'Сейчас нет доступных предложений'
                        : 'Оплата онлайн · Электронный билет · Поддержка'}
                </p>
                <div className={styles.heroCtaRow}>
                  {/* Before hydration the browser keeps #hall and the current session.
                      After hydration use the same pending state without adding history. */}
                  <a
                    href="#hall"
                    role="button"
                    className={styles.heroSelectBtn}
                    onClick={(event) => {
                      event.preventDefault();
                      if (!requestOnly) ticketEvent(repertoireId, 'picker_click');
                      setSeatPickKey(location.key);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === ' ') {
                        event.preventDefault();
                        if (!event.repeat) event.currentTarget.click();
                      }
                    }}
                    aria-busy={seatPickPending}
                  >
                    {prepaid ? 'Условия предзаказа' : requestOnly ? 'Запросить билеты' : seatPickPending ? 'Загрузка мест…' : 'Выбрать места'}
                  </a>
                  <button
                    type="button"
                    className={styles.shareBtn}
                    onClick={() => void shareEvent()}
                    aria-label="Поделиться"
                  >
                    <IosShareIcon sx={{ fontSize: 16 }} />
                    Поделиться
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <Box className={styles.wrap} sx={{ py: 2, pb: 4 }}>
          {paymentFailed ? (
            <Alert severity="warning" sx={{ mb: 2 }}>
              Оплата не завершилась. Деньги не списаны: можно выбрать места ещё раз или попробовать другую карту.
            </Alert>
          ) : null}

          {requiresFanId ? (
            <Alert severity="info" sx={{ mb: 2 }} icon={false}>
              <strong>FAN ID обязателен.</strong> {FAN_ID_NOTICE}
            </Alert>
          ) : null}

          {ctxLoading && (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
              <CircularProgress size={28} />
            </Box>
          )}

          {ctxError && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              Часть данных о событии не загрузилась. Выбор мест и цен ниже по-прежнему доступен.
            </Alert>
          )}

        </Box>

        <Box
          id="ticket-places-and-prices"
          className={`${styles.wrap} ${styles.seatPickAnchor}`}
          sx={{ pb: 4 }}
        >

          {/* Расписание всегда сразу под баннером, до выбора мест. */}
          {allSessionsSorted.length > 0 && (
            <Box component="section" className={styles.scheduleSection} sx={{ mb: 3 }}>
              <div className={styles.scheduleHeader}>
                <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: '0.04em' }}>
                  Расписание
                </Typography>
                <button
                  type="button"
                  className={styles.scheduleToggle}
                  onClick={() => setScheduleCollapsed((v) => !v)}
                  aria-expanded={!scheduleCollapsed}
                >
                  {scheduleCollapsed ? 'Показать календарь' : 'Скрыть календарь'}
                </button>
              </div>
              {!scheduleCollapsed ? (
                <>
                  {mergedVenue || mergedVenueAddress ? (
                    <Box sx={{ mb: 1.5 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.25 }}>
                        Площадка проведения
                      </Typography>
                      {mergedVenue ? (
                        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
                          {mergedVenue}
                        </Typography>
                      ) : null}
                      {mergedVenueAddress ? (
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                          {mergedVenueAddress}
                        </Typography>
                      ) : null}
                    </Box>
                  ) : null}
                  {alternative && (
                    <Button
                      type="button"
                      variant="outlined"
                      color="inherit"
                      onClick={() => {
                        // Use the calendar's own selection flow and reveal off-screen dates.
                        alternativeCard.current?.focus({ preventScroll: true });
                        alternativeCard.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
                        setSelectedSessionKey(alternative.key);
                      }}
                      sx={{
                        mb: 1, px: 2, py: 1, minHeight: 44, gap: 1, flexWrap: 'wrap',
                        borderRadius: '12px', textTransform: 'none', fontWeight: 700,
                        color: '#813009', bgcolor: '#fff7ed', borderColor: '#f5bc91',
                        '&:focus-visible': { outline: '2px solid currentColor', outlineOffset: 2 },
                      }}
                    >
                      <span>Выбрать сеанс дешевле</span>
                      <span>
                        {alternative.date.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long' })}
                        {' в '}{formatSessionCard(alternative.key).time} — от {alternative.price.toLocaleString('ru-RU')} ₽
                      </span>
                    </Button>
                  )}
                  <div className={styles.scheduleStrip}>
                    {allSessionsSorted.map(([dt, rows]) => {
                      const minP = staleSchedule ? null : minPriceForOffers(rows);
                      const { time, dateLine } = formatSessionCard(dt);
                      const selected = selectedSessionKey === dt;
                      return (
                        <button
                          key={dt}
                          type="button"
                          ref={alternative?.key === dt ? alternativeCard : undefined}
                          className={`${styles.scheduleCard} ${selected ? styles.scheduleCardSelected : ''}`}
                          onClick={() => setSelectedSessionKey(dt)}
                        >
                          <div className={styles.scheduleCardDate}>{dateLine}</div>
                          <div className={styles.scheduleCardTime}>{time}</div>
                          {minP != null ? (
                            <div className={styles.scheduleCardPrice}>от {minP.toLocaleString('ru-RU')} ₽</div>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : null}
            </Box>
          )}
          <Box
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1,
              mb: 1,
            }}
          >
            <Typography variant="h6" sx={{ fontWeight: 800, letterSpacing: '0.04em' }}>
              {promenade ? 'Выберите количество билетов' : 'Выберите места'}
            </Typography>
          </Box>

          {limitedRead && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {limitedRead.pending
                ? 'Слишком много запросов. Оставьте страницу открытой — мы автоматически повторим загрузку билетов.'
                : 'Слишком много запросов. Попробуйте открыть страницу чуть позже.'}
            </Alert>
          )}
          {showHallMapShell ? (
            <Paper className={styles.primaryHallMap} elevation={0} ref={hallMapRef} id="ticket-hall-map">
              {verifiedShow && repertoireId === '6735c3a7569a15f2087b894c' &&
                (selectedSessionKey ?? defaultSessionKey)?.startsWith('2026-12-22') && (
                <Typography sx={{ px: 2, pt: 1, fontWeight: 700 }}>
                  22 декабря матч начнётся в <a href="https://megasport.mossport.ru/news/yubileynyy-match-v-megasporte/" target="_blank" rel="noreferrer">19:46 по данным «Мегаспорта»</a>.
                  В секторе C2 в рядах 1–3 ограничен обзор.
                </Typography>
              )}
              {verifiedShow && repertoireId === '6735c3a7569a15f2087b8afe' && (
                <Typography sx={{ px: 2, pt: 1 }}>«Бовари» начинается в Амфитеатре и продолжается в Камерном зале. На схеме показаны места Камерного зала.</Typography>
              )}
              {viewNotes.size > 0 && (
                <Typography sx={{ px: 2, pt: 1, fontWeight: 700 }}>Ограниченный обзор · {[...viewNotes].join(' · ')}</Typography>
              )}
              <Box className={styles.primaryHallMapHead}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                    {verifiedShow ? productionLayout?.productionHall : isFootballStadiumStage ? 'Схема стадиона' : 'Схема зала'}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {hallMapReady
                      ? isMobileViewport && !confirmOnly
                        ? '1. Сектор → 2. Места · затем «К оплате»'
                        : hallSchemeSubtitle
                      : 'Загрузка схемы…'}
                  </Typography>
                </Box>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<EventSeatIcon />}
                  onClick={() => setMapDialogOpen(true)}
                  disabled={!hallMapReady}
                >
                  На весь экран
                </Button>
              </Box>
              {partialPlanNote}
              {reserveError ? (
                <Alert severity="warning" sx={{ mx: 2, mb: 1 }}>
                  {reserveError}
                </Alert>
              ) : null}
              {hallMapReady && !sessionOffersPending ? (
                <>
                  <div className={styles.priceFilterSlot} aria-hidden={priceChipsForMap.length === 0}>
                    {priceChipsForMap.length > 0 ? (
                      <TicketPriceFilterCarousel
                        chips={priceChipsForMap}
                        selectedPriceKeys={mapSelectedPriceKeys}
                        onSelect={handleMapPriceSelect}
                        onReset={handleMapPriceReset}
                      />
                    ) : null}
                  </div>
                  <div className={styles.hallMapStage} ref={hallStageRef}>
                    <Suspense fallback={<HallMapLoadingPane />}>
                      {mountHallInteractive ? (
                        <TicketHallInteractiveBlock
                          showSeatPins={showSeatPins}
                          prepaidNutcracker={prepaid}
                          trialSession={hallMapSessionKey}
                          hallSvgHtml={hallSvg!}
                          layoutJson={layoutJsonForStage}
                          stageExternalId={stageIdEff}
                          bdtAmphitheatre={production === 'chto'}
                          allowUnmappedSeats={!hideSeatListUi && !prepaid}
                          offers={offersForMap}
                          getPriceKey={(o) => priceKey(o as OfferRow)}
                          colorForSeat={colorSeat}
                          activePriceKeys={mapSelectedPriceKeys}
                          activeOfferId={offerId}
                          selectedSeats={seats}
                          parentSelectedSeats={mapSelectedSeats}
                          onToggleSeat={toggleSeat}
                          selectedOffer={selectedOfferForMap}
                          onReserveFromMap={() => void openPurchaseWithHold()}
                          onClearSelection={resetSelectedSeats}
                          onSelectionChange={handleMapSelectionChange}
                          reservePending={reservePending}
                          onNavigateToList={navigateToPlacesList}
                          hideSelectionBar
                          showFanIdNotice={requiresFanId}
                          categoryPreviewImageUrl={categoryPreviewImageUrl}
                          sessionDateLabel={mapSessionShortDate}
                          focusSectorNorm={mapFocusSectorNorm}
                          ownSeatsFocusNonce={ownSeatsFocusNonce}
                          ownHighlightPriceKey={ownHint?.priceKey ?? null}
                          ownHintBanner={
                            ownHint && ownHintColor && !ownHintDismissed
                              ? { color: ownHintColor, price: ownHint.minPrice, count: ownHint.count }
                              : null
                          }
                          onOwnHintActivate={showOwnBestPriceGroup}
                          onOwnHintDismiss={dismissOwnHint}
                        />
                      ) : (
                        <HallMapLoadingPane />
                      )}
                    </Suspense>
                  </div>
                </>
              ) : (
                <HallMapLoadingPane />
              )}
            </Paper>
          ) : null}

          {!isLoading && !isError && listableOffers.length > 0 && !zonePreorderHall && !promenade && (
            <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1.5 }}>
                Фильтр
              </Typography>
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 2,
                  alignItems: 'flex-end',
                }}
              >
                {isFootballStadiumStage ? (
                  <Autocomplete
                    size="small"
                    sx={{ minWidth: 280, flex: '1 1 280px', maxWidth: 420 }}
                    options={[
                      { norm: 'all', label: 'Все сектора' },
                      ...stadiumSectorOptions,
                    ]}
                    getOptionLabel={(o) => o.label}
                    isOptionEqualToValue={(a, b) => a.norm === b.norm}
                    value={
                      stadiumSectorOptions.find((s) => s.norm === stadiumSectorFilter) ??
                      (stadiumSectorFilter === 'all'
                        ? { norm: 'all', label: 'Все сектора' }
                        : { norm: stadiumSectorFilter, label: stadiumSectorFilter })
                    }
                    onChange={(_, v) => setStadiumSectorFilter(v?.norm ?? 'all')}
                    filterOptions={(options, { inputValue }) => {
                      const q = inputValue.trim().toLowerCase();
                      if (!q) return options;
                      return options.filter(
                        (o) =>
                          o.norm === 'all' ||
                          o.label.toLowerCase().includes(q) ||
                          o.norm.includes(q.replace(/\s+/g, '')),
                      );
                    }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Поиск сектора"
                        placeholder="A101, C143, D228…"
                      />
                    )}
                  />
                ) : (
                  <FormControl size="small" sx={{ minWidth: 200 }}>
                    <InputLabel id="ticket-zone-label">Зона</InputLabel>
                    <Select
                      labelId="ticket-zone-label"
                      label="Зона"
                      value={filterState.zone}
                      onChange={(e) =>
                        setFilterState((s) => ({
                          ...s,
                          zone: e.target.value as ZoneFilterId,
                        }))
                      }
                    >
                      {ZONE_OPTIONS.map((z) => (
                        <MenuItem key={z.id} value={z.id}>
                          {z.label}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                )}
                {!isFootballStadiumStage ? (
                  <>
                    <Box sx={{ flex: '1 1 260px', minWidth: 200, px: 0.5 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
                        Цена, ₽
                      </Typography>
                      <Slider
                        size="small"
                        value={filterState.priceRange}
                        onChange={(_, v) => {
                          const t = v as number[];
                          setFilterState((s) => ({
                            ...s,
                            priceRange: [t[0], t[1]] as [number, number],
                          }));
                        }}
                        min={pb.min}
                        max={pb.max}
                        valueLabelDisplay="auto"
                        valueLabelFormat={(x) => `${Math.round(x).toLocaleString('ru-RU')}`}
                        disabled={pb.max <= pb.min}
                      />
                    </Box>
                    <Box>
                      <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5, display: 'block' }}>
                        Подряд на ряду
                      </Typography>
                      <ToggleButtonGroup
                        size="small"
                        exclusive
                        value={filterState.adjacent === 0 ? 'any' : String(filterState.adjacent)}
                        onChange={(_, val) => {
                          if (val == null) return;
                          if (val === 'any') {
                            setFilterState((s) => ({ ...s, adjacent: 0 }));
                          } else {
                            setFilterState((s) => ({
                              ...s,
                              adjacent: Number(val) as 2 | 3,
                            }));
                          }
                        }}
                      >
                        <ToggleButton value="any">Любое</ToggleButton>
                        <ToggleButton value="2">2</ToggleButton>
                        <ToggleButton value="3">3</ToggleButton>
                      </ToggleButtonGroup>
                    </Box>
                    <FormControlLabel
                      control={
                        <Switch
                          checked={filterState.hidePassage}
                          onChange={(_, c) =>
                            setFilterState((s) => ({ ...s, hidePassage: c }))
                          }
                        />
                      }
                      label="Не у прохода"
                      sx={{ ml: 0 }}
                    />
                  </>
                ) : null}
              </Box>
              {filteredOffers.length < listableOffers.length ? (
                <Typography variant="caption" color="text.secondary" sx={{ mt: 1.5, display: 'block' }}>
                  Показано {filteredOffers.length} из {listableOffers.length} предложений
                </Typography>
              ) : null}
              {filteredOffers.length === 0 ? (
                <Alert severity="info" sx={{ mt: 1.5 }}>
                  Нет предложений по фильтрам — измените зону, цену или условия «подряд» / «проход».
                </Alert>
              ) : null}
              {filteredOffers.length === 0 && listableOffers.length > 0 && repertoireId ? (
                <TicketPriceAlertForm
                  compact
                  repertoireId={repertoireId}
                  eventTitle={displayTitle}
                  ticketPath={alertTicketPath}
                  sessionDateTime={alertSessionDt}
                  defaultMaxPrice={filterState.priceRange[1] < pb.max ? filterState.priceRange[1] : null}
                />
              ) : null}
            </Paper>
          )}

          {isLoading && (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
              <CircularProgress />
            </Box>
          )}
          {isError && !limitedRead && (
            <Alert severity="error">
              Не удалось загрузить предложения. Попробуйте обновить страницу.
            </Alert>
          )}

          {!limitedRead && !isLoading && !isError && (offers.length === 0 || zonePreorderHall || (pendingNumbers.length > 0 && !sessionOffersPending)) && (
            <Paper id="ticket-request" className={styles.ticketRequestCard} elevation={0}>
              <div className={styles.ticketRequestCopy}>
                <Typography variant="h6" component="h2" sx={{ fontWeight: 800, mb: 1 }}>
                  {pendingNumbers.length ? 'Уточнить номера мест' : offers.length > 0 && zonePreorderHall
                    ? 'Нужного сектора нет на схеме?'
                    : 'Запросить билеты'}
                </Typography>
                <Typography variant="body2" sx={{ color: 'rgba(28,27,25,0.68)', lineHeight: 1.65 }}>
                  {pendingNumbers.length ? 'Поставщик не указал номера кресел. Напишите, какой ряд и сколько билетов вам нужно. До оплаты мы проверим места, наличие и цену.' : prepaid ? 'В заявке можно указать пожелания. Выбор категории не закрепляет места.' : offers.length > 0 && zonePreorderHall
                    ? 'На схеме сектора, которые уже можно забронировать: партер, амфитеатр, бельэтаж, ярус или ложа. Нужен другой сектор, ложа целиком или больше мест — оставьте заявку, вернёмся с вариантом и ценой.'
                    : staleSchedule
                      ? 'Актуальное наличие пока не подтверждено. Оставьте заявку, чтобы уточнить цены и места.'
                      : 'Сейчас на сайте нет доступных предложений по этому мероприятию. Это не всегда значит, что билетов нет: мы можем уточнить наличие и вернуться с вариантами по цене и местам.'}
                </Typography>
                {pendingNumbers.length > 0 && (
                  <Box sx={{mt:1}} data-seat-confirmation>
                    <strong>{confirmationDate}</strong>
                    {[...new Set(pendingNumbers.map(o => [
                      o.Sector, o.Row && o.Row !== '0' ? 'ряд ' + o.Row : '',
                      Number(priceKey(o)) > 0 ? Number(priceKey(o)).toLocaleString('ru-RU') + ' ₽ за билет' : '',
                      o.Extra?.includes('строго парой') ? 'только парой' : '',
                    ].filter(Boolean).join(' · ')))].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}))
                      .map(line=><Typography key={line} variant="body2" sx={{mt:0.6}}>{line}</Typography>)}
                  </Box>
                )}
              </div>

              {repertoireId && offers.length === 0 ? (
                <TicketPriceAlertForm
                  repertoireId={repertoireId}
                  eventTitle={displayTitle}
                  ticketPath={alertTicketPath}
                  sessionDateTime={alertSessionDt}
                />
              ) : null}

              {ticketRequestStatus === 'sent' ? (
                <Alert severity="success" sx={{ mt: 2 }}>
                  {zonePreorderHall
                    ? 'Заявка отправлена. Вернёмся с вариантом по сектору и цене.'
                    : 'Заявка отправлена. Мы проверим наличие билетов и свяжемся с вами.'}
                </Alert>
              ) : (
                <Box component="form" className={styles.ticketRequestForm} onSubmit={submitTicketRequest}>
                  <TextField
                    label="Имя"
                    size="small"
                    value={ticketRequest.name}
                    onChange={(e) => setTicketRequest((v) => ({ ...v, name: e.target.value }))}
                    fullWidth
                  />
                  <TextField
                    label="Телефон"
                    size="small"
                    value={ticketRequest.phone}
                    onChange={(e) => setTicketRequest((v) => ({ ...v, phone: e.target.value }))}
                    fullWidth
                    placeholder="+7"
                  />
                  <TextField
                    label="Email"
                    size="small"
                    type="email"
                    value={ticketRequest.email}
                    onChange={(e) => setTicketRequest((v) => ({ ...v, email: e.target.value }))}
                    fullWidth
                  />
                  <TextField
                    label="Комментарий"
                    size="small"
                    value={ticketRequest.comment}
                    onChange={(e) => setTicketRequest((v) => ({ ...v, comment: e.target.value }))}
                    fullWidth
                    multiline
                    minRows={2}
                    placeholder={
                      pendingNumbers.length ? 'Желаемый ряд и количество билетов' : zonePreorderHall
                        ? 'Сектор или ложа, число мест и бюджет'
                        : 'Сколько билетов нужно, желаемая зона или бюджет'
                    }
                    InputLabelProps={{ shrink: true }}
                  />
                  {ticketRequestStatus === 'error' && ticketRequestError ? (
                    <Alert severity="error" sx={{ gridColumn: '1 / -1' }}>
                      {ticketRequestError}
                    </Alert>
                  ) : null}
                  <Button
                    type="submit"
                    variant="contained"
                    disabled={ticketRequestStatus === 'sending'}
                    sx={{
                      bgcolor: 'var(--neg-orange, #ff4e18)',
                      color: '#fff',
                      fontWeight: 800,
                      boxShadow: 'none',
                      '&:hover': { bgcolor: '#e54414', boxShadow: 'none' },
                    }}
                  >
                    {ticketRequestStatus === 'sending'
                      ? 'Отправляем…'
                      : offers.length > 0 && zonePreorderHall
                        ? 'Оформить предзаказ'
                        : 'Запросить билеты'}
                  </Button>
                </Box>
              )}
            </Paper>
          )}

          {bySession.size > 0 && !hideSeatListUi && (
            seatListPrimary ? (
              <Paper
                elevation={0}
                sx={{
                  mb: 2,
                  p: 2,
                  border: '1px solid rgba(0,0,0,0.08)',
                  borderRadius: 2,
                }}
              >
                <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 1.5 }}>
                  {promenade ? 'Спектакль-променад · Без закреплённых мест' :
                    newSpace ? 'Новое Пространство · Выбор по рядам' :
                    otherStage && !hallSvg ? otherStage + ' · Выбор мест' : 'Список мест'}
                </Typography>
                {groupedOfferRowsForList.map(([dt, rows]) => (
                  <Paper key={dt} className={styles.session} elevation={0} sx={{ mb: 1.5 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
                      {dt === '_' ? 'Дата уточняется' : sessionDate(dt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}
                    </Typography>
                    <div className={styles.mapGrid}>
                      {rows.map((row) => {
                        const oid = String(row.Id ?? '');
                        const pk = priceKey(row);
                        const bg = priceColorMap.get(pk) ?? colorForPriceIndex(0);
                        const seatList = getOfferSeatList(row);
                        const seatless = isSeatlessOfferRow(row);
                        const namedTicket = namedTicketUxEnabled && isNamedTicketOfferRow(row);
                        const active = offerId === oid;
                        return (
                          <div key={oid} className={styles.offerBlock}>
                            <div className={styles.offerHead}>
                              <span>
                                {promenade ? <strong>Входной билет</strong> :
                                  <><strong>{row.Sector ?? '—'}</strong> · ряд {row.Row ?? '—'}</>}
                              </span>
                              <span className={styles.priceTag} style={{ backgroundColor: bg }}>
                                {Number(pk).toLocaleString('ru-RU')} ₽
                              </span>
                            </div>
                            {viewWarning(row, seatList)}
                            <div className={styles.seatRow}>
                              {promenade && !seatless ? (
                                <Box sx={{display:'flex',alignItems:'center',gap:1,fontSize:'1rem',whiteSpace:'nowrap','& button':{minWidth:42,minHeight:44}}}>
                                  <Button variant="outlined" aria-label="Убрать билет" disabled={!active || !seats.length}
                                    onClick={() => toggleSeat(oid,seats[seats.length-1],seatList)}>−</Button>
                                  <span aria-live="polite">Билетов · {active ? seats.length : 0}</span>
                                  <Button variant="outlined" aria-label="Добавить билет" data-ticket-seat=""
                                    disabled={active && seatList.every(n=>seats.includes(n))}
                                    onClick={() => {
                                      const next = seatList.find(n=>!active || !seats.includes(n));
                                      if (next) toggleSeat(oid,next,seatList);
                                    }}>+</Button>
                                </Box>
                              ) : seatless ? (
                                <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.45 }}>
                                  {namedTicket
                                    ? 'Именной билет: в каталоге нет номеров мест — выберите соседние места на схеме зала.'
                                    : 'Номера мест в выгрузке нет — выберите место на схеме зала или укажите ряд в комментарии при оплате.'}
                                </Typography>
                              ) : (
                                seatList.map((seat) => {
                                  const selected = active && seats.includes(seat);
                                  return (
                                    <button
                                      key={seat} data-ticket-seat=""
                                      type="button"
                                      className={`${styles.seatBtn} ${selected ? styles.seatBtnOn : ''}`}
                                      style={{
                                        borderColor: bg,
                                        backgroundColor: selected ? bg : 'rgba(255,255,255,0.9)',
                                        color: selected ? '#fff' : '#111',
                                      }}
                                      onClick={() => toggleSeat(oid, seat, seatList)}
                                    >
                                      {seat}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </Paper>
                ))}
                {flatSessionRows.length > offerRowsPreviewLimit ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', pt: 1, pb: 0.5 }}>
                    <Button
                      type="button"
                      variant="outlined"
                      size="medium"
                      onClick={() => setShowAllOfferRows((v) => !v)}
                    >
                      {showAllOfferRows ? 'Свернуть' : 'Смотреть все билеты'}
                    </Button>
                  </Box>
                ) : null}
              </Paper>
            ) : (
              <Accordion
                defaultExpanded={!hallSvg}
                sx={{
                  mb: 2,
                  boxShadow: 'none',
                  border: '1px solid rgba(0,0,0,0.08)',
                  borderRadius: 2,
                  '&:before': { display: 'none' },
                }}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    {hallSvg ? 'Список мест (дополнительно)' : 'Список мест'}
                  </Typography>
                </AccordionSummary>
                <AccordionDetails sx={{ pt: 0 }}>
                  {groupedOfferRowsForList.map(([dt, rows]) => (
                    <Paper key={dt} className={styles.session} elevation={0} sx={{ mb: 1.5 }}>
                      <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
                        {dt === '_' ? 'Дата уточняется' : sessionDate(dt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}
                      </Typography>
                      <div className={styles.mapGrid}>
                        {rows.map((row) => {
                          const oid = String(row.Id ?? '');
                          const pk = priceKey(row);
                          const bg = priceColorMap.get(pk) ?? colorForPriceIndex(0);
                          const seatList = getOfferSeatList(row);
                          const seatless = isSeatlessOfferRow(row);
                          const namedTicket = namedTicketUxEnabled && isNamedTicketOfferRow(row);
                          const active = offerId === oid;
                          return (
                            <div key={oid} className={styles.offerBlock}>
                              <div className={styles.offerHead}>
                                <span>
                                  <strong>{row.Sector ?? '—'}</strong> · ряд {row.Row ?? '—'}
                                </span>
                                <span className={styles.priceTag} style={{ backgroundColor: bg }}>
                                  {Number(pk).toLocaleString('ru-RU')} ₽
                                </span>
                              </div>
                              {viewWarning(row, seatList)}
                              <div className={styles.seatRow}>
                                {seatless ? (
                                  <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.45 }}>
                                    {namedTicket
                                      ? 'Именной билет: в каталоге нет номеров мест — выберите соседние места на схеме зала.'
                                      : 'Номера мест в выгрузке нет — выберите место на схеме зала или укажите ряд в комментарии при оплате.'}
                                    {hallSvg ? (
                                      <>
                                        {' '}
                                        <Button
                                          type="button"
                                          size="small"
                                          variant="text"
                                          sx={{ p: 0, minWidth: 0, verticalAlign: 'baseline' }}
                                          onClick={() => setMapDialogOpen(true)}
                                        >
                                          Открыть схему
                                        </Button>
                                      </>
                                    ) : null}
                                  </Typography>
                                ) : (
                                  seatList.map((seat) => {
                                    const selected = active && seats.includes(seat);
                                    return (
                                      <button
                                        key={seat} data-ticket-seat=""
                                        type="button"
                                        className={`${styles.seatBtn} ${selected ? styles.seatBtnOn : ''}`}
                                        style={{
                                          borderColor: bg,
                                          backgroundColor: selected ? bg : 'rgba(255,255,255,0.9)',
                                          color: selected ? '#fff' : '#111',
                                        }}
                                        onClick={() => toggleSeat(oid, seat, seatList)}
                                      >
                                        {seat}
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </Paper>
                  ))}
                  {flatSessionRows.length > offerRowsPreviewLimit ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', pt: 1, pb: 0.5 }}>
                      <Button
                        type="button"
                        variant="outlined"
                        size="medium"
                        onClick={() => setShowAllOfferRows((v) => !v)}
                      >
                        {showAllOfferRows ? 'Свернуть' : 'Смотреть все билеты'}
                      </Button>
                    </Box>
                  ) : null}
                </AccordionDetails>
              </Accordion>
            )
          )}

          {mounted && (
            <Suspense fallback={null}>
              <TicketCheckoutPageExtras
                repertoireId={repertoireId}
                displayTitle={displayTitle}
                descriptionSnippet={ctx?.descriptionSnippet}
                venueLabel={mergedVenue}
                venueAddress={mergedVenueAddress}
                hasDescriptionInHero={Boolean(heroLeadDisplay?.trim())}
              />
            </Suspense>
          )}
        </Box>

        <Dialog
          open={Boolean(mapDialogOpen && hallSvg && hallMapSessionKey)}
          onClose={() => setMapDialogOpen(false)}
          fullScreen={fullScreenMap}
          maxWidth="lg"
          fullWidth
          scroll="paper"
          slotProps={{
            paper: {
              sx: {
                display: 'flex',
                flexDirection: 'column',
                m: fullScreenMap ? 0 : undefined,
                width: fullScreenMap ? '100%' : undefined,
                height: fullScreenMap ? '100dvh' : undefined,
                maxHeight: fullScreenMap ? '100dvh' : '95vh',
                borderRadius: fullScreenMap ? 0 : undefined,
              },
            },
          }}
        >
          <DialogTitle
            sx={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 1,
              pr: 1,
              py: fullScreenMap ? 1 : 1.5,
              px: fullScreenMap ? 1.5 : 3,
            }}
          >
            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                План рассадки
              </Typography>
              {selectedSessionKey && selectedSessionKey !== '_' ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                  {new Date(selectedSessionKey).toLocaleString('ru-RU')}
                </Typography>
              ) : noOffersAfterFetch ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                  {staleSchedule ? 'Наличие мест требует уточнения.' : 'Нет доступных предложений — показана схема площадки.'}
                </Typography>
              ) : null}
            </Box>
            {/* Тема приложения красит иконки в белый — на белом заголовке крестик пропадал. */}
            <IconButton
              aria-label="Закрыть"
              onClick={() => setMapDialogOpen(false)}
              edge="end"
              sx={{
                flexShrink: 0,
                width: 40,
                height: 40,
                color: 'rgba(0,0,0,0.78)',
                border: '1px solid rgba(0,0,0,0.14)',
                bgcolor: '#f3f4f6',
                '&:hover': { bgcolor: '#e8eaed', color: '#111' },
              }}
            >
              <CloseIcon />
            </IconButton>
          </DialogTitle>
          <DialogContent
            sx={{
              flex: '1 1 auto',
              minHeight: 0,
              p: 0,
              display: 'flex',
              flexDirection: 'column',
              bgcolor: '#fafafa',
              overflow: 'hidden',
            }}
          >
            {allSessionsSorted.length > 1 && selectedSessionKey ? (
              <Box
                sx={{
                  px: 2,
                  py: 1.5,
                  bgcolor: '#fff',
                  borderBottom: '1px solid rgba(0,0,0,0.06)',
                }}
              >
                <FormControl size="small" sx={{ minWidth: 280, maxWidth: '100%' }}>
                  <InputLabel id="ticket-session-map-dialog">Сеанс</InputLabel>
                  <Select
                    labelId="ticket-session-map-dialog"
                    label="Сеанс"
                    value={selectedSessionKey}
                    onChange={(e) => setSelectedSessionKey(e.target.value)}
                  >
                    {allSessionsSorted.map(([dt]) => (
                      <MenuItem key={dt} value={dt}>
                        {dt === '_' ? 'Дата уточняется' : sessionDate(dt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Box>
            ) : null}
            {showHallMapShell && partialPlanNote}
            {showHallMapShell ? (
              <Box sx={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', px: 0 }}>
                {hallMapReady ? (
                  <>
                    {priceChipsForMap.length > 0 ? (
                      <TicketPriceFilterCarousel
                        chips={priceChipsForMap}
                        selectedPriceKeys={mapSelectedPriceKeys}
                        onSelect={handleMapPriceSelect}
                        onReset={handleMapPriceReset}
                      />
                    ) : null}
                    <div className={styles.hallMapStage}>
                      <Suspense fallback={<HallMapLoadingPane />}>
                        <TicketHallInteractiveBlock
                          showSeatPins={showSeatPins}
                          prepaidNutcracker={prepaid}
                          variant="dialog"
                          hallSvgHtml={hallSvg!}
                          layoutJson={layoutJsonForStage}
                          stageExternalId={stageIdEff}
                          bdtAmphitheatre={production === 'chto'}
                          allowUnmappedSeats={!hideSeatListUi && !prepaid}
                          offers={offersForMap}
                          getPriceKey={(o) => priceKey(o as OfferRow)}
                          colorForSeat={colorSeat}
                          activePriceKeys={mapSelectedPriceKeys}
                          activeOfferId={offerId}
                          selectedSeats={seats}
                          parentSelectedSeats={mapSelectedSeats}
                          onToggleSeat={toggleSeat}
                          selectedOffer={selectedOfferForMap}
                          onReserveFromMap={() => void openPurchaseWithHold()}
                          onClearSelection={resetSelectedSeats}
                          onSelectionChange={handleMapSelectionChange}
                          reservePending={reservePending}
                          onNavigateToList={navigateToPlacesList}
                          hideSelectionBar
                          showFanIdNotice={requiresFanId}
                          categoryPreviewImageUrl={categoryPreviewImageUrl}
                          sessionDateLabel={mapSessionShortDate}
                          focusSectorNorm={mapFocusSectorNorm}
                          ownSeatsFocusNonce={ownSeatsFocusNonce}
                          ownHighlightPriceKey={ownHint?.priceKey ?? null}
                          ownHintBanner={
                            ownHint && ownHintColor && !ownHintDismissed
                              ? { color: ownHintColor, price: ownHint.minPrice, count: ownHint.count }
                              : null
                          }
                          onOwnHintActivate={showOwnBestPriceGroup}
                          onOwnHintDismiss={dismissOwnHint}
                        />
                      </Suspense>
                    </div>
                  </>
                ) : (
                  <HallMapLoadingPane />
                )}
              </Box>
            ) : null}
          </DialogContent>
        </Dialog>
      </Box>
    </>
  );
}
