import { drawSeatLabels, type SeatLabel } from '../../utils/hallSeatLabels';
import { SeatPin } from './SeatPin';
import { compactHallEdge, gridSeatPosition, hallSeatPins, paintSectorTints, PIN_LIMIT, seatFocusBounds, seatGaps, sectorTints, spacedSeatRadius } from '../../utils/hallSeatPins';
import { PREORDER_TERMS } from '@/utils/nutcrackerPreorder';
import {Fallback,useExperiment} from './trial/experiment';
import { lazy,Suspense,useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, IconButton, Paper, Popper, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import {
  buildSvgNativePlacements,
  parseLayoutSeatPositions,
  parseLayoutMode,
  parsePreferLayoutSeatPositions,
  processHallSvgForNative,
  seatMapKey,
  sectorMatchScore,
  stripSvgSeatCirclesForBackdrop,
  stripSvgSectorLabelsForBackdrop,
  stripNumericSvgSeatLabels,
  capSvgIntrinsicRasterSize,
  STADIUM_LAYER_CSS_MAX_PX,
  type OfferLike,
  type SvgNativePlacement,
  type SvgNativeSeat,
} from '../../utils/svgNativeSeatLayout';
import { isOwnOfferLike, shouldReplaceMappedOffer } from '../../utils/ownOfferPrefer';
import {
  estimateMinSeatSpacingSvg,
  hallBackgroundSeatRadiusPx,
  stadiumSeatCanvasRadiusPx,
  theaterSeatRadiusPx,
} from '../../utils/hallSeatRadiusPx';
import { BdtOverview, UnmappedSeats } from './UnmappedSeats';
import { VAKHTANGOV_MAIN, vakhtangovRow, vakhtangovSeats, vakhtangovSector } from '@/utils/vakhtangovSeats';
import { exactCircusKey, GREAT_CIRCUS, SHALOM_MAIN, MALY_MAIN, malyBox, malyLayout } from '@/utils/performanceHall';
import { mhtRestrictedAmphitheatre, buildMhtSeatAliases, mhtBoxLabel, preserveMhtBoxNumbers } from '@/utils/mhtSeatAliases';
import { isMhtChekhovMainStageId } from '../../constants/getbiletStages';
import styles from './TicketHallInteractiveBlock.module.css';

/** Серые места: #c8ccd4 как GetBilet Bolshoi SVG circle fill. */
const CANVAS_HALL_SEAT_DOT_FILL = '#c8ccd4';
/** Маркер без оффера / превью схемы в DOM; офферы — colorForSeat. */
const DOM_UNIFORM_SEAT_ACCENT = '#c8ccd4';
/** Подложка при zoom — без grayscale, поле остаётся зелёным. */
const CANVAS_ZOOMED_BACKDROP_FILTER = 'saturate(1.1) contrast(1.03) brightness(1.02)';
/** Акцент «выгодное предложение» (наши места с лучшей ценой; совпадает с CSS var(--own-best-color) fallback). */
const OWN_BEST_ACCENT = '#ff4e18';

/** Рамка «выгодное предложение»: тонкий контур, без min 1.8px (на мелких точках давал бублик). */
function strokeOwnBestRing(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  r: number,
) {
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(0.6, Math.min(1.4, r * 0.28));
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.lineWidth = Math.max(0.5, Math.min(1.1, r * 0.2));
  ctx.strokeStyle = OWN_BEST_ACCENT;
  ctx.stroke();
}

function isOwnHighlightSeat(
  seat: { ownOffer?: boolean; previewOnly?: boolean; priceKey: string },
  _highlightKey?: string | null,
): boolean {
  // «Выгодное предложение» — все наши места, независимо от ценовой группы.
  return Boolean(seat.ownOffer && !seat.previewOnly);
}

/** DOM-хитбокс в px слоя: после transform(zoom) в viewport = 2*r. */
function stadiumSeatHitboxLayerPx(
  zoom: number,
  layerWidth: number,
  svgViewBoxWidth: number,
  active: boolean,
  mapZoomed: boolean,
): number {
  return sellablePickHitRadiusLayerPx(zoom, layerWidth, svgViewBoxWidth, mapZoomed, active);
}

/** Радиус pick/hover в координатах слоя (= видимая точка на canvas, min ~12px на экране). */
function sellablePickHitRadiusLayerPx(
  zoom: number,
  layerWidth: number,
  svgViewBoxWidth: number,
  mapZoomed: boolean,
  active = false,
): number {
  const r = stadiumSeatCanvasRadiusPx(zoom, layerWidth, svgViewBoxWidth, active, mapZoomed);
  const z = Math.max(0.001, zoom);
  return Math.max(12 / z, (2 * r + 4) / z);
}

type LayerScreenBox = {
  left: number;
  top: number;
  width: number;
  height: number;
  screenW: number;
  screenH: number;
};

type PlacementPickCtx = {
  viewport: HTMLDivElement;
  getLayerScreenBox: () => LayerScreenBox | null;
  zoom: number;
  placements: SvgNativePlacement[];
  mapZoomed: boolean;
};

/** Hit-test sellable: координаты через getBoundingClientRect слоя (как canvas), не inner+offset. */
function findNearestSellablePlacement(
  clientX: number,
  clientY: number,
  ctx: PlacementPickCtx,
): SvgNativePlacement | null {
  const box = ctx.getLayerScreenBox();
  if (!box || box.screenW < 1 || box.screenH < 1) return null;
  const vpRect = ctx.viewport.getBoundingClientRect();
  const layerX = ((clientX - vpRect.left - box.left) / box.screenW) * box.width;
  const layerY = ((clientY - vpRect.top - box.top) / box.screenH) * box.height;
  const z = Math.max(0.001, ctx.zoom);
  const hitRLayer = Math.max(
    22 / z,
    sellablePickHitRadiusLayerPx(ctx.zoom, box.width, box.width, ctx.mapZoomed),
  );
  let best: SvgNativePlacement | null = null;
  let bestD = Infinity;
  for (const p of ctx.placements) {
    if (p.previewOnly || !p.offerId) continue;
    const sx = (p.xPct / 100) * box.width;
    const sy = (p.yPct / 100) * box.height;
    const dist = Math.hypot(layerX - sx, layerY - sy);
    if (dist < hitRLayer && dist < bestD) {
      bestD = dist;
      best = p;
    }
  }
  return best;
}

export type HallOfferRow = {
  Id?: string;
  Sector?: string;
  Row?: string;
  SeatList?: string[];
  NominalPrice?: string;
  AgentPrice?: string;
  OwnOffer?: boolean;
  ownOffer?: boolean;
  ManualOffer?: boolean;
};

type OverlayRect = { x: number; y: number; w: number; h: number };
type HoverSeatInfo = {
  offerId: string;
  sector: string;
  row: string;
  seat: string;
  priceKey: string;
};
export type HallSelectedSeat = HoverSeatInfo & {
  key: string;
  /**
   * Зальная продажа зонами: ряд и место — внутренняя бронь, покупателю их
   * обещать нельзя. В сводке выбора показываем только зону.
   */
  zoneOnly?: boolean;
  /** VIP-ложа целиком: в заказе все места ложи, в сумме — одна цена за ложу. */
  boxWhole?: boolean;
};
type Point = { x: number; y: number };
type BBox = { minX: number; minY: number; maxX: number; maxY: number };
type SectorMeta = {
  id: string;
  label: string;
  path: string;
  availableSeats?: number;
  minPrice?: number | null;
  maxPrice?: number | null;
  previewImageUrl?: string | null;
  maxQuantity?: number | null;
  boxWhole?: boolean;
  /** Optional sector wash; public Bolshoi New Stage keeps white (sellable = seat dots). */
  fill?: string | null;
};
type HallMapLabel = {
  text: string;
  x: number;
  y: number;
  fontSize: number;
  rotate: number;
  plate: boolean;
};
export type SectorSummary = {
  meta: SectorMeta;
  offers: HallOfferRow[];
  seatCount: number;
  minPrice: number | null;
  maxPrice: number | null;
};
type BackgroundSeatCoordinate = {
  xPct: number;
  yPct: number;
};

type BackgroundArcLayout = {
  left: number;
  top: number;
  screenW: number;
  screenH: number;
};

type PctBox = { x0: number; y0: number; x1: number; y1: number };

function pointInPctBoxes(xPct: number, yPct: number, boxes: PctBox[]): boolean {
  for (let i = 0; i < boxes.length; i += 1) {
    const b = boxes[i];
    if (xPct >= b.x0 && xPct <= b.x1 && yPct >= b.y0 && yPct <= b.y1) return true;
  }
  return false;
}

function drawHallBackgroundArcs(
  ctx: CanvasRenderingContext2D,
  seats: BackgroundSeatCoordinate[] | Float32Array,
  layout: BackgroundArcLayout,
  viewportWidth: number,
  viewportHeight: number,
  svgViewBoxWidth: number,
  dense: boolean,
  excludePctBoxes: PctBox[] = [],
  mapZoomed = false,
): void {
  const { left, top, screenW, screenH } = layout;
  const scalePx = screenW / Math.max(1, svgViewBoxWidth);
  const r = hallBackgroundSeatRadiusPx(scalePx, dense, mapZoomed);
  ctx.fillStyle = CANVAS_HALL_SEAT_DOT_FILL;
  const limW = viewportWidth + 14;
  const limH = viewportHeight + 14;
  const skipField = excludePctBoxes.length > 0;
  /** Safari/Chrome рвут один path на ~77k arc — fill становится пустым. */
  const CHUNK = 4000;
  let pending = 0;
  ctx.beginPath();
  const flush = () => {
    if (pending < 1) return;
    ctx.fill();
    ctx.beginPath();
    pending = 0;
  };
  const addArc = (sx: number, sy: number) => {
    ctx.moveTo(sx + r, sy);
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    pending += 1;
    if (pending >= CHUNK) flush();
  };

  if (seats instanceof Float32Array) {
    for (let i = 0; i < seats.length; i += 2) {
      const xPct = seats[i];
      const yPct = seats[i + 1];
      if (skipField && pointInPctBoxes(xPct, yPct, excludePctBoxes)) continue;
      const sx = left + (xPct / 100) * screenW;
      const sy = top + (yPct / 100) * screenH;
      if (sx < -8 || sy < -8 || sx > limW || sy > limH) continue;
      addArc(sx, sy);
    }
  } else {
    for (const seat of seats) {
      if (skipField && pointInPctBoxes(seat.xPct, seat.yPct, excludePctBoxes)) continue;
      const sx = left + (seat.xPct / 100) * screenW;
      const sy = top + (seat.yPct / 100) * screenH;
      if (sx < -8 || sy < -8 || sx > limW || sy > limH) continue;
      addArc(sx, sy);
    }
  }
  flush();
}

function parseOverlayRect(layout: unknown): OverlayRect {
  if (!layout || typeof layout !== 'object') {
    return { x: 0.06, y: 0.14, w: 0.88, h: 0.72 };
  }
  const o = layout as Record<string, unknown>;
  const r = o.overlayRect;
  if (r && typeof r === 'object' && r !== null) {
    const b = r as Record<string, unknown>;
    const x = Number(b.x);
    const y = Number(b.y);
    const w = Number(b.w);
    const h = Number(b.h);
    if ([x, y, w, h].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) {
      return { x, y, w, h };
    }
  }
  return { x: 0.06, y: 0.14, w: 0.88, h: 0.72 };
}

function shouldShowUnavailableSeats(layout: unknown): boolean {
  if (!layout || typeof layout !== 'object') return true;
  return (layout as Record<string, unknown>).showUnavailableSeats !== false;
}

function parseBackgroundSeatCoordinates(layout: unknown): BackgroundSeatCoordinate[] {
  if (!layout || typeof layout !== 'object') return [];
  const record = layout as Record<string, unknown>;
  const raw = record.allSeatCoordinates ?? record.backgroundSeats ?? record.coordinates;
  if (Array.isArray(raw) && raw.length > 0) {
    const out: BackgroundSeatCoordinate[] = [];
    for (const item of raw) {
      if (Array.isArray(item)) {
        const x = Number(item[0]);
        const y = Number(item[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const xPct = x >= 0 && x <= 1 ? x * 100 : x;
        const yPct = y >= 0 && y <= 1 ? y * 100 : y;
        if (xPct < 0 || xPct > 100 || yPct < 0 || yPct > 100) continue;
        out.push({ xPct, yPct });
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const seat = item as Record<string, unknown>;
      const x = Number(seat.xPct ?? seat.x_percent ?? seat.xPercent ?? seat.left ?? seat.x);
      const y = Number(seat.yPct ?? seat.y_percent ?? seat.yPercent ?? seat.top ?? seat.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const xPct = x >= 0 && x <= 1 ? x * 100 : x;
      const yPct = y >= 0 && y <= 1 ? y * 100 : y;
      if (xPct < 0 || xPct > 100 || yPct < 0 || yPct > 100) continue;
      out.push({ xPct, yPct });
    }
    return out;
  }
  /** Fallback: все места из seats / seatPositions — без дублирования allSeatCoordinates в JSON. */
  const seatRows = record.seats ?? record.seatPositions;
  if (!Array.isArray(seatRows)) return [];
  const out: BackgroundSeatCoordinate[] = [];
  for (const item of seatRows) {
    if (!item || typeof item !== 'object') continue;
    const seat = item as Record<string, unknown>;
    const x = Number(seat.xPct ?? seat.x_percent ?? seat.xPercent ?? seat.left ?? seat.x);
    const y = Number(seat.yPct ?? seat.y_percent ?? seat.yPercent ?? seat.top ?? seat.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const xPct = x >= 0 && x <= 1 ? x * 100 : x;
    const yPct = y >= 0 && y <= 1 ? y * 100 : y;
    if (xPct < 0 || xPct > 100 || yPct < 0 || yPct > 100) continue;
    out.push({ xPct, yPct });
  }
  return out;
}

function parseSeatSelectionDisabled(layout: unknown): boolean {
  if (!layout || typeof layout !== 'object') return false;
  return (layout as Record<string, unknown>).seatSelectionDisabled === true;
}

/** Места из офферов выглядят как остальная чаша (без цвета цены поверх фона). */
function parseUniformHallSeatAppearance(layout: unknown): boolean {
  if (!layout || typeof layout !== 'object') return false;
  return (layout as Record<string, unknown>).uniformHallSeatAppearance === true;
}

/**
 * Серая чаша из layout.seats.
 * Театр (Вахтангов): всегда — иначе при живых офферах видны только sellable и зал «пустой».
 * Стадион / прочее: только пока нет офферов (или seatSelectionDisabled).
 */
function parseGrayHallWhenNoOffers(
  layout: unknown,
  seatSelectionDisabled: boolean,
  hasLiveOffers: boolean,
): boolean {
  if (!layout || typeof layout !== 'object') {
    return hasLiveOffers ? false : seatSelectionDisabled;
  }
  const r = layout as Record<string, unknown>;
  if (r.grayHallWhenNoOffers === false) return false;
  const isTheater = String(r.hallKind || '').trim().toLowerCase() === 'theater';
  if (isTheater && r.grayHallWhenNoOffers === true) return true;
  if (hasLiveOffers) return false;
  if (r.grayHallWhenNoOffers === true) return true;
  return seatSelectionDisabled;
}

/** Стадион (Лужники): тысячи фоновых точек; театр — компактная схема. */
function isStadiumScaleHallLayout(layout: unknown): boolean {
  const r = layout && typeof layout === 'object' ? (layout as Record<string, unknown>) : null;
  if (!r) return false;
  if (r.luzhnikiStadiumCheckout === true) return true;
  if (
    r.stadiumMapKey === 'luzhniki-football' ||
    r.stadiumMapKey === 'luzhniki-concert' ||
    r.stadiumMapKey === 'supercup-nn-football'
  ) {
    return true;
  }
  const bg = r.allSeatCoordinates;
  if (Array.isArray(bg) && bg.length > 8000) return true;
  return false;
}

/**
 * Вахтангов и часть выгрузок: латиница-«близнецы» в именах секторов (пaptep → партер).
 * Нужно для группировки уровня при focusSector (МХТ без заливок).
 */
function normalizeTheaterSectorKey(label: string): string {
  return String(label || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/ё/g, 'е')
    // Латиница, визуально похожая на кириллицу в выгрузках GetBilet/Portal.
    .replace(/a/g, 'а')
    .replace(/b/g, 'б')
    .replace(/c/g, 'с')
    .replace(/e/g, 'е')
    .replace(/h/g, 'н')
    .replace(/k/g, 'к')
    .replace(/m/g, 'м')
    .replace(/o/g, 'о')
    .replace(/p/g, 'р')
    .replace(/t/g, 'т')
    .replace(/x/g, 'х')
    .replace(/y/g, 'у');
}

/** Группа уровня зала (focus / матчинг). Ложи лев/прав раздельно. */
function theaterLevelFillGroup(label: string): { key: string; displayLabel: string } {
  const s = normalizeTheaterSectorKey(label);
  const compact = s.replace(/\s+/g, '');
  const side = /лев/.test(s) ? ' левая' : /прав/.test(s) ? ' правая' : '';

  if (compact.includes('ложа') && compact.includes('бенуар')) {
    return { key: `lozha-benuar${side}`, displayLabel: `Ложи бенуара${side}`.trim() };
  }
  if (compact.includes('ложа') && (compact.includes('бельэтаж') || compact.includes('бельетаж'))) {
    return { key: `lozha-beletazh${side}`, displayLabel: `Ложи бельэтажа${side}`.trim() };
  }
  if (compact.includes('ложа') && compact.includes('балкон')) {
    return { key: `lozha-balkon${side}`, displayLabel: `Ложи балкона${side}`.trim() };
  }
  if (compact.includes('балкон')) {
    return { key: 'balkon', displayLabel: 'Балкон' };
  }
  if (compact.includes('бельэтаж') || compact.includes('бельетаж')) {
    return { key: 'beletazh', displayLabel: 'Бельэтаж' };
  }
  if (compact.includes('амфитеатр')) {
    return { key: 'amfiteatr', displayLabel: 'Амфитеатр' };
  }
  if (compact.includes('партер')) {
    return { key: 'parter', displayLabel: 'Партер' };
  }
  const raw = String(label || '').trim() || 'Зал';
  return { key: `other:${normalizeTheaterSectorKey(raw)}`, displayLabel: raw };
}

/** Подсказка «зал продаётся зонами» закрывается навсегда. */
const ZONE_HINT_STORAGE_KEY = 'bvs:hall-zone-hint-dismissed';

/** Макс. zoom относительно fit (2 = 200%). layout_json.maxZoomMultiplier; театры — 2× по умолчанию. */
function parseMaxZoomMultiplier(
  layout: unknown,
  sectorModeEnabled: boolean,
  isCoarsePointer: boolean,
): number {
  const r = layout && typeof layout === 'object' ? (layout as Record<string, unknown>) : null;
  const raw = r?.maxZoomMultiplier;
  const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''));
  const stadium = isStadiumScaleHallLayout(layout);
  /** layout_json у Лужников = 12 (1200%). На мобилке нужно ×2, иначе + упирается в 1200%. */
  if (stadium && isCoarsePointer) {
    const base = Number.isFinite(n) && n >= 1 ? n : 12;
    return Math.max(24, base * 2);
  }
  /** Тач: холст зала ужат под узкий экран, 200% мало — потолок втрое выше. */
  if (isCoarsePointer) {
    const base = Number.isFinite(n) && n >= 1 ? n : sectorModeEnabled ? 2 : 8;
    return Math.max(6, base * 3);
  }
  if (Number.isFinite(n) && n >= 1) return n;
  if (sectorModeEnabled && !stadium) return 2;
  if (sectorModeEnabled) return 12;
  return 8;
}

function parseSectorMode(layout: unknown): { enabled: boolean; sectors: SectorMeta[] } {
  if (!layout || typeof layout !== 'object') return { enabled: false, sectors: [] };
  const raw = (layout as Record<string, unknown>).sectorMode;
  if (!raw || typeof raw !== 'object') return { enabled: false, sectors: [] };
  const record = raw as Record<string, unknown>;
  const sectors = Array.isArray(record.sectors)
    ? record.sectors
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const s = item as Record<string, unknown>;
          const id = String(s.id ?? '').trim();
          const label = String(s.label ?? '').trim();
          const path = String(s.path ?? '').trim();
          /** Театр без path (Вахтангов) — сектор всё равно нужен для матчинга офферов; заливка только при path. */
          if (!id || !label) return null;
          if (!path && String((layout as Record<string, unknown>).hallKind || '').toLowerCase() !== 'theater') {
            return null;
          }
          const minPrice = Number(s.minPrice);
          const maxPrice = Number(s.maxPrice);
          const maxQuantityRaw = Number(s.maxQuantity);
          const previewImageUrl = String(s.previewImageUrl ?? '').trim() || null;
          const fillRaw = String(s.fill ?? s.accent ?? '').trim();
          const fill = /^#[0-9a-fA-F]{3,8}$/.test(fillRaw) ? fillRaw : null;
          return {
            id,
            label,
            path,
            availableSeats: Number(s.availableSeats) || 0,
            minPrice: Number.isFinite(minPrice) ? minPrice : null,
            maxPrice: Number.isFinite(maxPrice) ? maxPrice : null,
            previewImageUrl,
            maxQuantity: Number.isFinite(maxQuantityRaw) && maxQuantityRaw > 0 ? maxQuantityRaw : null,
            boxWhole: s.boxWhole === true,
            fill,
          };
        })
        .filter(Boolean) as SectorMeta[]
    : [];
  return { enabled: record.enabled === true && sectors.length > 0, sectors };
}

function resolveHallPreviewImageUrl(
  raw: string | null | undefined,
  fallbacks: (string | null | undefined)[],
): string | null {
  const candidates = [raw, ...fallbacks];
  for (const item of candidates) {
    const s = String(item ?? '').trim();
    if (!s) continue;
    if (/^https?:\/\//i.test(s)) return s;
    if (typeof window !== 'undefined') {
      return `${window.location.origin}${s.startsWith('/') ? '' : '/'}${s}`;
    }
    return s;
  }
  return null;
}

import {
  buildLabeledSeatIndex,
  labeledSeatLookupKeys,
  lookupLabeledSeat,
} from '@/utils/hallSeatSeatLookup';
import {
  hallBackgroundDotsUrlFromRaster,
  isConcertZoneOnlySectorLabel,
  isLuzhnikiConcertFieldZoneLabel,
  parseDisableHallBackgroundDots,
  parseHallBackgroundRasterUrl,
  parseHallMapFieldMasks,
  parseMaskFieldBackgroundDots,
  parseHallPreviewSectorCheckout,
  parseOmitClientSeatCoordinateCloud,
  parsePbiletCategoryCheckout,
  parseShowSeatsAtOverview,
} from '@/utils/luzhnikiStadiumMap';
import {
  normalizeRowLabel,
  normalizeSeatToken,
  normalizeSectorLabel,
  sectorNormsMatch,
} from '@/utils/ticketHallSectorNormalize';

function normalizeSimpleToken(value: unknown): string {
  return normalizeSeatToken(value);
}

function selectionSeatKey(offerId: unknown, row: unknown, seat: unknown): string {
  return `${String(offerId ?? '')}|${normalizeRowLabel(row)}|${normalizeSimpleToken(seat)}`;
}

/** Все места из схемы (pbilet координаты) без продажи — серые точки. */
function buildGrayHallPreviewPlacements(nativeSeats: SvgNativeSeat[]): SvgNativePlacement[] {
  const seen = new Set<string>();
  const out: SvgNativePlacement[] = [];
  for (const svgSeat of nativeSeats) {
    const svgKey = seatMapKey(svgSeat.sector, svgSeat.row, svgSeat.seat);
    if (seen.has(svgKey)) continue;
    seen.add(svgKey);
    out.push({
      svgKey,
      key: `preview-${svgKey}`,
      offerId: '',
      sectorLabel: String(svgSeat.sector ?? ''),
      seat: String(svgSeat.seat ?? ''),
      rowLabel: String(svgSeat.row ?? ''),
      available: [],
      xPct: svgSeat.xPct,
      yPct: svgSeat.yPct,
      title: `${svgSeat.sector}, ${svgSeat.row} ряд, место ${svgSeat.seat} — ориентир (продажа через сайт позже)`,
      priceKey: '0',
      previewOnly: true,
    });
  }
  return out;
}

/** Серые точки для мест из схемы, для которых ещё нет placement (частичные офферы GetBilet). */
function mergeGrayHallUnmatchedPlacements(
  placements: SvgNativePlacement[],
  nativeSeats: SvgNativeSeat[],
): SvgNativePlacement[] {
  const keys = new Set(placements.map((p) => p.svgKey));
  const next = [...placements];
  for (const extra of buildGrayHallPreviewPlacements(nativeSeats)) {
    if (!keys.has(extra.svgKey)) {
      next.push(extra);
      keys.add(extra.svgKey);
    }
  }
  return next;
}

/** New Stage Партер: colored sellable dots only on rows 1–8. */
const BOLSHOI_NEW_STAGE_PARTER_SELLABLE_ROW_MAX = 8;

function normalizeHallPreviewParterRow(row: unknown): number | null {
  const n = Number.parseInt(String(row ?? '').trim().replace(/[^\d].*$/, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function isBolshoiNewStageParterSellableRow(row: unknown): boolean {
  const n = normalizeHallPreviewParterRow(row);
  return n != null && n >= 1 && n <= BOLSHOI_NEW_STAGE_PARTER_SELLABLE_ROW_MAX;
}

/**
 * Hall-preview sale sector ↔ layout seat labels.
 * New Stage: offers «Партер (середина)» cover layout «Партер левая/правая сторона» rows 1–8.
 */
function hallPreviewSeatBelongsToSaleSector(
  seatSector: unknown,
  saleLabel: unknown,
  seatRow?: unknown,
): boolean {
  if (sectorNormsMatch(seatSector, saleLabel)) {
    if (/^партер\s*\(середина\)$/i.test(String(saleLabel ?? '').trim())) {
      return isBolshoiNewStageParterSellableRow(seatRow);
    }
    return true;
  }
  const sale = String(saleLabel ?? '').trim();
  const seat = String(seatSector ?? '').trim();
  if (!sale || !seat) return false;
  if (/^партер\s*\(середина\)$/i.test(sale)) {
    if (!isBolshoiNewStageParterSellableRow(seatRow)) return false;
    return (
      /^партер\s+(левая|правая)\s+сторона$/i.test(seat) ||
      /^партер$/i.test(seat) ||
      /^партер\s*\(середина\)$/i.test(seat)
    );
  }
  return false;
}

function isNearWhiteSectorFill(fill: unknown): boolean {
  const f = String(fill ?? '').trim().toLowerCase();
  return !f || f === '#fff' || f === '#ffffff' || f === 'white' || f === 'rgb(255,255,255)';
}

function parseSvgViewBox(svg: string): {
  value: string;
  minX: number;
  minY: number;
  width: number;
  height: number;
} {
  const viewBox = svg.match(/\bviewBox=["']([^"']+)["']/i)?.[1];
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length >= 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return {
        value: viewBox,
        minX: parts[0],
        minY: parts[1],
        width: parts[2],
        height: parts[3],
      };
    }
  }
  const width = Number(svg.match(/\bwidth=["']([^"']+)["']/i)?.[1]);
  const height = Number(svg.match(/\bheight=["']([^"']+)["']/i)?.[1]);
  if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
    return { value: `0 0 ${width} ${height}`, minX: 0, minY: 0, width, height };
  }
  return { value: '0 0 100 100', minX: 0, minY: 0, width: 100, height: 100 };
}

function pathBBox(path: string): BBox | null {
  const nums = path.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number) ?? [];
  if (nums.length < 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = nums[i];
    const y = nums[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return null;
  }
  return { minX, minY, maxX, maxY };
}

function sortOffersForGrid(rows: HallOfferRow[]): HallOfferRow[] {
  return [...rows].sort((a, b) => {
    const ownDelta = Number(isOwnOfferLike(b)) - Number(isOwnOfferLike(a));
    if (ownDelta !== 0) return ownDelta;
    const sa = String(a.Sector ?? '');
    const sb = String(b.Sector ?? '');
    if (sa !== sb) return sa.localeCompare(sb, 'ru');
    return String(a.Row ?? '').localeCompare(String(b.Row ?? ''), 'ru', { numeric: true });
  });
}

function formatRub(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `${value.toLocaleString('ru-RU')} ₽`;
}

function formatSelectedPlaces(seats: string[], row: unknown): string {
  const rowLabel = String(row ?? '').trim();
  const rowText = rowLabel ? `, ${rowLabel} ряд` : '';
  if (seats.length === 1) {
    return `Выбрано: ${seats[0]} место${rowText}`;
  }
  return `Выбрано: места ${seats.join(', ')}${rowText}`;
}

function formatSelectedPlacesDetailed(details: HallSelectedSeat[], fallbackSeats: string[], fallbackRow: unknown): string {
  if (details.length === 0) return formatSelectedPlaces(fallbackSeats, fallbackRow);
  if (details.length === 1) return formatSelectedPlaces([details[0].seat], details[0].row);
  const rows = new Set(details.map((d) => d.row).filter(Boolean));
  if (rows.size === 1) return formatSelectedPlaces(details.map((d) => d.seat), details[0].row);
  return `Выбрано: ${details.map((d) => `${d.seat} место${d.row ? `, ${d.row} ряд` : ''}`).join('; ')}`;
}

function pointDistance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointMiddle(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

const Trial=lazy(()=>import('./trial/Trial'));

type Props = {
  bdtAmphitheatre?: boolean;
  allowUnmappedSeats?: boolean;
  trialSession?: string | null;
  hallSvgHtml: string;
  layoutJson: unknown;
  offers: HallOfferRow[];
  getPriceKey: (o: HallOfferRow) => string;
  colorForSeat: (priceKey: string) => string;
  /**
   * Multi-select чипов цены: подсвечиваем только эти ключи, офферы не режем.
   * Пусто = показать все цены.
   */
  activePriceKeys?: string[] | null;
  activeOfferId: string | null;
  selectedSeats: string[];
  /**
   * Восстановление деталей выбора с родителя (корзина / sessionStorage).
   * Схема сама владеет selectedSeatDetails при кликах; это только hydrate, когда локально пусто.
   */
  parentSelectedSeats?: HallSelectedSeat[];
  onToggleSeat: (offerId: string, seat: string, available: string[]) => void;
  /** Оффер, соответствующий activeOfferId — для карточки на схеме */
  selectedOffer?: HallOfferRow | null;
  onReserveFromMap?: () => void;
  onClearSelection?: () => void;
  onSelectionChange?: (details: HallSelectedSeat[]) => void;
  reservePending?: boolean;
  /** В модальном окне — другие отступы и высота под Dialog */
  variant?: 'page' | 'dialog';
  /** «К списку мест»: закрыть схему и прокрутить к блоку фильтров */
  onNavigateToList?: () => void;
  /** Глобальная плашка корзины вместо встроенной selectionBar */
  hideSelectionBar?: boolean;
  /** Нормализованный сектор из фильтра списка (a101) — фокус карты */
  focusSectorNorm?: string | null;
  /** Фото вида с трибуны в модалке категории (Portalbilet-style) */
  categoryPreviewImageUrl?: string | null;
  /** Короткая дата сеанса в модалке, напр. «18.07» */
  showSeatPins?: boolean;
  prepaidNutcracker?: boolean;
  sessionDateLabel?: string | null;
  /** Тост «Требуется Fan ID» поверх схемы */
  showFanIdNotice?: boolean;
  /** Инкремент с родителя: зум камеры к своим местам (OwnOffer). */
  ownSeatsFocusNonce?: number;
  /** Увеличивать и зумить только эту ценовую группу своих мест. */
  ownHighlightPriceKey?: string | null;
  /** Плашка на схеме, указывает на одну цветовую группу своих мест. */
  ownHintBanner?: { color: string; price: number; count: number } | null;
  onOwnHintActivate?: () => void;
  onOwnHintDismiss?: () => void;
  /** GetBilet stage_external_id — для точечных правок (МХТ vs Большой). */
  stageExternalId?: string | null;
};

/**
 * Слой кликабельных мест поверх статичной SVG/PNG-схемы.
 * Режимы: (1) SVG с circle — координаты и подрезка viewBox из {@link processHallSvgForNative} (приоритет);
 * (2) только layout_json.seats / seatPositions — если в SVG нет кругов мест или явно preferLayoutSeatPositions;
 * (3) условная сетка внутри overlayRect (layout_json.overlayRect или дефолт).
 * layout_json.layoutMode: auto | grid | svgNative (auto: нативный SVG, если найдены круги).
 */
export function TicketHallInteractiveBlock({
  trialSession,
  bdtAmphitheatre = false,
  allowUnmappedSeats = false,
  hallSvgHtml,
  layoutJson,
  offers,
  getPriceKey,
  colorForSeat,
  activePriceKeys = null,
  activeOfferId,
  selectedSeats,
  parentSelectedSeats = undefined,
  onToggleSeat,
  selectedOffer = null,
  onReserveFromMap,
  onClearSelection,
  onSelectionChange,
  reservePending = false,
  variant = 'page',
  hideSelectionBar = false,
  focusSectorNorm = null,
  categoryPreviewImageUrl = null,
  showSeatPins = false,
  prepaidNutcracker = false,
  sessionDateLabel = null,
  showFanIdNotice = false,
  ownSeatsFocusNonce = 0,
  ownHighlightPriceKey = null,
  ownHintBanner = null,
  onOwnHintActivate,
  onOwnHintDismiss,
  stageExternalId = null,
}: Props) {
  const overlay = useMemo(() => parseOverlayRect(layoutJson), [layoutJson]);
  const sorted = useMemo(() => sortOffersForGrid(offers), [offers]);
  const maxSeatsInAnyRow = useMemo(
    () => Math.max(1, ...sorted.map((o) => (Array.isArray(o.SeatList) ? o.SeatList.length : 0))),
    [sorted],
  );
  const numRows = Math.max(1, sorted.length);

  /** Размер/strip SVG-мест — только МХТ; Большой и остальные как раньше. */
  const isMhtChekhovHall = isMhtChekhovMainStageId(stageExternalId);

  const layoutMode = useMemo(() => parseLayoutMode(layoutJson), [layoutJson]);
  const showUnavailableSeats = useMemo(() => shouldShowUnavailableSeats(layoutJson), [layoutJson]);
  const sectorMode = useMemo(() => parseSectorMode(layoutJson), [layoutJson]);
  const hallMapLabels = useMemo(() => {
    if (!layoutJson || typeof layoutJson !== 'object') return [];
    const raw = (layoutJson as Record<string, unknown>).hallMapLabels;
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const r = item as Record<string, unknown>;
        const text = String(r.text ?? '').trim();
        const x = Number(r.x);
        const y = Number(r.y);
        const fontSize = Number(r.fontSize);
        const rotate = Number(r.rotate);
        if (!text || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        return {
          text,
          x,
          y,
          fontSize: Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 180,
          /** Подписи боковых лож идут вдоль подковы, а не горизонтально. */
          rotate: Number.isFinite(rotate) ? rotate : 0,
          /** Плашка нужна там, где текст лежит прямо на местах. */
          plate: r.plate === true,
        };
      })
      .filter((x): x is HallMapLabel => Boolean(x));
  }, [layoutJson]);
  const hallViewportBackground = useMemo(() => {
    if (!layoutJson || typeof layoutJson !== 'object') return null;
    const raw = String((layoutJson as Record<string, unknown>).hallViewportBackground ?? '').trim();
    return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(raw) ? raw : null;
  }, [layoutJson]);
  const hallMapFieldMasks = useMemo(() => parseHallMapFieldMasks(layoutJson), [layoutJson]);
  const maskFieldBackgroundDots = useMemo(
    () => parseMaskFieldBackgroundDots(layoutJson),
    [layoutJson],
  );
  const seatSelectionDisabled = useMemo(() => parseSeatSelectionDisabled(layoutJson), [layoutJson]);
  const hasLiveOffers = offers.length > 0;
  const grayHallWhenNoOffers = useMemo(
    () => parseGrayHallWhenNoOffers(layoutJson, seatSelectionDisabled, hasLiveOffers),
    [layoutJson, seatSelectionDisabled, hasLiveOffers],
  );
  const uniformHallSeatAppearance = useMemo(
    () => parseUniformHallSeatAppearance(layoutJson),
    [layoutJson],
  );
  const isVakhtangov = stageExternalId === VAKHTANGOV_MAIN;
  const isMaly = stageExternalId === MALY_MAIN;
  const isMdm = stageExternalId === '60c084f7cffddd0030ca28b7';
  const isGreatCircus = stageExternalId === GREAT_CIRCUS;
  const layoutSeats = useMemo(() => {
    const seats = parseLayoutSeatPositions(isMhtChekhovHall ? preserveMhtBoxNumbers(layoutJson) : isMaly ? malyLayout(layoutJson) : layoutJson);
    return isVakhtangov ? vakhtangovSeats(layoutJson, seats) : seats;
  }, [isMhtChekhovHall, isVakhtangov, isMaly, layoutJson]);
  const sellableSeatsFromLayout = useMemo(
    () => parseLayoutSeatPositions(
      layoutJson && typeof layoutJson === 'object'
        ? { seats: (layoutJson as Record<string, unknown>).sellableSeats }
        : null,
    ),
    [layoutJson],
  );
  const backgroundSeatCoordinates = useMemo(() => parseBackgroundSeatCoordinates(layoutJson), [layoutJson]);
  const hallBackgroundRasterUrl = useMemo(
    () => parseHallBackgroundRasterUrl(layoutJson),
    [layoutJson],
  );
  const omitClientSeatCoordinateCloud = useMemo(
    () => parseOmitClientSeatCoordinateCloud(layoutJson),
    [layoutJson],
  );
  const pbiletCategoryCheckout = useMemo(
    () => parsePbiletCategoryCheckout(layoutJson),
    [layoutJson],
  );
  /** Большой Историческая: превью зала + покупка сектор/qty без выбора места. */
  const hallPreviewSectorCheckout = useMemo(
    () => parseHallPreviewSectorCheckout(layoutJson),
    [layoutJson],
  );
  /**
   * Белые сектора на сером фоне (Новая сцена Большого / Вахтангов):
   * sectorLayer не красит path цветом цены — только белая заливка + контур.
   */
  const whiteSectorWash = useMemo(() => {
    if (!sectorMode.enabled || hallPreviewSectorCheckout || pbiletCategoryCheckout) return false;
    const secs = sectorMode.sectors.filter((s) => String(s.path || '').trim());
    if (secs.length < 1) return false;
    const whiteN = secs.filter((s) => isNearWhiteSectorFill(s.fill)).length;
    return whiteN >= Math.ceil(secs.length * 0.5);
  }, [sectorMode.enabled, sectorMode.sectors, hallPreviewSectorCheckout, pbiletCategoryCheckout]);
  const showSeatsAtOverview = useMemo(() => parseShowSeatsAtOverview(layoutJson), [layoutJson]);
  /**
   * Только полигоны/qty: pbilet category ИЛИ Большой hallPreview (без клика по местам).
   * Иначе на зуме DOM/canvas sellable снова даёт выбор конкретного места.
   */
  const categorySectorOnlyCheckout =
    (pbiletCategoryCheckout || hallPreviewSectorCheckout) && sectorMode.enabled;
  const isZoneOnlySector = useCallback(
    (label: string) => isConcertZoneOnlySectorLabel(label, layoutJson),
    [layoutJson],
  );
  const useHallBackgroundRaster = Boolean(
    hallBackgroundRasterUrl
    && (omitClientSeatCoordinateCloud || backgroundSeatCoordinates.length < 1),
  );
  const disableHallBackgroundDots = useMemo(
    () => parseDisableHallBackgroundDots(layoutJson),
    [layoutJson],
  );
  const hallBackgroundDotsUrl = useMemo(() => {
    if (disableHallBackgroundDots) return null;
    return hallBackgroundDotsUrlFromRaster(hallBackgroundRasterUrl);
  }, [disableHallBackgroundDots, hallBackgroundRasterUrl]);
  const nativeProcessed = useMemo(
    () => processHallSvgForNative(hallSvgHtml, { stripSeatCircles: true }),
    [hallSvgHtml],
  );
  /**
   * Театр из layout_json ИЛИ fallback по SVG-местам (если seed затёр hallKind —
   * всё равно canvas + заливка уровней, как эталон МХТ).
   */
  const theaterSectorCheckout = useMemo(() => {
    if (isStadiumScaleHallLayout(layoutJson)) return false;
    if (layoutJson && typeof layoutJson === 'object') {
      const r = layoutJson as Record<string, unknown>;
      if (r.luzhnikiStadiumCheckout === true || r.pbiletCategoryCheckout === true) return false;
      if (String(r.hallKind || '').trim().toLowerCase() === 'theater' && sectorMode.enabled) {
        return true;
      }
    }
    /** Fallback только если seed затёр hallKind, а в SVG уже театр (партер/амфитеатр/…). */
    const svgSeats = nativeProcessed?.seats ?? [];
    if (svgSeats.length < 100) return false;
    const sample = svgSeats
      .slice(0, 80)
      .map((s) => String(s.sector || '').toLowerCase())
      .join(' ');
    return /партер|амфитеатр|бельэтаж|бельетаж|балкон|бенуар|ложа/.test(sample);
  }, [layoutJson, sectorMode.enabled, nativeProcessed]);
  const preferLayoutSeatPositions = useMemo(
    () => parsePreferLayoutSeatPositions(layoutJson),
    [layoutJson],
  );
  const nativeSeats = useMemo<SvgNativeSeat[]>(() => {
    if (preferLayoutSeatPositions && layoutSeats.length >= 2) return layoutSeats;
    if (sectorMode.enabled && layoutSeats.length < 2 && sellableSeatsFromLayout.length >= 2) return sellableSeatsFromLayout;
    const fromSvg = nativeProcessed?.seats ?? [];
    if (fromSvg.length >= 2) return fromSvg;
    if (layoutSeats.length >= 2) return layoutSeats;
    return [];
  }, [preferLayoutSeatPositions, layoutSeats, sectorMode.enabled, sellableSeatsFromLayout, nativeProcessed]);
  /**
   * Театр-canvas обязательно, иначе DOM-SVG r=4 + мелкие seatDot → каша на 100% / рассинхрон на 800%.
   * МХТ layout часто только `{ layoutMode: svgNative }` без hallKind/sectorMode.
   */
  const theaterSvgSeatCanvas =
    theaterSectorCheckout
    || isMhtChekhovHall
    || (layoutMode === 'svgNative' && nativeSeats.length >= 80);
  /**
   * Всегда брать подрезанный SVG из processHallSvgForNative, если круги есть.
   * Иначе при preferLayoutSeatPositions отдавался сырой SVG со style 1200×218 → «тонкая полоска».
   */
  const svgGeometryFromParsedCircles = useMemo(
    // These maps supply percentages and row labels in the original SVG viewBox.
    () => !(layoutJson as { preserveHallViewBox?: boolean } | null)?.preserveHallViewBox &&
      (nativeProcessed?.seats?.length ?? 0) >= 2,
    [nativeProcessed, layoutJson],
  );
  const useSvgNative =
    layoutMode !== 'grid' &&
    (layoutMode === 'svgNative' ||
      (layoutMode === 'auto' && nativeSeats.length >= 2));

  const compactEdge = showSeatPins && useSvgNative && !prepaidNutcracker && !hallPreviewSectorCheckout &&
    !pbiletCategoryCheckout && !isStadiumScaleHallLayout(layoutJson)
    ? compactHallEdge(nativeSeats.length) : 0;

  const svgHtmlSafe = useMemo(() => {
    let raw = !useSvgNative
      ? hallSvgHtml
      : svgGeometryFromParsedCircles && nativeProcessed?.svgHtml
        ? nativeProcessed.svgHtml
        : hallSvgHtml;
    if (useHallBackgroundRaster) raw = stripNumericSvgSeatLabels(raw);
    return isStadiumScaleHallLayout(layoutJson) ? capSvgIntrinsicRasterSize(raw) : raw;
  }, [
    hallSvgHtml,
    layoutJson,
    nativeProcessed,
    svgGeometryFromParsedCircles,
    useHallBackgroundRaster,
    useSvgNative,
  ]);

  /** viewBox от отображаемого SVG (после processHallSvgForNative). */
  const svgViewBox = useMemo(
    () => parseSvgViewBox(svgHtmlSafe || hallSvgHtml),
    [svgHtmlSafe, hallSvgHtml],
  );
  const fieldDotExcludePctBoxes = useMemo((): PctBox[] => {
    if (!maskFieldBackgroundDots || hallMapFieldMasks.length < 1) return [];
    const vw = Math.max(1, svgViewBox.width);
    const vh = Math.max(1, svgViewBox.height);
    const boxes: PctBox[] = [];
    for (const mask of hallMapFieldMasks) {
      if (
        Number.isFinite(mask.x) &&
        Number.isFinite(mask.y) &&
        Number.isFinite(mask.w) &&
        Number.isFinite(mask.h)
      ) {
        boxes.push({
          x0: ((mask.x as number) / vw) * 100,
          y0: ((mask.y as number) / vh) * 100,
          x1: (((mask.x as number) + (mask.w as number)) / vw) * 100,
          y1: (((mask.y as number) + (mask.h as number)) / vh) * 100,
        });
        continue;
      }
      if (!mask.path) continue;
      const bb = pathBBox(mask.path);
      if (!bb) continue;
      boxes.push({
        x0: (bb.minX / vw) * 100,
        y0: (bb.minY / vh) * 100,
        x1: (bb.maxX / vw) * 100,
        y1: (bb.maxY / vh) * 100,
      });
    }
    return boxes;
  }, [maskFieldBackgroundDots, hallMapFieldMasks, svgViewBox.width, svgViewBox.height]);

  const mhtAlias = useMemo(
    () => isMhtChekhovHall ? buildMhtSeatAliases(nativeSeats) : null,
    [isMhtChekhovHall, nativeSeats],
  );
  const allowList = allowUnmappedSeats && !seatSelectionDisabled && !hallPreviewSectorCheckout &&
    !pbiletCategoryCheckout && !isStadiumScaleHallLayout(layoutJson);
  const listOnly = bdtAmphitheatre && allowList;
  const { nativePlacements, unmapped } = useMemo(() => {
    const unmapped = new Map<string, HallSelectedSeat>();
    if (!useSvgNative || nativeSeats.length < 2) {
      return {
        nativePlacements: [] as SvgNativePlacement[], unmapped,
      };
    }

    if (sectorMode.enabled) {
      const layoutRecord =
        layoutJson && typeof layoutJson === 'object' ? (layoutJson as Record<string, unknown>) : null;
      const sellableFromApi = parseLayoutSeatPositions(
        layoutRecord ? { seats: layoutRecord.sellableSeats } : null,
      );

      const circusIndex = isGreatCircus ? new Map([...nativeSeats,...sellableFromApi].map(s =>
        [exactCircusKey(s.sector,s.row,s.seat),s] as const)) : null;
      const layoutIndex = buildLabeledSeatIndex(nativeSeats);
      for (const s of sellableFromApi) {
        for (const key of labeledSeatLookupKeys(s.sector, s.row, s.seat)) {
          layoutIndex.set(key, s);
        }
      }

      const offerBySeatKey = new Map<string, { offer: OfferLike; seat: string; list: string[] }>();
      for (const offer of offers) {
        const list = Array.isArray(offer.SeatList) ? offer.SeatList.map(String) : [];
        if (list.length === 0) continue;
        const oid = String(offer.Id ?? '');
        if (!oid) continue;
        for (const seat of list) {
          if (!seat.trim()) continue;
          for (const key of labeledSeatLookupKeys(offer.Sector, offer.Row, seat)) {
            const prev = offerBySeatKey.get(key);
            if (
              !prev ||
              shouldReplaceMappedOffer(prev.offer, offer, getPriceKey, isOwnOfferLike)
            ) {
              offerBySeatKey.set(key, { offer, seat, list });
            }
          }
        }
      }

      const placements: SvgNativePlacement[] = [];
      const placedBySvgKey = new Map<string, number>();
      const unplacedOffers = new Map<string, HallOfferRow>();

      const pushPlacement = (
        hit: SvgNativeSeat,
        offer: OfferLike,
        seat: string,
        list: string[],
      ) => {
        const oid = String(offer.Id ?? '');
        const svgKey = seatMapKey(hit.sector, hit.row, seat);
        const rowLabel = String(offer.Row ?? hit.row);
        const sectorLabel = String(offer.Sector ?? hit.sector);
        const priceKey = getPriceKey(offer);
        const nextPrice = Number(priceKey);
        const ownOffer = isOwnOfferLike(offer);
        const existingIdx = placedBySvgKey.get(svgKey);
        const nextPlacement: SvgNativePlacement = {
          svgKey,
          key: selectionSeatKey(oid, rowLabel, seat),
          offerId: oid,
          sectorLabel,
          seat,
          rowLabel,
          available: list,
          xPct: hit.xPct,
          yPct: hit.yPct,
          title: isVakhtangov && rowLabel === '0'
            ? `${sectorLabel}, место ${seat}, цена ${formatRub(nextPrice)}`
            : `${sectorLabel}, ${rowLabel} ряд, место ${seat}, цена ${formatRub(nextPrice)}`,
          priceKey,
          ownOffer,
          restrictedView: (stageExternalId === '5f4d7fb59a3e0700303116be' &&
            (layoutJson as { restrictedStalls?: string[] } | null)?.restrictedStalls?.includes(rowLabel + ':' + seat) === true) ||
            isMhtChekhovHall && (/ограниченной видимостью/i.test(hit.sector) || mhtRestrictedAmphitheatre(hit.sector,hit.row,hit.seat)),
        };
        if (existingIdx != null) {
          const prev = placements[existingIdx];
          if (
            !prev ||
            !shouldReplaceMappedOffer(
              { OwnOffer: prev.ownOffer, AgentPrice: prev.priceKey },
              offer,
              getPriceKey,
              isOwnOfferLike,
            )
          ) {
            return;
          }
          placements[existingIdx] = nextPlacement;
          return;
        }
        placedBySvgKey.set(svgKey, placements.length);
        placements.push(nextPlacement);
      };

      if (!listOnly && !circusIndex && sellableFromApi.length > 0) {
        for (const hit of sellableFromApi) {
          let matched: { offer: OfferLike; seat: string; list: string[] } | undefined;
          for (const key of labeledSeatLookupKeys(hit.sector, hit.row, hit.seat)) {
            const m = offerBySeatKey.get(key);
            if (m) {
              matched = m;
              break;
            }
          }
          if (!matched) continue;
          pushPlacement(hit, matched.offer, matched.seat, matched.list);
        }
      }
      // A partial API overlay still needs the ordinary layout lookup.
      for (const offer of offers) {
        const list = Array.isArray(offer.SeatList) ? offer.SeatList.map(String) : [];
        const offerId = String(offer.Id ?? '');
        if (!offerId) continue;
        for (const seat of list) {
          if (!seat.trim()) continue;
          const box = isMhtChekhovHall ? mhtBoxLabel(offer.Sector) : isMaly ? malyBox(offer.Sector) : undefined;
          const hit = listOnly ? null : circusIndex
            ? circusIndex.get(exactCircusKey(offer.Sector,offer.Row,seat))
            : box
            ? layoutIndex.get(labeledSeatLookupKeys(box, offer.Row, seat)[0])
            : lookupLabeledSeat(layoutIndex, isVakhtangov ? vakhtangovSector(offer.Sector, seat) : offer.Sector, isVakhtangov ? vakhtangovRow(offer.Sector, offer.Row, seat) : offer.Row, seat)
              ?? mhtAlias?.(offer.Sector, offer.Row, seat);
          if (hit) {
            pushPlacement(hit, offer, seat, list);
          } else if (allowList && offer.Sector?.trim() && !isZoneOnlySector(offer.Sector)) {
            const row = String(offer.Row ?? '');
            const key = selectionSeatKey(offerId, row, seat);
            const price = Number(getPriceKey(offer));
            if (Number.isFinite(price) && price > 0) {
              // Apply the same seller priority as the map, without folding seat letters.
              const identity = JSON.stringify([offer.Sector.trim().toLowerCase(), row.trim(), seat.trim()]);
              const previous = unplacedOffers.get(identity);
              if (previous && !shouldReplaceMappedOffer(previous, offer, getPriceKey)) continue;
              unplacedOffers.set(identity, offer);
              unmapped.set(identity, { key, offerId, sector: offer.Sector, row, seat, priceKey: String(price) });
            }
          }
        }
      }

      /**
       * Bolshoi hallPreview / zone preorder: SeatList often doesn't match layout keys
       * (New Stage mid offer vs left/right seats). Color existing sector seats by offer price —
       * no invented geometry; click stays sector qty (seatSelectionDisabled).
       */
      const sectorSource =
        layoutRecord?.sectorMode && typeof layoutRecord.sectorMode === 'object'
          ? String((layoutRecord.sectorMode as Record<string, unknown>).source || '')
          : '';
      const paintHallPreviewSectorSeats =
        hallPreviewSectorCheckout &&
        (sectorSource === 'bolshoi-new-stage-parter-mid' || placements.length < 8);
      if (paintHallPreviewSectorSeats) {
        for (const meta of sectorMode.sectors) {
          let proto: OfferLike | null = null;
          for (const offer of offers) {
            if (sectorNormsMatch(offer.Sector, meta.label)) {
              proto = offer;
              break;
            }
            if (sectorMatchScore(String(offer.Sector ?? ''), meta.label) >= 55) {
              proto = offer;
              break;
            }
          }
          if (!proto) continue;
          const oid = String(proto.Id ?? '');
          if (!oid) continue;
          const list = Array.isArray(proto.SeatList) ? proto.SeatList.map(String) : [];
          for (const hit of nativeSeats) {
            if (!hallPreviewSeatBelongsToSaleSector(hit.sector, meta.label, hit.row)) continue;
            pushPlacement(hit, proto, String(hit.seat ?? ''), list);
          }
        }
      }

      const merged =
        grayHallWhenNoOffers && nativeSeats.length >= 2
          ? mergeGrayHallUnmatchedPlacements(placements, nativeSeats)
          : placements;

      return {
        nativePlacements: merged, unmapped,
      };
    }

    let { placements } = buildSvgNativePlacements(nativeSeats, offers, getPriceKey);
    const mergedNonSector =
      grayHallWhenNoOffers && nativeSeats.length >= 2
        ? mergeGrayHallUnmatchedPlacements(placements, nativeSeats)
        : placements;
    return {
      nativePlacements: mergedNonSector, unmapped,
    };
  }, [
    allowList,
    stageExternalId,
    isGreatCircus,
    listOnly,
    isMaly,
    isVakhtangov,
    isMhtChekhovHall,
    isZoneOnlySector,
    mhtAlias,
    colorForSeat,
    getPriceKey,
    grayHallWhenNoOffers,
    hallPreviewSectorCheckout,
    offers,
    sectorMode.enabled,
    sectorMode.sectors,
    seatSelectionDisabled,
    layoutJson,
    useSvgNative,
    nativeSeats,
  ]);

  const matchedNativeSeatKeys = useMemo(
    () => new Set(nativePlacements.map((p) => p.svgKey)),
    [nativePlacements],
  );

  const sectorSummaries = useMemo(() => {
    const offersBySector = new Map<string, HallOfferRow[]>();
    for (const offer of offers) {
      let key: string | null = null;
      let bestScore = 0;
      for (const meta of sectorMode.sectors) {
        if (sectorNormsMatch(offer.Sector, meta.label)) {
          key = normalizeSectorLabel(meta.label);
          bestScore = 100;
          break;
        }
        /** Театр/МХТ: GetBilet «бельэтаж, левая сторона» ↔ схема «Бельэтаж». */
        const score = sectorMatchScore(String(offer.Sector ?? ''), meta.label);
        if (score > bestScore) {
          bestScore = score;
          key = normalizeSectorLabel(meta.label);
        }
      }
      if (bestScore > 0 && bestScore < 55) key = null;
      if (!key) key = normalizeSectorLabel(offer.Sector);
      if (!key) continue;
      const arr = offersBySector.get(key) ?? [];
      arr.push(offer);
      offersBySector.set(key, arr);
    }

    return sectorMode.sectors.map((meta) => {
      const sectorOffers = offersBySector.get(normalizeSectorLabel(meta.label)) ?? [];
      const prices = sectorOffers.map((offer) => Number(getPriceKey(offer))).filter(Number.isFinite);
      const seatCount = sectorOffers.reduce(
        (sum, offer) => sum + (Array.isArray(offer.SeatList) ? offer.SeatList.length : 0),
        0,
      );
      const maxPrice = prices.length ? Math.max(...prices) : null;
      const minPrice = prices.length ? Math.min(...prices) : null;
      /** Танцпол/фанзона: единая цена = max среди селлеров. */
      const alignToMax = isLuzhnikiConcertFieldZoneLabel(meta.label);
      return {
        meta,
        offers: sectorOffers,
        /** Только живые офферы GetBilet — не снимок pbilet (meta.availableSeats) при пустом API. */
        seatCount,
        minPrice: alignToMax ? maxPrice : minPrice,
        maxPrice,
      };
    });
  }, [getPriceKey, offers, sectorMode.sectors]);

  const sectorSummaryByLabel = useMemo(() => {
    const map = new Map<string, SectorSummary>();
    for (const summary of sectorSummaries) {
      map.set(normalizeSectorLabel(summary.meta.label), summary);
    }
    return map;
  }, [sectorSummaries]);

  /**
   * Вахтангов: родные path-заливки.
   * МХТ: без заливки секторов (только canvas места/sellable).
   */
  const useNativeTheaterSectorPaths = useMemo(() => {
    if (!theaterSectorCheckout) return false;
    if (preferLayoutSeatPositions) return true;
    const curved = sectorMode.sectors.filter((s) => {
      const p = String(s.path || '');
      return /[CcQqSs]/.test(p) || (p.match(/[Ll]/g) || []).length >= 6;
    }).length;
    return curved >= 3;
  }, [theaterSectorCheckout, preferLayoutSeatPositions, sectorMode.sectors]);

  const viewportRef = useRef<HTMLDivElement>(null);
  const hoverProbeRef = useRef<HTMLDivElement>(null);
  const panInnerRef = useRef<HTMLDivElement>(null);
  const layersRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const placementsForHoverRef = useRef<SvgNativePlacement[]>([]);
  const probeSeatHoverRef = useRef<(clientX: number, clientY: number) => void>(() => {});
  const activatePlacementRef = useRef<(p: SvgNativePlacement) => void>(() => {});
  const touchSeatToggleRef = useRef<{ key: string; at: number } | null>(null);
  const touchSeatPressRef = useRef<{ key: string; x: number; y: number } | null>(null);
  const canvasImageRef = useRef<HTMLImageElement | null>(null);
  const hallRasterImageRef = useRef<HTMLImageElement | null>(null);
  const bowlDotsRef = useRef<Float32Array | null>(null);
  const bowlDotsLoadRef = useRef<Promise<void> | null>(null);
  const [canvasImageVersion, setCanvasImageVersion] = useState(0);
  const [hallRasterVersion, setHallRasterVersion] = useState(0);
  const [bowlDotsVersion, setBowlDotsVersion] = useState(0);
  const [fitSize, setFitSize] = useState({ width: 0, height: 0, viewportWidth: 0, viewportHeight: 0 });
  const [fitZoom, setFitZoom] = useState(1);

  const isCoarsePointer = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(pointer: coarse)').matches ||
      navigator.maxTouchPoints > 0 ||
      window.innerWidth < 900
    );
  }, []);

  const [zoom, setZoom] = useState(1);
  const maxZoomMultiplier = useMemo(
    () => parseMaxZoomMultiplier(layoutJson, sectorMode.enabled, isCoarsePointer),
    [isCoarsePointer, layoutJson, sectorMode.enabled],
  );
  const maxZoom = fitZoom * maxZoomMultiplier;
  const clampZoom = useCallback((z: number) => Math.min(maxZoom || 4, Math.max(0.03, z)), [maxZoom]);
  const discreteZoomLevels = useMemo(
    () => {
      const baseMultipliers = sectorMode.enabled
        ? isCoarsePointer
          ? [1, 2, 3, 4, 6, 8, 12, 16, 20, 24]
          : [1, 2, 3, 4, 6, 8, 10, 12]
        : isCoarsePointer
          ? [1, 2, 3, 4, 6, 8, 12, 16, 24, 36]
          : [1, 2, 3, 4, 6, 8];
      const multipliers = baseMultipliers.filter((m) => m <= maxZoomMultiplier + 0.001);
      if (!multipliers.length || multipliers[multipliers.length - 1] < maxZoomMultiplier - 0.001) {
        multipliers.push(maxZoomMultiplier);
      }
      return multipliers.map((multiplier) => fitZoom * multiplier).map(clampZoom);
    },
    [clampZoom, fitZoom, isCoarsePointer, maxZoomMultiplier, sectorMode.enabled],
  );
  const getNextZoomLevel = useCallback((current: number, direction: 1 | -1) => {
    const ordered = [...new Set(discreteZoomLevels.map((level) => Number(level.toFixed(4))))].sort((a, b) => a - b);
    return direction > 0
      ? ordered.find((level) => level > current + 0.01)
      : [...ordered].reverse().find((level) => level < current - 0.01);
  }, [discreteZoomLevels]);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isMapDragging, setIsMapDragging] = useState(false);
  const [mapPreparing, setMapPreparing] = useState(true);
  const [hoverAnchor, setHoverAnchor] = useState<HTMLElement | null>(null);
  const [hoverSeat, setHoverSeat] = useState<HoverSeatInfo | null>(null);
  const [hoverSectorAnchor, setHoverSectorAnchor] = useState<Element | null>(null);
  const [hoverSector, setHoverSector] = useState<SectorSummary | null>(null);
  const [selectedSector, setSelectedSector] = useState<string | null>(null);
  const [sectorPanelCollapsed, setSectorPanelCollapsed] = useState(false);
  const [selectedSeatDetails, setSelectedSeatDetails] = useState<HallSelectedSeat[]>([]);
  const zoomRef = useRef(zoom);
  const fitZoomRef = useRef(1);
  const panRef = useRef(pan);
  const pointersRef = useRef(new Map<number, Point>());
  const suppressMapClickRef = useRef(false);
  const pinchRef = useRef<{
    startDistance: number;
    startZoom: number;
    startPan: Point;
    startMiddle: Point;
  } | null>(null);
  /** Был пинч в жесте — на отпускании снеп к дискретному % (не «рандомный» зум). */
  const pinchActiveRef = useRef(false);
  const dragRef = useRef<{ active: boolean; moved: boolean; id: number; sx: number; sy: number; ox: number; oy: number } | null>(
    null,
  );

  const getLayerBase = useCallback(() => {
    const vp = viewportRef.current;
    const inner = panInnerRef.current;
    const layers = layersRef.current;
    if (!vp || !inner || !layers) return null;
    const vpRect = vp.getBoundingClientRect();
    const innerRect = inner.getBoundingClientRect();
    return {
      x: innerRect.left - vpRect.left + layers.offsetLeft,
      y: innerRect.top - vpRect.top + layers.offsetTop,
      width: layers.offsetWidth,
      height: layers.offsetHeight,
    };
  }, []);

  const getLayerScreenBox = useCallback((): LayerScreenBox | null => {
    const vp = viewportRef.current;
    const layers = layersRef.current;
    if (!vp || !layers) return null;
    const vpRect = vp.getBoundingClientRect();
    const lr = layers.getBoundingClientRect();
    return {
      left: lr.left - vpRect.left,
      top: lr.top - vpRect.top,
      width: layers.offsetWidth,
      height: layers.offsetHeight,
      screenW: lr.width,
      screenH: lr.height,
    };
  }, []);

  const buildPlacementPickCtx = useCallback(
    (mapZoomed: boolean): PlacementPickCtx | null => {
      const vp = viewportRef.current;
      if (!vp) return null;
      return {
        viewport: vp,
        getLayerScreenBox,
        zoom: zoomRef.current,
        placements: placementsForHoverRef.current,
        mapZoomed,
      };
    },
    [getLayerScreenBox],
  );

  const applyCamera = useCallback((nextZoom: number, nextPan: Point) => {
    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoom(nextZoom);
    setPan(nextPan);
  }, []);

  const applyPan = useCallback((nextPan: Point) => {
    panRef.current = nextPan;
    setPan(nextPan);
  }, []);

  const getCenteredPan = useCallback((targetZoom: number) => {
    const vp = viewportRef.current;
    const inner = panInnerRef.current;
    const layers = layersRef.current;
    if (!vp || !inner || !layers) return { x: 0, y: 0 };
    const vpRect = vp.getBoundingClientRect();
    const innerRect = inner.getBoundingClientRect();
    const baseX = innerRect.left - vpRect.left + layers.offsetLeft;
    const baseY = innerRect.top - vpRect.top + layers.offsetTop;
    const lw = layers.offsetWidth;
    const lh = layers.offsetHeight;
    return {
      x: vp.clientWidth / 2 - baseX - (lw * targetZoom) / 2,
      y: vp.clientHeight / 2 - baseY - (lh * targetZoom) / 2,
    };
  }, []);

  const [mobileHintDismissed, setMobileHintDismissed] = useState(false);

  const showSeatInfo = useCallback((anchor: HTMLElement, info: HoverSeatInfo) => {
    setMobileHintDismissed(false);
    setHoverAnchor(anchor);
    setHoverSeat(info);
  }, []);

  const hideSeatInfo = useCallback(() => {
    setHoverAnchor(null);
    setHoverSeat(null);
  }, []);

  const dismissMobileHint = useCallback(() => {
    setMobileHintDismissed(true);
    hideSeatInfo();
  }, [hideSeatInfo]);

  const lastSelectedSeatKey = selectedSeatDetails[selectedSeatDetails.length - 1]?.key ?? '';
  useEffect(() => {
    if (lastSelectedSeatKey) setMobileHintDismissed(false);
  }, [lastSelectedSeatKey]);

  const showSectorInfo = useCallback((anchor: SVGPathElement, sector: SectorSummary) => {
    setHoverSectorAnchor(anchor);
    setHoverSector(sector);
  }, []);

  const hideSectorInfo = useCallback(() => {
    setHoverSectorAnchor(null);
    setHoverSector(null);
  }, []);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    fitZoomRef.current = fitZoom;
  }, [fitZoom]);

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  /**
   * Canvas+цветные sellable как на Лужниках — sectorMode или театр (в т.ч. SVG-fallback без layout).
   * Ширину слоя в px=viewBox не трогаем у театра (см. layersStyle + isStadiumScaleHallLayout).
   */
  const stadiumCanvasEnabled =
    (sectorMode.enabled || theaterSvgSeatCanvas)
    && svgViewBox.width > 100
    && svgViewBox.height > 100;

  /**
   * DOM-SVG без circle-мест: иначе при зуме CSS-transform раздувает родные SVG-круги
   * (скрин 600%), а canvas-saleable упирается в cap — визуальный рассинхрон.
   */
  const svgHtmlForLayer = useMemo(() => {
    /** Театр: места только на canvas — SVG-кружки иначе дают бублики / пропажу grey. */
    if (stadiumCanvasEnabled || theaterSvgSeatCanvas) {
      return stripSvgSeatCirclesForBackdrop(svgHtmlSafe);
    }
    return svgHtmlSafe;
  }, [stadiumCanvasEnabled, theaterSvgSeatCanvas, svgHtmlSafe]);

  /** Растр SVG подложки на canvas готов. */
  const [canvasBackdropReady, setCanvasBackdropReady] = useState(false);
  const [hallRasterReady, setHallRasterReady] = useState(false);
  /**
   * Театр: compositing сразу (места рисует canvas, в т.ч. grey).
   * Стадион: ждём растр чаши.
   */
  const useCanvasCompositing =
    stadiumCanvasEnabled
    && (
      theaterSvgSeatCanvas
      || canvasBackdropReady
      || (useHallBackgroundRaster && hallRasterReady)
    );
  /** Театр: DOM-SVG можно гасить сразу (места на canvas). Стадион — после backdrop. */
  const hideDomSvgForCanvas =
    stadiumCanvasEnabled && (theaterSvgSeatCanvas || canvasBackdropReady || hallRasterReady);

  useEffect(() => {
    if (!useCanvasCompositing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onLost = (ev: Event) => {
      ev.preventDefault();
      canvasImageRef.current = null;
      setCanvasBackdropReady(false);
    };
    canvas.addEventListener('contextlost', onLost);
    return () => canvas.removeEventListener('contextlost', onLost);
  }, [useCanvasCompositing, canvasImageVersion]);

  useEffect(() => {
    if (!stadiumCanvasEnabled || !svgHtmlSafe.trim()) {
      canvasImageRef.current = null;
      setCanvasBackdropReady(false);
      setCanvasImageVersion((v) => v + 1);
      return;
    }

    setCanvasBackdropReady(false);
    canvasImageRef.current = null;

    /** Театр/стадион canvas: без circle-мест в raster (места рисует canvas). */
    let backdropSvg = stripSvgSeatCirclesForBackdrop(svgHtmlSafe);
    /** hallMapLabels в sectorLayer поверх точек — не оставлять те же тексты под кружками. */
    if (hallMapLabels.length > 0) {
      backdropSvg = stripSvgSectorLabelsForBackdrop(backdropSvg);
    }
    // Give small vector plans enough backing pixels for Retina and seat focus.
    backdropSvg = capSvgIntrinsicRasterSize(backdropSvg, undefined, compactEdge ? 2048 : 0);
    const blob = new Blob([backdropSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    let cancelled = false;

    const finalizeBackdrop = () => {
      if (cancelled) return;
      setCanvasImageVersion((v) => v + 1);
    };

    img.onload = () => {
      if (cancelled) return;
      const ok = img.naturalWidth > 0 && img.naturalHeight > 0;
      if (ok) {
        canvasImageRef.current = img;
        setCanvasBackdropReady(true);
      } else {
        canvasImageRef.current = null;
        setCanvasBackdropReady(false);
      }
      finalizeBackdrop();
    };
    img.onerror = () => {
      if (cancelled) return;
      canvasImageRef.current = null;
      setCanvasBackdropReady(false);
      finalizeBackdrop();
    };
    img.src = url;

    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
      if (canvasImageRef.current === img) canvasImageRef.current = null;
      setCanvasBackdropReady(false);
    };
  }, [compactEdge, hallMapLabels.length, stadiumCanvasEnabled, svgHtmlSafe]);

  useEffect(() => {
    if (!useHallBackgroundRaster || !hallBackgroundRasterUrl) {
      hallRasterImageRef.current = null;
      setHallRasterReady(false);
      setHallRasterVersion((v) => v + 1);
      return;
    }

    hallRasterImageRef.current = null;
    setHallRasterReady(false);
    const img = new Image();
    img.decoding = 'async';
    let cancelled = false;

    const finalize = () => {
      if (cancelled) return;
      setHallRasterVersion((v) => v + 1);
    };

    img.onload = () => {
      if (cancelled) return;
      const ok = img.naturalWidth > 0 && img.naturalHeight > 0;
      hallRasterImageRef.current = ok ? img : null;
      setHallRasterReady(ok);
      finalize();
    };
    img.onerror = () => {
      if (cancelled) return;
      hallRasterImageRef.current = null;
      setHallRasterReady(false);
      finalize();
    };
    img.src = hallBackgroundRasterUrl;

    return () => {
      cancelled = true;
      if (hallRasterImageRef.current === img) hallRasterImageRef.current = null;
    };
  }, [hallBackgroundRasterUrl, useHallBackgroundRaster]);

  useEffect(() => {
    if (!activeOfferId || selectedSeats.length === 0) {
      setSelectedSeatDetails((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    if (!parentSelectedSeats || parentSelectedSeats.length === 0) return;
    setSelectedSeatDetails((prev) => (prev.length > 0 ? prev : parentSelectedSeats));
  }, [activeOfferId, selectedSeats.length, parentSelectedSeats]);

  useEffect(() => {
    setSectorPanelCollapsed(false);
  }, [selectedSector]);

  useEffect(() => {
    setMapPreparing(true);
  }, [hallSvgHtml, stadiumCanvasEnabled, svgHtmlSafe, variant]);

  useEffect(() => {
    if (stadiumCanvasEnabled && useCanvasCompositing) {
      setMapPreparing(false);
      return;
    }
    const timeout = window.setTimeout(() => {
      setMapPreparing(false);
    }, stadiumCanvasEnabled ? 900 : 280);
    return () => window.clearTimeout(timeout);
  }, [canvasImageVersion, hallRasterVersion, hallSvgHtml, stadiumCanvasEnabled, svgHtmlSafe, useCanvasCompositing, variant]);

  const applyFit = useCallback((resetPan: boolean) => {
    const vp = viewportRef.current;
    const layers = layersRef.current;
    if (!vp || !layers) return;
    const vw = vp.clientWidth;
    const vh = vp.clientHeight;
    const lw = layers.offsetWidth;
    const lh = layers.offsetHeight;
    if (lw < 8 || lh < 8) return;
    const margin = 10;
    const zx = (vw - margin * 2) / lw;
    const zy = (vh - margin * 2) / lh;
    const fit = Math.min(1, zx, zy, compactEdge ? compactEdge / Math.max(lw, lh) : 1);
    setFitZoom(fit);
    if (showSeatPins) {
      const width = lw * fit;
      const height = lh * fit;
      setFitSize(prev => prev.width === width && prev.height === height &&
        prev.viewportWidth === vw && prev.viewportHeight === vh
        ? prev : { width, height, viewportWidth: vw, viewportHeight: vh });
    }
    const recenter = resetPan || (compactEdge && zoomRef.current <= fitZoomRef.current + 0.01);
    if (recenter || zoomRef.current < fit) {
      applyCamera(fit, recenter ? getCenteredPan(fit) : panRef.current);
    }
  }, [applyCamera, compactEdge, getCenteredPan, showSeatPins]);

  const startPinchIfReady = useCallback(() => {
    const points = [...pointersRef.current.values()];
    if (points.length < 2) {
      pinchRef.current = null;
      return;
    }
    const [a, b] = points;
    pinchRef.current = {
      startDistance: Math.max(1, pointDistance(a, b)),
      startZoom: zoomRef.current,
      startPan: panRef.current,
      startMiddle: pointMiddle(a, b),
    };
    pinchActiveRef.current = true;
    dragRef.current = null;
  }, []);

  /** После пинча — ближайший уровень из +/- кнопок, центр viewport сохраняем. */
  const snapZoomToNearestLevel = useCallback(() => {
    const levels = discreteZoomLevels;
    if (!levels.length) return;
    const z = zoomRef.current;
    let best = levels[0];
    let bestD = Math.abs(best - z);
    for (let i = 1; i < levels.length; i += 1) {
      const level = levels[i];
      const d = Math.abs(level - z);
      if (d < bestD) {
        best = level;
        bestD = d;
      }
    }
    if (bestD < 0.0005) return;
    const vp = viewportRef.current;
    const base = getLayerBase();
    if (!vp || !base) {
      applyCamera(best, panRef.current);
      return;
    }
    const currentZoom = Math.max(0.001, z);
    const focusX = vp.clientWidth / 2;
    const focusY = vp.clientHeight / 2;
    const layerX = (focusX - base.x - panRef.current.x) / currentZoom;
    const layerY = (focusY - base.y - panRef.current.y) / currentZoom;
    if (best <= fitZoom + 0.01) {
      setSelectedSector(null);
      applyCamera(best, getCenteredPan(best));
      return;
    }
    applyCamera(best, {
      x: focusX - base.x - layerX * best,
      y: focusY - base.y - layerY * best,
    });
  }, [applyCamera, discreteZoomLevels, fitZoom, getCenteredPan, getLayerBase]);

  const applyPinchGesture = useCallback(() => {
    const pinch = pinchRef.current;
    if (!pinch) return;
    const vp = viewportRef.current;
    const base = getLayerBase();
    if (!vp || !base) return;
    const points = [...pointersRef.current.values()];
    if (points.length < 2) return;
    const [a, b] = points;
    const dist = Math.max(1, pointDistance(a, b));
    const middle = pointMiddle(a, b);
    const vpRect = vp.getBoundingClientRect();
    const startZoom = Math.max(0.001, pinch.startZoom);
    const nextZoom = clampZoom(pinch.startZoom * (dist / pinch.startDistance));
    const layerX = (pinch.startMiddle.x - vpRect.left - base.x - pinch.startPan.x) / startZoom;
    const layerY = (pinch.startMiddle.y - vpRect.top - base.y - pinch.startPan.y) / startZoom;
    applyCamera(nextZoom, {
      x: middle.x - vpRect.left - base.x - layerX * nextZoom,
      y: middle.y - vpRect.top - base.y - layerY * nextZoom,
    });
  }, [applyCamera, clampZoom, getLayerBase]);

  const onPointerDownPan = useCallback((e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-sector-panel="true"]')) return;
    if ((e.target as HTMLElement).closest('[data-seat-dot="true"]')) return;
    if ((e.target as HTMLElement).closest('[data-sector-path="true"]') && zoomRef.current <= fitZoomRef.current + 0.01) return;
    hideSeatInfo();
    hideSectorInfo();
    if (e.button !== 0 && e.pointerType !== 'touch') return;
    if (e.pointerType === 'touch') e.preventDefault();
    const t = e.currentTarget as HTMLElement;
    t.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragRef.current = {
      active: true,
      moved: false,
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      ox: panRef.current.x,
      oy: panRef.current.y,
    };
    setIsMapDragging(true);
    if (pointersRef.current.size >= 2) startPinchIfReady();
  }, [hideSeatInfo, hideSectorInfo, startPinchIfReady]);

  const onPointerMovePan = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType === 'touch') e.preventDefault();
      if (pointersRef.current.has(e.pointerId)) {
        pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (pointersRef.current.size >= 2 && pinchRef.current) {
        suppressMapClickRef.current = true;
        applyPinchGesture();
        hideSeatInfo();
        return;
      }
      const d = dragRef.current;
      if (d?.active && e.pointerId === d.id) {
        const dx = e.clientX - d.sx;
        const dy = e.clientY - d.sy;
        if (!d.moved && Math.hypot(dx, dy) < 4) {
          probeSeatHoverRef.current(e.clientX, e.clientY);
          return;
        }
        d.moved = true;
        suppressMapClickRef.current = true;
        hideSeatInfo();
        applyPan({
          x: d.ox + dx,
          y: d.oy + dy,
        });
        return;
      }
      if (!d?.moved && pointersRef.current.size <= 1) {
        probeSeatHoverRef.current(e.clientX, e.clientY);
      }
    },
    [applyPan, applyPinchGesture, hideSeatInfo],
  );

  const focusLayerPoint = useCallback((layerX: number, layerY: number, targetZoom: number, sectorLabel?: string) => {
    const vp = viewportRef.current;
    const base = getLayerBase();
    if (!vp || !base) return;
    const panelOffset = vp.clientWidth >= 760 ? Math.min(390, vp.clientWidth * 0.38) : 0;
    const targetScreenX = panelOffset + (vp.clientWidth - panelOffset) / 2;
    const targetScreenY = vp.clientHeight / 2;
    if (sectorLabel) setSelectedSector(normalizeSectorLabel(sectorLabel));
    applyCamera(targetZoom, {
      x: targetScreenX - base.x - layerX * targetZoom,
      y: targetScreenY - base.y - layerY * targetZoom,
    });
  }, [applyCamera, getLayerBase]);

  const focusClickPoint = useCallback((clientX: number, clientY: number) => {
    const vp = viewportRef.current;
    const base = getLayerBase();
    if (!vp || !base) return;
    const vpRect = vp.getBoundingClientRect();
    const currentZoom = Math.max(0.001, zoomRef.current);
    const layerX = (clientX - vpRect.left - base.x - panRef.current.x) / currentZoom;
    const layerY = (clientY - vpRect.top - base.y - panRef.current.y) / currentZoom;
    const nextZoom = getNextZoomLevel(currentZoom, 1);
    if (typeof nextZoom !== 'number') return;
    setSelectedSector(null);
    focusLayerPoint(layerX, layerY, nextZoom);
  }, [focusLayerPoint, getLayerBase, getNextZoomLevel]);

  const endPan = useCallback((e: React.PointerEvent) => {
    const wasPinching = pointersRef.current.size >= 2;
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (wasPinching && pointersRef.current.size === 1) {
      const [id, pt] = [...pointersRef.current.entries()][0];
      dragRef.current = {
        active: true,
        moved: true,
        id,
        sx: pt.x,
        sy: pt.y,
        ox: panRef.current.x,
        oy: panRef.current.y,
      };
      suppressMapClickRef.current = true;
      window.setTimeout(() => {
        suppressMapClickRef.current = false;
      }, 0);
    }
    const d = dragRef.current;
    const clicked = d && e.pointerId === d.id && !d.moved;
    const moved = Boolean(d && e.pointerId === d.id && d.moved);
    if (d && e.pointerId === d.id) dragRef.current = null;
    if (moved) {
      window.setTimeout(() => {
        suppressMapClickRef.current = false;
      }, 0);
    }
    if (pointersRef.current.size === 0) {
      setIsMapDragging(false);
      if (pinchActiveRef.current) {
        pinchActiveRef.current = false;
        snapZoomToNearestLevel();
      }
    }
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* */
    }
    if (clicked && !(e.target as HTMLElement).closest('[data-seat-dot="true"]')) {
      const mapZoomedNow = zoomRef.current > fitZoomRef.current + 0.01;
      const pickCtx = buildPlacementPickCtx(mapZoomedNow);
      if (
        pickCtx
        && mapZoomedNow
        && (stadiumCanvasEnabled || sectorMode.enabled)
        && !hallPreviewSectorCheckout
        && !seatSelectionDisabled
      ) {
        const picked = findNearestSellablePlacement(e.clientX, e.clientY, pickCtx);
        if (picked) {
          activatePlacementRef.current(picked);
          return;
        }
      }
      if (
        !(e.target as HTMLElement).closest('button')
        && !(e.target as HTMLElement).closest('[data-sector-path="true"]')
      ) {
        focusClickPoint(e.clientX, e.clientY);
      }
    }
  }, [
    buildPlacementPickCtx,
    fitZoom,
    focusClickPoint,
    hallPreviewSectorCheckout,
    seatSelectionDisabled,
    sectorMode.enabled,
    snapZoomToNearestLevel,
    stadiumCanvasEnabled,
  ]);

  useEffect(() => {
    applyFit(true);
    const raf = requestAnimationFrame(() => applyFit(true));
    return () => cancelAnimationFrame(raf);
  }, [hallSvgHtml, svgHtmlSafe, applyFit, variant]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => applyFit(false));
    ro.observe(el);
    return () => ro.disconnect();
  }, [applyFit]);

  const focusSector = useCallback((sector: SectorSummary) => {
    setSectorPanelCollapsed(false);
    const vp = viewportRef.current;
    const layers = layersRef.current;
    if (!vp || !layers) {
      setSelectedSector(normalizeSectorLabel(sector.meta.label));
      return;
    }

    /**
     * Камера на места именно этого сектора, не на весь ярус.
     * Центр — среднее мест (у кольца AABB уезжает в арену).
     * Зум — чтобы сектор влез в видимую область, не maxZoom.
     */
    const exactSeats = nativeSeats.filter((seat) => sectorNormsMatch(seat.sector, sector.meta.label));
    const focusSeats = exactSeats.length >= 2
      ? exactSeats
      : theaterSectorCheckout
        ? nativeSeats.filter(
            (seat) =>
              theaterLevelFillGroup(seat.sector).key === theaterLevelFillGroup(sector.meta.label).key,
          )
        : exactSeats;
    if (focusSeats.length >= 2) {
      let minXp = Infinity;
      let minYp = Infinity;
      let maxXp = -Infinity;
      let maxYp = -Infinity;
      let sumX = 0;
      let sumY = 0;
      for (const seat of focusSeats) {
        minXp = Math.min(minXp, seat.xPct);
        minYp = Math.min(minYp, seat.yPct);
        maxXp = Math.max(maxXp, seat.xPct);
        maxYp = Math.max(maxYp, seat.yPct);
        sumX += seat.xPct;
        sumY += seat.yPct;
      }
      const n = focusSeats.length;
      const centerX = (sumX / n / 100) * layers.offsetWidth;
      const centerY = (sumY / n / 100) * layers.offsetHeight;
      const bw = ((maxXp - minXp) / 100) * layers.offsetWidth;
      const bh = ((maxYp - minYp) / 100) * layers.offsetHeight;
      const panelOffset = vp.clientWidth >= 760 ? Math.min(390, vp.clientWidth * 0.38) : 0;
      const viewW = Math.max(160, vp.clientWidth - panelOffset);
      const viewH = Math.max(160, vp.clientHeight);
      const fitSector = Math.min((viewW * 0.72) / Math.max(bw, 12), (viewH * 0.72) / Math.max(bh, 12));
      const z = clampZoom(Math.min(Math.max(fitSector, fitZoom * 1.35), fitZoom * 3));
      focusLayerPoint(centerX, centerY, z, sector.meta.label);
      return;
    }

    const bbox = pathBBox(sector.meta.path);
    if (!bbox) {
      setSelectedSector(normalizeSectorLabel(sector.meta.label));
      return;
    }
    const midX = (bbox.minX + bbox.maxX) / 2;
    const midY = (bbox.minY + bbox.maxY) / 2;
    const centerX = ((midX - svgViewBox.minX) / Math.max(1e-6, svgViewBox.width)) * layers.offsetWidth;
    const centerY = ((midY - svgViewBox.minY) / Math.max(1e-6, svgViewBox.height)) * layers.offsetHeight;
    const bw = ((bbox.maxX - bbox.minX) / Math.max(1e-6, svgViewBox.width)) * layers.offsetWidth;
    const bh = ((bbox.maxY - bbox.minY) / Math.max(1e-6, svgViewBox.height)) * layers.offsetHeight;
    const panelOffset = vp.clientWidth >= 760 ? Math.min(390, vp.clientWidth * 0.38) : 0;
    const viewW = Math.max(160, vp.clientWidth - panelOffset);
    const viewH = Math.max(160, vp.clientHeight);
    const fitSector = Math.min((viewW * 0.72) / Math.max(bw, 12), (viewH * 0.72) / Math.max(bh, 12));
    const z = clampZoom(Math.min(Math.max(fitSector, fitZoom * 1.35), fitZoom * 3));
    focusLayerPoint(centerX, centerY, z, sector.meta.label);
  }, [
    clampZoom,
    fitZoom,
    focusLayerPoint,
    nativeSeats,
    svgViewBox.height,
    svgViewBox.minX,
    svgViewBox.minY,
    svgViewBox.width,
    theaterSectorCheckout,
  ]);

  useEffect(() => {
    if (!ownSeatsFocusNonce) return;
    const timer = window.setTimeout(() => {
      const vp = viewportRef.current;
      const layers = layersRef.current;
      if (!vp || !layers || layers.offsetWidth < 8 || layers.offsetHeight < 8) return;
      const own = nativePlacements.filter((p) => p.ownOffer && !p.previewOnly);
      if (own.length === 0) return;
      let minXp = Infinity;
      let minYp = Infinity;
      let maxXp = -Infinity;
      let maxYp = -Infinity;
      for (const seat of own) {
        minXp = Math.min(minXp, seat.xPct);
        minYp = Math.min(minYp, seat.yPct);
        maxXp = Math.max(maxXp, seat.xPct);
        maxYp = Math.max(maxYp, seat.yPct);
      }
      const pad = own.length <= 4 ? 10 : 6;
      minXp = Math.max(0, minXp - pad);
      minYp = Math.max(0, minYp - pad);
      maxXp = Math.min(100, maxXp + pad);
      maxYp = Math.min(100, maxYp + pad);
      const spanX = Math.max(8, maxXp - minXp);
      const spanY = Math.max(8, maxYp - minYp);
      const boxW = (spanX / 100) * layers.offsetWidth;
      const boxH = (spanY / 100) * layers.offsetHeight;
      const fit = Math.min(vp.clientWidth / Math.max(1, boxW), vp.clientHeight / Math.max(1, boxH)) * 0.78;
      const targetZoom = clampZoom(Math.max(fitZoom * 1.45, Math.min(fit, maxZoom)));
      const centerX = (((minXp + maxXp) / 2) / 100) * layers.offsetWidth;
      const centerY = (((minYp + maxYp) / 2) / 100) * layers.offsetHeight;
      focusLayerPoint(centerX, centerY, targetZoom);
    }, variant === 'dialog' ? 280 : 120);
    return () => window.clearTimeout(timer);
  }, [
    clampZoom,
    fitZoom,
    focusLayerPoint,
    maxZoom,
    nativePlacements,
    ownHighlightPriceKey,
    ownSeatsFocusNonce,
    variant,
  ]);

  // «Выгодное предложение»: компактная подсказка — выезжает один раз, уезжает, закрывается.
  const [ownHintLeaving, setOwnHintLeaving] = useState(false);
  const ownHintShown = Boolean(ownHintBanner);

  useEffect(() => {
    if (!ownHintShown) {
      setOwnHintLeaving(false);
      return;
    }
    setOwnHintLeaving(false);
    const auto = window.setTimeout(() => setOwnHintLeaving(true), 6000);
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest('[data-own-hint="true"]')) return;
      setOwnHintLeaving(true);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.clearTimeout(auto);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [ownHintShown]);

  useEffect(() => {
    if (!ownHintLeaving || !ownHintShown) return;
    const t = window.setTimeout(() => onOwnHintDismiss?.(), 360);
    return () => window.clearTimeout(t);
  }, [ownHintLeaving, ownHintShown, onOwnHintDismiss]);

  const stepZoom = useCallback((direction: 1 | -1) => {
    const current = zoomRef.current;
    const next = getNextZoomLevel(current, direction);
    if (typeof next !== 'number') return;
    if (next <= fitZoom + 0.01) {
      setSelectedSector(null);
      applyCamera(next, getCenteredPan(next));
      return;
    }
    const vp = viewportRef.current;
    const base = getLayerBase();
    if (!vp || !base) {
      applyCamera(next, panRef.current);
      return;
    }
    const currentZoom = Math.max(0.001, zoomRef.current);
    const focusX = vp.clientWidth / 2;
    const focusY = vp.clientHeight / 2;
    const layerX = (focusX - base.x - panRef.current.x) / currentZoom;
    const layerY = (focusY - base.y - panRef.current.y) / currentZoom;
    focusLayerPoint(layerX, layerY, next);
  }, [applyCamera, fitZoom, focusLayerPoint, getCenteredPan, getLayerBase, getNextZoomLevel]);

  const resetSectorFocus = useCallback(() => {
    setSelectedSector(null);
    applyCamera(fitZoom, getCenteredPan(fitZoom));
  }, [applyCamera, fitZoom, getCenteredPan]);

  const zoomPctLabel = Math.max(1, Math.round((zoom / Math.max(0.001, fitZoom)) * 100));
  const selectedPrices = selectedSeatDetails.map((d) => Number(d.priceKey)).filter(Number.isFinite);
  const selectedTotal = selectedPrices.reduce((sum, price) => sum + price, 0);
  const selectedPlacesText = formatSelectedPlacesDetailed(selectedSeatDetails, selectedSeats, selectedOffer?.Row);
  const selectedSectors = new Set(selectedSeatDetails.map((d) => d.sector).filter(Boolean));
  const selectedPriceKeys = new Set(selectedSeatDetails.map((d) => d.priceKey).filter(Boolean));
  const selectionMetaText =
    selectedSeatDetails.length === 0
      ? ''
      : `${selectedSectors.size === 1 ? [...selectedSectors][0] : 'Несколько зон'} · ${
          selectedPriceKeys.size === 1 ? `цена за место ${formatRub(Number([...selectedPriceKeys][0]))}` : 'разные цены'
        }`;
  const updateSelectedDetails = useCallback((detail: HallSelectedSeat, available: string[]) => {
    setSelectedSeatDetails((prev) => {
      if (!available.includes(detail.seat)) return prev;
      const next = prev.some((d) => d.key === detail.key)
        ? prev.filter((d) => d.key !== detail.key)
        : [...prev, detail];
      onSelectionChange?.(next);
      return next;
    });
  }, [onSelectionChange]);

  const setCategoryOfferQty = useCallback(
    (offer: OfferLike, targetQty: number) => {
      const oid = String(offer.Id ?? '');
      const seats = Array.isArray(offer.SeatList) ? offer.SeatList.map(String) : [];
      const priceKey = getPriceKey(offer);
      const rowLabel = String(offer.Row ?? '');
      const sectorLabel = String(offer.Sector ?? selectedSector ?? '');
      const prefix = `${oid}|${rowLabel}|`;
      const clamped = Math.max(0, Math.min(targetQty, seats.length));
      setSelectedSeatDetails((prev) => {
        const kept = prev.filter((d) => !d.key.startsWith(prefix));
        const next = [...kept];
        for (let i = 0; i < clamped; i++) {
          const seat = seats[i];
          next.push({
            key: selectionSeatKey(oid, rowLabel, seat),
            offerId: oid,
            sector: sectorLabel,
            row: rowLabel,
            seat,
            priceKey,
          });
        }
        onSelectionChange?.(next);
        return next;
      });
    },
    [getPriceKey, onSelectionChange, selectedSector],
  );

  /** Танцпол/фанзона / Большой сектор: qty из всех офферов зоны, цена = max среди селлеров. */
  const setFieldZoneQty = useCallback(
    (
      sectorOffers: OfferLike[],
      targetQty: number,
      alignPrice: number,
      sectorLabel: string,
      maxCap?: number,
      opts?: { boxWhole?: boolean },
    ) => {
      const asBox = opts?.boxWhole === true;
      const priceKey = String(alignPrice);
      const sectorNorm = normalizeSectorLabel(sectorLabel);
      const sorted = [...sectorOffers]
        .filter((o) => Array.isArray(o.SeatList) && o.SeatList.length > 0)
        .sort((a, b) => Number(getPriceKey(b)) - Number(getPriceKey(a)));
      const totalSeats = sorted.reduce((sum, o) => sum + (o.SeatList?.length ?? 0), 0);
      const cap =
        Number.isFinite(maxCap) && (maxCap as number) > 0
          ? Math.min(totalSeats, maxCap as number)
          : totalSeats;
      /** Ложа целиком — всегда все места, цена потом считается один раз за зону. */
      const clamped = asBox ? cap : Math.max(0, Math.min(targetQty, cap));
      setSelectedSeatDetails((prev) => {
        const kept = prev.filter((d) => normalizeSectorLabel(d.sector) !== sectorNorm);
        const next = [...kept];
        let remaining = clamped;
        let priced = false;
        for (const offer of sorted) {
          if (remaining <= 0) break;
          const oid = String(offer.Id ?? '');
          const seats = (offer.SeatList ?? []).map(String);
          const rowLabel = String(offer.Row ?? '');
          for (const seat of seats) {
            if (remaining <= 0) break;
            /** В ложе целиком цена только на первом слоте — иначе 8× прайс ложи. */
            const slotPrice = asBox ? (priced ? '0' : priceKey) : priceKey;
            if (asBox) priced = true;
            next.push({
              key: selectionSeatKey(oid, rowLabel, seat),
              offerId: oid,
              sector: sectorLabel,
              row: rowLabel,
              seat,
              priceKey: slotPrice,
              zoneOnly: hallPreviewSectorCheckout,
              boxWhole: asBox,
            });
            remaining -= 1;
          }
        }
        onSelectionChange?.(next);
        return next;
      });
    },
    [getPriceKey, hallPreviewSectorCheckout, onSelectionChange],
  );

  activatePlacementRef.current = (p: SvgNativePlacement) => {
    if (hallPreviewSectorCheckout || seatSelectionDisabled) return;
    if (sectorMode.enabled && zoomRef.current <= fitZoomRef.current + 0.01) return;
    /** Price-filter: pick идёт через placementsForHoverRef (уже отфильтрован). */
    const seatInfo: HallSelectedSeat = {
      key: p.key,
      offerId: p.offerId,
      sector: p.sectorLabel,
      row: p.rowLabel,
      seat: p.seat,
      priceKey: p.priceKey,
    };
    updateSelectedDetails(seatInfo, p.available);
    if (!onSelectionChange) onToggleSeat(p.offerId, p.seat, p.available);
  };

  const clearSelection = useCallback(() => {
    setSelectedSeatDetails([]);
    hideSeatInfo();
    onSelectionChange?.([]);
    onClearSelection?.();
  }, [hideSeatInfo, onClearSelection, onSelectionChange]);

  const selectedSectorSummary = selectedSector ? sectorSummaryByLabel.get(selectedSector) ?? null : null;
  const categoryDefaultPreviewUrl = useMemo(() => {
    if (!layoutJson || typeof layoutJson !== 'object') return null;
    const d = (layoutJson as Record<string, unknown>).categoryCheckoutDefaults;
    if (!d || typeof d !== 'object') return null;
    const url = String((d as Record<string, unknown>).previewImageUrl ?? '').trim();
    return url || null;
  }, [layoutJson]);
  const selectedSectorPreviewUrl = useMemo(() => {
    if (!selectedSectorSummary) return null;
    return resolveHallPreviewImageUrl(selectedSectorSummary.meta.previewImageUrl, [
      categoryDefaultPreviewUrl,
      categoryPreviewImageUrl,
    ]);
  }, [selectedSectorSummary, categoryDefaultPreviewUrl, categoryPreviewImageUrl]);
  const categoryModalSelectedCount = useMemo(() => {
    if (!selectedSectorSummary) return 0;
    const sectorNorm = normalizeSectorLabel(selectedSectorSummary.meta.label);
    return selectedSeatDetails.filter((d) => normalizeSectorLabel(d.sector) === sectorNorm).length;
  }, [selectedSeatDetails, selectedSectorSummary]);

  /**
   * VIP-ложа слева: одна ложа = один заказ целиком. При открытии сразу
   * все места зоны, без ±; в сумме — одна цена за ложу.
   */
  useEffect(() => {
    if (!selectedSectorSummary?.meta.boxWhole) return;
    if (selectedSectorSummary.maxPrice == null) return;
    const cap = Math.max(
      selectedSectorSummary.seatCount,
      selectedSectorSummary.meta.maxQuantity ?? 0,
    );
    if (cap <= 0) return;
    const sectorNorm = normalizeSectorLabel(selectedSectorSummary.meta.label);
    const inZone = selectedSeatDetails.filter((d) => normalizeSectorLabel(d.sector) === sectorNorm);
    const complete =
      inZone.length === cap && inZone.every((d) => d.boxWhole) && inZone.some((d) => Number(d.priceKey) > 0);
    if (complete) return;
    setFieldZoneQty(
      selectedSectorSummary.offers,
      cap,
      selectedSectorSummary.maxPrice,
      selectedSectorSummary.meta.label,
      cap,
      { boxWhole: true },
    );
  }, [selectedSectorSummary, selectedSeatDetails, setFieldZoneQty]);

  const categoryModalSelectedTotal = useMemo(() => {
    if (!selectedSectorSummary) return 0;
    /** Ложа целиком — одна цена за ложу, даже если в выборе все 8 мест. */
    if (selectedSectorSummary.meta.boxWhole && selectedSectorSummary.maxPrice != null) {
      const sectorNorm = normalizeSectorLabel(selectedSectorSummary.meta.label);
      const has = selectedSeatDetails.some((d) => normalizeSectorLabel(d.sector) === sectorNorm);
      return has ? selectedSectorSummary.maxPrice : 0;
    }
    const sectorNorm = normalizeSectorLabel(selectedSectorSummary.meta.label);
    return selectedSeatDetails
      .filter((d) => normalizeSectorLabel(d.sector) === sectorNorm)
      .reduce((sum, d) => {
        const price = Number(d.priceKey);
        return Number.isFinite(price) ? sum + price : sum;
      }, 0);
  }, [selectedSeatDetails, selectedSectorSummary]);
  const mapZoomed = zoom > fitZoom + 0.01;

  useEffect(() => {
    bowlDotsRef.current = null;
    bowlDotsLoadRef.current = null;
    setBowlDotsVersion((v) => v + 1);
  }, [hallBackgroundDotsUrl, useHallBackgroundRaster]);

  useEffect(() => {
    if (!useHallBackgroundRaster || !hallBackgroundDotsUrl) return;
    if (!mapZoomed) return;
    if (bowlDotsRef.current || bowlDotsLoadRef.current) return;

    let cancelled = false;
    const req = fetch(hallBackgroundDotsUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`dots ${response.status}`);
        const ct = response.headers.get('content-type') || '';
        if (ct.includes('text/html')) throw new Error('dots html fallback');
        return response.arrayBuffer();
      })
      .then((buffer) => {
        if (cancelled || buffer.byteLength < 100_000) return;
        bowlDotsRef.current = new Float32Array(buffer);
        setBowlDotsVersion((v) => v + 1);
      })
      .catch(() => {
        /* PNG остаётся, пока нет vector dots */
      })
      .finally(() => {
        if (bowlDotsLoadRef.current === req) bowlDotsLoadRef.current = null;
      });
    bowlDotsLoadRef.current = req;

    return () => {
      cancelled = true;
      if (bowlDotsLoadRef.current === req) bowlDotsLoadRef.current = null;
    };
  }, [hallBackgroundDotsUrl, useHallBackgroundRaster, mapZoomed]);
  const selectedSectorOffers = useMemo(
    () => (selectedSectorSummary ? sortOffersForGrid(selectedSectorSummary.offers) : []),
    [selectedSectorSummary],
  );
  const selectedSectorOffersWithSeats = useMemo(
    () => selectedSectorOffers.filter((offer) => Array.isArray(offer.SeatList) && offer.SeatList.length > 0),
    [selectedSectorOffers],
  );
  const categoryModalRowsLabel = useMemo(() => {
    if (!selectedSectorSummary) return '';
    const rows = [
      ...new Set(
        selectedSectorOffersWithSeats
          .map((offer) => String(offer.Row ?? '').trim())
          .filter(Boolean),
      ),
    ];
    return rows.join(', ');
  }, [selectedSectorSummary, selectedSectorOffersWithSeats]);
  const zoneQuantityCheckout = Boolean(
    selectedSectorSummary && isZoneOnlySector(selectedSectorSummary.meta.label),
  );
  /** Единый qty по сектору (танцпол / Большой hallPreview): без выбора ряда/места. */
  const sectorQtyCheckout = hallPreviewSectorCheckout || zoneQuantityCheckout;
  /**
   * Продажа зонами неочевидна: человек ищет конкретное место, не находит и
   * уходит. Подсказка висит на схеме, пока её не закроют (решение запоминаем).
   */
  const [zoneHintDismissed, setZoneHintDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(ZONE_HINT_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const dismissZoneHint = useCallback(() => {
    setZoneHintDismissed(true);
    try {
      window.localStorage.setItem(ZONE_HINT_STORAGE_KEY, '1');
    } catch {
      /* приватный режим */
    }
  }, []);
  const showZoneHint = hallPreviewSectorCheckout && !zoneHintDismissed && !selectedSectorSummary;
  /**
   * Большой: предзаказ без даты старта продаж (её могут сдвинуть).
   * Сектор — места внутри, ряд и место в письме с билетом.
   * Ложа целиком — состав мест известен, билеты после выкупа на старте продаж.
   */
  const sectorPreorderNote = useCallback(
    (sector: SectorSummary) => {
      if (prepaidNutcracker) return PREORDER_TERMS;
      if (!hallPreviewSectorCheckout) return null;
      if (sector.meta.boxWhole) {
        return 'Ложа целиком, места известны. Билеты пришлём после старта продаж.';
      }
      return 'Гарантируем места в секторе. Ряд и место пришлём с билетами.';
    },
    [hallPreviewSectorCheckout, prepaidNutcracker],
  );
  const sectorAvailabilityLabel = useCallback(
    (sector: SectorSummary) => {
      if (prepaidNutcracker) return 'Категория предзаказа';
      if (sector.seatCount <= 0) return 'Нет мест в наличии';
      if (!hallPreviewSectorCheckout) return `${sector.seatCount} свободных мест`;
      if (sector.meta.boxWhole) {
        const n = sector.seatCount;
        return n > 0 ? `Ложа целиком · ${n} мест` : 'Ложа целиком';
      }
      const cap = sector.meta.maxQuantity;
      const limit = cap && cap > 0 ? Math.min(cap, sector.seatCount) : sector.seatCount;
      return `В секторе до ${limit} билетов`;
    },
    [hallPreviewSectorCheckout, prepaidNutcracker],
  );
  const useCategoryQtyUi = pbiletCategoryCheckout || sectorQtyCheckout;
  const sectorQtyCap = useMemo(() => {
    if (!selectedSectorSummary) return 0;
    const seats = selectedSectorSummary.seatCount;
    const maxQ = selectedSectorSummary.meta.maxQuantity;
    /** Большой hallPreview: лимит из sectorMode.maxQuantity (оффер SeatList может быть короче до expand). */
    if (hallPreviewSectorCheckout && maxQ != null && maxQ > 0) return maxQ;
    if (maxQ != null && maxQ > 0) return Math.min(seats, maxQ);
    return seats;
  }, [hallPreviewSectorCheckout, selectedSectorSummary]);

  /**
   * На обзоре: pbilet category — только полигоны.
   * Театр (Вахтангов и др.): места всегда видны на 100% — иначе «пустой зал» и ощущение, что билетов нет.
   */
  const visibleNativePlacements = useMemo(() => {
    if (pbiletCategoryCheckout && sectorMode.enabled) return [];
    if (!sectorMode.enabled) return nativePlacements;
    return nativePlacements;
  }, [nativePlacements, pbiletCategoryCheckout, sectorMode.enabled]);

  const activePriceKeySet = useMemo(() => {
    if (!activePriceKeys || activePriceKeys.length === 0) return null;
    return new Set(activePriceKeys.map((k) => String(Number.isFinite(Number(k)) ? Number(k) : k)));
  }, [activePriceKeys]);

  const seatPassesPriceFilter = useCallback(
    (pk: string) => {
      if (!activePriceKeySet) return true;
      const n = Number(pk);
      const norm = Number.isFinite(n) ? String(n) : pk;
      return activePriceKeySet.has(norm) || activePriceKeySet.has(pk);
    },
    [activePriceKeySet],
  );

  const denseBackgroundHall = backgroundSeatCoordinates.length >= 8000 || useHallBackgroundRaster;
  const skipDuplicateInteractiveDotsOnCanvas =
    uniformHallSeatAppearance && denseBackgroundHall && useCanvasCompositing;
  /** Canvas рисует точки — DOM только hitbox, иначе двойные «ареолы» (театр + стадион). */
  /** Театр-canvas: DOM-точки всегда прозрачные (иначе на pinch мелкие цветные поверх крупных grey). */
  const uniformDomOverlayGhost =
    (useCanvasCompositing && useSvgNative) || theaterSvgSeatCanvas;
  /**
   * Стадион: на zoom убираем заливку path (остаются sellable точки).
   * Большой hallPreview: цветные зоны остаются на любом зуме — иначе «пропали сектора».
   */
  const hideSectorFill = mapZoomed && !hallPreviewSectorCheckout;

  /** Pick только по выбранным ценам (если фильтр активен). */
  placementsForHoverRef.current = activePriceKeySet
    ? visibleNativePlacements.filter((p) => !p.previewOnly && seatPassesPriceFilter(p.priceKey))
    : visibleNativePlacements;

  const probeSeatHover = useCallback(
    (clientX: number, clientY: number) => {
      if (hallPreviewSectorCheckout || seatSelectionDisabled) {
        hideSeatInfo();
        return;
      }
      if (!stadiumCanvasEnabled && !sectorMode.enabled) return;
      if (sectorMode.enabled && zoomRef.current <= fitZoomRef.current + 0.01) {
        hideSeatInfo();
        return;
      }
      const vp = viewportRef.current;
      const probe = hoverProbeRef.current;
      if (!vp || !probe) return;
      if (dragRef.current?.moved) return;
      const pickCtx = buildPlacementPickCtx(zoomRef.current > fitZoom + 0.01);
      if (!pickCtx) return;
      const best = findNearestSellablePlacement(clientX, clientY, pickCtx);
      if (best) {
        const vpRect = vp.getBoundingClientRect();
        probe.style.left = `${clientX - vpRect.left}px`;
        probe.style.top = `${clientY - vpRect.top}px`;
        showSeatInfo(probe, {
          key: best.key,
          offerId: best.offerId,
          sector: best.restrictedView ? best.sectorLabel + ' · Ограниченный обзор' : best.sectorLabel,
          row: best.rowLabel,
          seat: best.seat,
          priceKey: best.priceKey,
        });
      } else {
        hideSeatInfo();
      }
    },
    [
      buildPlacementPickCtx,
      fitZoom,
      hallPreviewSectorCheckout,
      hideSeatInfo,
      seatSelectionDisabled,
      sectorMode.enabled,
      showSeatInfo,
      stadiumCanvasEnabled,
    ],
  );
  probeSeatHoverRef.current = probeSeatHover;

  const pickSellableAtClient = useCallback(
    (clientX: number, clientY: number): SvgNativePlacement | null => {
      if (hallPreviewSectorCheckout || seatSelectionDisabled) return null;
      if (sectorMode.enabled && zoomRef.current <= fitZoomRef.current + 0.01) return null;
      const pickCtx = buildPlacementPickCtx(zoomRef.current > fitZoomRef.current + 0.01);
      if (!pickCtx) return null;
      return findNearestSellablePlacement(clientX, clientY, pickCtx);
    },
    [buildPlacementPickCtx, hallPreviewSectorCheckout, seatSelectionDisabled, sectorMode.enabled],
  );

  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onMove = (e: PointerEvent) => {
      if (dragRef.current?.moved) return;
      probeSeatHoverRef.current(e.clientX, e.clientY);
    };
    vp.addEventListener('pointermove', onMove, { passive: true });
    return () => vp.removeEventListener('pointermove', onMove);
  }, [hideSeatInfo]);

  useEffect(() => {
    if (!focusSectorNorm) {
      setSelectedSector(null);
      return;
    }
    setSelectedSector(normalizeSectorLabel(focusSectorNorm));
  }, [focusSectorNorm]);

  const visibleUnavailableNativeSeats = useMemo(() => {
    if (!useSvgNative) return [];
    if (sectorMode.enabled) {
      if (useHallBackgroundRaster) return [];
      /** МХТ: серые места на canvas — DOM-unavailable не дублируем. */
      if (theaterSvgSeatCanvas) return [];
      /**
       * Вахтангов / layout seats: не сыпать DOM-точками поверх allSeatCoordinates
       * (иначе огромные серые кружки).
       */
      if (theaterSectorCheckout && (backgroundSeatCoordinates.length > 0 || preferLayoutSeatPositions)) {
        return [];
      }
      if (theaterSectorCheckout) {
        const inScope = selectedSectorSummary
          ? nativeSeats.filter((seat) => sectorNormsMatch(seat.sector, selectedSector))
          : nativeSeats;
        return inScope.filter(
          (seat) => !matchedNativeSeatKeys.has(seatMapKey(seat.sector, seat.row, seat.seat)),
        );
      }
      if (backgroundSeatCoordinates.length > 0) return [];
      if (!selectedSectorSummary) return [];
      return nativeSeats.filter(
        (seat) =>
          sectorNormsMatch(seat.sector, selectedSector)
          && !matchedNativeSeatKeys.has(seatMapKey(seat.sector, seat.row, seat.seat)),
      );
    }
    return showUnavailableSeats
      ? nativeSeats.filter((seat) => !matchedNativeSeatKeys.has(seatMapKey(seat.sector, seat.row, seat.seat)))
      : [];
  }, [
    backgroundSeatCoordinates.length,
    preferLayoutSeatPositions,
    theaterSvgSeatCanvas,
    matchedNativeSeatKeys,
    nativeSeats,
    sectorMode.enabled,
    selectedSector,
    selectedSectorSummary,
    showUnavailableSeats,
    theaterSectorCheckout,
    useHallBackgroundRaster,
    useSvgNative,
  ]);

  const visibleBackgroundSeatCoordinates = useMemo(() => {
    if (useHallBackgroundRaster) return [];
    if (!sectorMode.enabled || backgroundSeatCoordinates.length === 0) return [];
    if (mapZoomed || denseBackgroundHall) return backgroundSeatCoordinates;
    return [];
  }, [
    backgroundSeatCoordinates,
    denseBackgroundHall,
    mapZoomed,
    sectorMode.enabled,
    useHallBackgroundRaster,
  ]);

  const layersStyle = useMemo<React.CSSProperties>(() => {
    const style: React.CSSProperties = {
      transform: `matrix(${zoom}, 0, 0, ${zoom}, ${pan.x}, ${pan.y})`,
      transformOrigin: '0 0',
      transition: isMapDragging || stadiumCanvasEnabled || (showSeatPins && mapZoomed) ? 'none' : undefined,
    };
    /**
     * Стадион: фиксируем CSS-ширину слоя (не театр — там viewBox ~150–800,
     * width=viewBox сжимает схему в точку). Не 1:1 с viewBox ~10k:
     * концерт Лужников 11413px → Image()/layout на 11k×9k, футбол и так ~1000.
     */
    if (
      sectorMode.enabled
      && isStadiumScaleHallLayout(layoutJson)
      && svgViewBox.width > 100
    ) {
      style.width = `${Math.min(STADIUM_LAYER_CSS_MAX_PX, Math.round(svgViewBox.width))}px`;
      style.maxWidth = 'none';
    }
    return style;
  }, [
    isMapDragging,
    showSeatPins,
    mapZoomed,
    layoutJson,
    pan.x,
    pan.y,
    sectorMode.enabled,
    stadiumCanvasEnabled,
    svgViewBox.width,
    zoom,
  ]);

  /** Стабильный Set ключей — без O(n) .some() на каждый seat в DOM/canvas. */
  const selectedSeatKeySet = useMemo(
    () => new Set(selectedSeatDetails.map((d) => d.key)),
    [selectedSeatDetails],
  );
  // Only the last four seats trigger sector tinting and direct focus.
  const sparseSeats = useMemo(() => {
    if (!showSeatPins || prepaidNutcracker || seatSelectionDisabled || hallPreviewSectorCheckout ||
        pbiletCategoryCheckout || maxZoomMultiplier <= 1) return [];
    const points: { xPct: number; yPct: number; color: string }[] = [];
    if (useSvgNative) {
      for (const seat of visibleNativePlacements) {
        if (!seat.offerId || seat.previewOnly || selectedSeatKeySet.has(seat.key) ||
            !seatPassesPriceFilter(seat.priceKey)) continue;
        points.push({xPct: seat.xPct, yPct: seat.yPct, color: colorForSeat(seat.priceKey)});
        if (points.length > 12) return [];
      }
    } else {
      for (const [i, row] of sorted.entries()) {
        if (!row.Id || !Array.isArray(row.SeatList) || !seatPassesPriceFilter(getPriceKey(row))) continue;
        for (const [j, seat] of row.SeatList.entries()) {
          if (!String(seat).trim() || selectedSeatKeySet.has(selectionSeatKey(String(row.Id), row.Row, String(seat)))) continue;
          points.push({...gridSeatPosition(overlay, numRows, maxSeatsInAnyRow, i, row.SeatList.length, j), color: colorForSeat(getPriceKey(row))});
          if (points.length > 12) return [];
        }
      }
    }
    return points;
  }, [showSeatPins, prepaidNutcracker, seatSelectionDisabled, hallPreviewSectorCheckout, pbiletCategoryCheckout,
    maxZoomMultiplier, useSvgNative, visibleNativePlacements, selectedSeatKeySet, seatPassesPriceFilter,
    sorted, getPriceKey, colorForSeat, overlay, numRows, maxSeatsInAnyRow]);

  const compactDotSize = Math.min(11 / fitZoom, 20 / zoom);
  const highlightFew = sparseSeats.length > 0 && sparseSeats.length <= PIN_LIMIT;
  const minSaleRadius = highlightFew ? (mapZoomed ? 8 : 5) : sparseSeats.length ? 2.8 : 0;
  const seatPins = useMemo(() => mapZoomed || selectedSectorSummary ? [] :
    hallSeatPins(sparseSeats, fitSize.width, fitSize.height),
    [mapZoomed, selectedSectorSummary, sparseSeats, fitSize]);

  const tintGeometry = useMemo(() => {
    if (!highlightFew || !useCanvasCompositing || !sectorMode.enabled || !useSvgNative ||
        isMhtChekhovHall || isStadiumScaleHallLayout(layoutJson) || typeof Path2D === 'undefined') return null;
    const probe = document.createElement('canvas').getContext('2d');
    if (!probe) return null;
    const bySector = new Map<string, Path2D>();
    for (const sector of sectorMode.sectors) {
      if (sector.path && !isZoneOnlySector(sector.label)) bySector.set(sector.id, new Path2D(sector.path));
    }
    return { probe, bySector, paths: [...bySector.values()] };
  }, [highlightFew, useCanvasCompositing, sectorMode, useSvgNative, isMhtChekhovHall, layoutJson, isZoneOnlySector]);

  const tintGroups = useMemo(() => {
    if (!seatPins.length || !tintGeometry) return null;
    return sectorTints(sparseSeats, tintGeometry.paths, svgViewBox,
      (path, x, y) => tintGeometry.probe.isPointInPath(path, x, y));
  }, [seatPins, tintGeometry, sparseSeats, svgViewBox]);

  // The same Path2D that was painted determines exactly which offers to frame.
  const focusAvailable = (bounds: ReturnType<typeof seatFocusBounds>) => {
    const base = getLayerBase();
    const vp = viewportRef.current;
    if (!base || !vp) return;
    const preferred = compactEdge ? 2 : isCoarsePointer ? 12 : 8;
    const scale = Math.min(maxZoomMultiplier, Math.max(1.05, Math.min(preferred,
      vp.clientWidth * 0.8 / Math.max(1, bounds.spanX),
      vp.clientHeight * 0.8 / Math.max(1, bounds.spanY))));
    hideSeatInfo();
    hideSectorInfo();
    applyCamera(fitZoom * scale, {
      x: vp.clientWidth / 2 - base.x - bounds.x * scale,
      y: vp.clientHeight / 2 - base.y - bounds.y * scale,
    });
  };

  const gaps = useMemo(() => {
    if (!showSeatPins || !useSvgNative || hallPreviewSectorCheckout || seatSelectionDisabled ||
        pbiletCategoryCheckout || prepaidNutcracker) return null;
    return seatGaps(visibleNativePlacements.filter(p =>
      p.offerId && !p.previewOnly && seatPassesPriceFilter(p.priceKey)), fitSize.width, fitSize.height);
  }, [showSeatPins, useSvgNative, hallPreviewSectorCheckout, seatSelectionDisabled,
    pbiletCategoryCheckout, prepaidNutcracker, visibleNativePlacements, seatPassesPriceFilter, fitSize]);
  const seatGap = useCallback((seat: SvgNativePlacement) =>
    (gaps?.get(seat) ?? Infinity) * zoom / fitZoom, [gaps, zoom, fitZoom]);

  const selectedSeatKeysSig = useMemo(
    () => [...selectedSeatKeySet].join('|'),
    [selectedSeatKeySet],
  );
  /**
   * МХТ: estimateMinSeatSpacingSvg по ~879 seats дорогой — не гонять на каждый paint
   * при клике места (раньше было внутри rAF paint).
   */
  const theaterSpacingSvg = useMemo(
    () => estimateMinSeatSpacingSvg(nativeSeats, svgViewBox.width, svgViewBox.height),
    [nativeSeats, svgViewBox.width, svgViewBox.height],
  );
  /**
   * МХТ: сотни DOM hitbox-кнопок + getBoundingClientRect на каждое место при клике
   * убивают мобилку. Canvas + viewport pick (endPan) уже выбирают места.
   */
  const skipTheaterDomSeatButtons = theaterSvgSeatCanvas && isMhtChekhovHall;

  const numberSeats = showSeatPins && mapZoomed && !prepaidNutcracker &&
    !pbiletCategoryCheckout && !hallPreviewSectorCheckout && !seatSelectionDisabled;
  const numberOverlay = numberSeats && !stadiumCanvasEnabled;
  const saleLabels = useMemo(() => {
    const labels: SeatLabel[] = [];
    if (!numberSeats) return labels;
    if (useSvgNative) {
      for (const p of visibleNativePlacements) {
        if (p.previewOnly || !p.offerId || !seatPassesPriceFilter(p.priceKey)) continue;
        labels.push({xPct:p.xPct, yPct:p.yPct, sector:p.sectorLabel, row:p.rowLabel, seat:p.seat,
          color:colorForSeat(p.priceKey), selected:selectedSeatKeySet.has(p.key)});
      }
    } else {
      sorted.forEach((row,i) => {
        if (!row.Id || !Array.isArray(row.SeatList)) return;
        const price = getPriceKey(row);
        if (!seatPassesPriceFilter(price)) return;
        const count = row.SeatList.length;
        row.SeatList.forEach((seat,j) => labels.push({
          ...gridSeatPosition(overlay,numRows,maxSeatsInAnyRow,i,count,j),
          sector:String(row.Sector ?? ''), row:String(row.Row ?? ''), seat:String(seat), color:colorForSeat(price),
          selected:selectedSeatKeySet.has(selectionSeatKey(row.Id,row.Row,seat)),
        }));
      });
    }
    return labels;
  }, [numberSeats, useSvgNative, visibleNativePlacements, seatPassesPriceFilter, selectedSeatKeySet,
    colorForSeat, sorted, getPriceKey, overlay, numRows, maxSeatsInAnyRow]);

  useEffect(() => {
    if (!useCanvasCompositing && !numberOverlay) return;
    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    if (!canvas || !viewport) return;

    let frame = requestAnimationFrame(() => {
      const box = getLayerScreenBox();
      if (!box) return;
      const width = viewport.clientWidth;
      const height = viewport.clientHeight;
      if (width <= 0 || height <= 0) return;

      const dpr = Math.min(isCoarsePointer && !compactEdge ? 2 : 3, Math.max(compactEdge ? 2 : 1, window.devicePixelRatio || 1));
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const drawNumbers = () => drawSeatLabels(ctx, useSvgNative ? nativeSeats : [], saleLabels,
        {width,height,x:box.left,y:box.top,w:box.screenW,h:box.screenH});
      if (numberOverlay) {
        drawNumbers();
        return;
      }
      /** Иначе вокруг SVG-подложки остаётся белая рамка поверх hallViewportBackground. */
      ctx.fillStyle = hallViewportBackground || '#fff';
      ctx.fillRect(0, 0, width, height);

      const x = box.left;
      const y = box.top;
      const w = box.screenW;
      const h = box.screenH;

      const img = canvasImageRef.current;
      if (img) {
        ctx.save();
        ctx.filter = zoom > fitZoom + 0.01 ? CANVAS_ZOOMED_BACKDROP_FILTER : 'none';
        ctx.drawImage(img, x, y, w, h);
        ctx.restore();
      }

      if (tintGroups?.size && w > 0 && h > 0) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(w / svgViewBox.width, h / svgViewBox.height);
        ctx.translate(-svgViewBox.minX, -svgViewBox.minY);
        paintSectorTints(ctx, tintGroups, w / svgViewBox.width);
        ctx.restore();
      }

      const hallRaster = hallRasterImageRef.current;
      const mapZoomedNow = zoom > fitZoom + 0.01;
      /** МХТ svg-места: не двоить с allSeatCoordinates. Вахтангов — свой bowl. */
      /** Театр / layout-seats: чашу dots.bin/allSeatCoordinates не мешаем с canvas-местами. */
      const skipStadiumBowlDots =
        theaterSvgSeatCanvas || preferLayoutSeatPositions || theaterSectorCheckout;
      const bowlLayout = { left: x, top: y, screenW: w, screenH: h };
      const jsonBowl =
        !useHallBackgroundRaster
        && backgroundSeatCoordinates.length > 0
        && (mapZoomedNow || backgroundSeatCoordinates.length >= 8000)
          ? backgroundSeatCoordinates
          : null;
      const vectorBowl = bowlDotsRef.current ?? jsonBowl;
      const vectorReady = Boolean(
        vectorBowl
        && (vectorBowl instanceof Float32Array ? vectorBowl.length >= 2000 : vectorBowl.length > 0),
      );
      /**
       * Обзор = PNG (эталон тех же 77k). Зум = dots.bin, но PNG не снимать,
       * пока bin не в памяти — иначе пустая схема.
       * Editor bundle не использовать как чашу.
       */
      if (!skipStadiumBowlDots) {
        const drawVector = vectorReady && (mapZoomedNow || !hallRaster);
        if (drawVector && vectorBowl) {
          const dense =
            vectorBowl instanceof Float32Array || vectorBowl.length >= 8000;
          drawHallBackgroundArcs(
            ctx,
            vectorBowl,
            bowlLayout,
            width,
            height,
            svgViewBox.width,
            dense,
            fieldDotExcludePctBoxes,
            mapZoomedNow,
          );
        } else if (hallRaster) {
          ctx.drawImage(hallRaster, x, y, w, h);
        }
      }

      /**
       * Театр: grey+saleable только canvas, один rIdle.
       * МХТ — мелкий радиус; Большой — ≈ SVG r=2.86*scale.
       */
      if (theaterSvgSeatCanvas && nativeSeats.length > 0) {
        /**
         * Важно: placement.key = `offerId-seat-x-y`, а nativeSeat key = seatMapKey(sector,row,seat).
         * Сравнивать только по svgKey — иначе grey рисуется ПОД каждым sellable → «бублик».
         */
        /**
         * При активном price-filter цветные только выбранные цены;
         * остальные sellable остаются серыми (как «не в фильтре»), геометрию не ломаем.
         */
        const highlightedSellable = visibleNativePlacements.filter(
          (s) => !s.previewOnly && seatPassesPriceFilter(s.priceKey),
        );
        const sellableSvgKeys = new Set(
          highlightedSellable.map((s) => s.svgKey).filter(Boolean),
        );
        /** Fallback: если svgKey не совпал — не двоим grey под цветной точкой. */
        const sellablePosKeys = new Set(
          highlightedSellable.map((s) => `${s.xPct.toFixed(2)}|${s.yPct.toFixed(2)}`),
        );
        const scalePx = w / Math.max(1, svgViewBox.width);
        /** Только МХТ — мелкий densCap-радиус. Большой/svgNative → r≈2.86*scale. */
        const numberedRadius = (layoutJson as {numberedSeatRadius?:number} | null)?.numberedSeatRadius;
        const radiusOpts = { mhtChekhov: isMhtChekhovHall, spacingSvg: theaterSpacingSvg };
        const seatScale = numberedRadius ? scalePx * numberedRadius / 2.86 : scalePx;
        const rIdle = theaterSeatRadiusPx(seatScale, false, radiusOpts);
        const rActive = theaterSeatRadiusPx(seatScale, true, radiusOpts);
        ctx.fillStyle = CANVAS_HALL_SEAT_DOT_FILL;
        ctx.beginPath();
        for (const seat of nativeSeats) {
          const key = seatMapKey(seat.sector, seat.row, seat.seat);
          const posKey = `${seat.xPct.toFixed(2)}|${seat.yPct.toFixed(2)}`;
          if (sellableSvgKeys.has(key) || sellablePosKeys.has(posKey)) continue;
          const sx = x + (seat.xPct / 100) * w;
          const sy = y + (seat.yPct / 100) * h;
          if (sx < -8 || sy < -8 || sx > width + 8 || sy > height + 8) continue;
          ctx.moveTo(sx + rIdle, sy);
          ctx.arc(sx, sy, rIdle, 0, Math.PI * 2);
        }
        ctx.fill();

        const activeKeys = selectedSeatKeySet;
        const drawTheaterSellable = (seat: (typeof visibleNativePlacements)[number]) => {
          if (seat.previewOnly) return;
          if (!seatPassesPriceFilter(seat.priceKey)) return;
          const active = activeKeys.has(seat.key);
          const sx = x + (seat.xPct / 100) * w;
          const sy = y + (seat.yPct / 100) * h;
          if (sx < -16 || sy < -16 || sx > width + 16 || sy > height + 16) return;
          const highlight = isOwnHighlightSeat(seat, ownHighlightPriceKey);
          const baseRadius = numberedRadius ? Math.max(active ? 3 : 2.4, active ? rActive : rIdle) : active ? rActive : rIdle;
          const gap = seatGap(seat);
          const r = spacedSeatRadius(baseRadius, minSaleRadius, gap, active);
          const fill = colorForSeat(seat.priceKey);
          ctx.save();
          ctx.beginPath();
          ctx.fillStyle = fill;
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
          if (tintGroups?.size && !active && !seat.previewOnly) {
            ctx.lineWidth = Math.min(1.4, gap * 0.12);
            ctx.strokeStyle = '#fff';
            ctx.stroke();
          }
          if (highlight && !active && gap >= 5) {
            strokeOwnBestRing(ctx, sx, sy, r);
          }
          if (active) {
            /** Обводка снаружи точки, не съедает fill (иначе «уменьшается» при выборе). */
            ctx.lineWidth = Math.min(gap * 0.14, Math.max(1.2, r * 0.22));
            ctx.strokeStyle = '#fff';
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(sx, sy, r + ctx.lineWidth * 0.55, 0, Math.PI * 2);
            ctx.lineWidth = Math.min(gap * 0.1, Math.max(1, r * 0.14));
            ctx.strokeStyle = fill;
            ctx.stroke();
          }
          ctx.restore();
        };
        /** Idle → own → selected сверху (Яндекс: enlarged не прячется под соседей). */
        for (const seat of visibleNativePlacements) {
          if (seat.ownOffer || activeKeys.has(seat.key)) continue;
          drawTheaterSellable(seat);
        }
        for (const seat of visibleNativePlacements) {
          if (!seat.ownOffer || activeKeys.has(seat.key)) continue;
          drawTheaterSellable(seat);
        }
        for (const seat of visibleNativePlacements) {
          if (!activeKeys.has(seat.key)) continue;
          drawTheaterSellable(seat);
        }
      } else if (visibleNativePlacements.length > 0) {
        const activeKeys = selectedSeatKeySet;
        const mapZoomedNow = zoom > fitZoom + 0.01;
        const drawStadiumSellable = (seat: (typeof visibleNativePlacements)[number]) => {
          const active = activeKeys.has(seat.key);
          /** Серые «лишние» точки без оффера совпадают с фоном allSeatCoordinates — не дублировать. Офферы GetBilet всегда цветом цены. */
          if (skipDuplicateInteractiveDotsOnCanvas && !active && seat.previewOnly) return;
          if (!seat.previewOnly && !seatPassesPriceFilter(seat.priceKey)) return;

          const sx = x + (seat.xPct / 100) * w;
          const sy = y + (seat.yPct / 100) * h;
          if (sx < -16 || sy < -16 || sx > width + 16 || sy > height + 16) return;
          const highlight = isOwnHighlightSeat(seat, ownHighlightPriceKey);
          const baseRadius = stadiumSeatCanvasRadiusPx(
            zoom,
            box.width,
            svgViewBox.width,
            active,
            mapZoomedNow,
            isMhtChekhovHall
              ? { theater: true, mhtChekhov: true }
              : theaterSectorCheckout || preferLayoutSeatPositions
                ? { theater: true }
                : undefined,
          );
          const gap = seatGap(seat);
          const r = seat.previewOnly ? baseRadius :
            spacedSeatRadius(baseRadius, minSaleRadius, gap, active);
          const fill = seat.previewOnly ? CANVAS_HALL_SEAT_DOT_FILL : colorForSeat(seat.priceKey);
          ctx.save();
          ctx.beginPath();
          ctx.fillStyle = fill;
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
          if (tintGroups?.size && !active && !seat.previewOnly) {
            ctx.lineWidth = Math.min(1.4, gap * 0.12);
            ctx.strokeStyle = '#fff';
            ctx.stroke();
          }
          if (highlight && !active && gap >= 5) {
            strokeOwnBestRing(ctx, sx, sy, r);
          }
          if (active && !seat.previewOnly) {
            ctx.lineWidth = Math.min(gap * 0.23, Math.max(2, r * 0.32));
            ctx.strokeStyle = '#fff';
            ctx.stroke();
            ctx.lineWidth = Math.min(gap * 0.14, Math.max(1.2, r * 0.18));
            ctx.strokeStyle = fill;
            ctx.stroke();
          }
          ctx.restore();
        };
        for (const seat of visibleNativePlacements) {
          if (seat.ownOffer || activeKeys.has(seat.key)) continue;
          drawStadiumSellable(seat);
        }
        for (const seat of visibleNativePlacements) {
          if (!seat.ownOffer || activeKeys.has(seat.key)) continue;
          drawStadiumSellable(seat);
        }
        for (const seat of visibleNativePlacements) {
          if (!activeKeys.has(seat.key)) continue;
          drawStadiumSellable(seat);
        }
      }
      if (numberSeats) drawNumbers();
    });

    return () => cancelAnimationFrame(frame);
  }, [
    backgroundSeatCoordinates,
    layoutJson,
    bowlDotsVersion,
    canvasImageVersion,
    compactEdge,
    colorForSeat,
    fieldDotExcludePctBoxes,
    hallViewportBackground,
    isCoarsePointer,
    fitZoom,
    getLayerScreenBox,
    hallRasterVersion,
    isMapDragging,
    seatPassesPriceFilter,
    selectedSeatKeysSig,
    selectedSeatKeySet,
    skipDuplicateInteractiveDotsOnCanvas,
    minSaleRadius,
    numberSeats,
    numberOverlay,
    saleLabels,
    useSvgNative,
    seatGap,
    tintGroups,
    svgViewBox,
    isMhtChekhovHall,
    preferLayoutSeatPositions,
    theaterSpacingSvg,
    theaterSvgSeatCanvas,
    theaterSectorCheckout,
    nativeSeats,
    ownHighlightPriceKey,
    uniformHallSeatAppearance,
    svgViewBox.width,
    useHallBackgroundRaster,
    visibleNativePlacements,
    zoom,
    pan.x,
    pan.y,
    useCanvasCompositing,
  ]);

  const rootClass = [
    styles.root,
    variant === 'dialog' ? styles.rootInDialog : compactEdge ? styles.compactHall : '',
    hallViewportBackground ? styles.rootCustomViewportBg : '',
  ]
    .filter(Boolean)
    .join(' ');
  /**
   * Одна плашка: при hideSelectionBar нижняя корзина уже показывает «Выбрано» —
   * не дублируем mobileHint (иначе две карточки и разные места).
   */
  const mobileHintSeat =
    mobileHintDismissed || (hideSelectionBar && selectedSeatDetails.length > 0)
      ? null
      : hoverSeat ||
        (!hideSelectionBar ? selectedSeatDetails[selectedSeatDetails.length - 1] || null : null);
  const hallViewportStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!hallViewportBackground) return undefined;
    return {
      background: hallViewportBackground,
      ['--hall-viewport-bg' as string]: hallViewportBackground,
    };
  }, [hallViewportBackground]);

  const stage = isMhtChekhovHall && !seatSelectionDisabled && !hallPreviewSectorCheckout ? 'mht'
    : stageExternalId==='bolshoi-historical-stage' && hallPreviewSectorCheckout ? 'bolshoi' : null;
  const geometry = layoutJson as {pbilet?:{hallWidth?:number};seats?:unknown[];sectorMode?:{source?:string}};
  const supported = stage==='mht'
    ? geometry?.pbilet?.hallWidth===231 && geometry.seats?.length===888 && nativePlacements.some(p=>!p.previewOnly&&p.offerId)
    : stage==='bolshoi' && geometry?.sectorMode?.source==='bolshoi-historical-sellable-tz' &&
      sectorSummaries.length===13 && sectorSummaries.some(s=>s.seatCount>0);
  const eligible = Boolean(supported && variant==='page' && trialSession && onSelectionChange && !ownSeatsFocusNonce);
  const experiment=useExperiment(stage,eligible);
  // The Shalom gallery runs along the right edge, behind the default controls.
  const showLayout = layoutJson as { productionStage?: string; pbilet?: { hallWidth?: number; hallHeight?: number } } | null;
  const wideShow = Boolean(stageExternalId && showLayout?.productionStage === stageExternalId &&
    Number(showLayout?.pbilet?.hallWidth) > Number(showLayout?.pbilet?.hallHeight));
  const topControls = stageExternalId === SHALOM_MAIN || isGreatCircus || wideShow || !!compactEdge || highlightFew;
  // Keep the zoom toolbar clear of labels along the right edge on narrow screens.
  const toolbarPosition = useMemo(() => {
    const { width, height, viewportWidth, viewportHeight } = fitSize;
    for (const right of [true, false]) {
      const occupied = seatPins.filter(pin =>
        (right ? width - pin.x : pin.x) + (viewportWidth - width) / 2 < 210);
      for (let top = 10; top + 52 < viewportHeight; top += 52) {
        if (occupied.every(pin => Math.abs(pin.y + (viewportHeight - height) / 2 - top - 25) > 50)) {
          return right ? { top } : { top, left: 8, right: 'auto' };
        }
      }
    }
    return { top: 10 };
  }, [fitSize, seatPins]);
  const original=(
    <div className={rootClass} style={hallViewportStyle}>
      <div className={styles.toolbar} style={topControls ? {...toolbarPosition, transform: 'none'} : undefined}>
        <div className={styles.zoomBtns} style={topControls ? {flexDirection: 'row'} : undefined}>
          <button type="button" className={styles.zoomBtn} onClick={() => stepZoom(-1)} aria-label="Уменьшить">
            −
          </button>
          <button
            type="button"
            className={styles.zoomPct}
            onClick={() => {
              resetSectorFocus();
            }}
            aria-label="Сброс масштаба и позиции"
          >
            {selectedSectorSummary ? '⤢' : `${zoomPctLabel}%`}
          </button>
          <button type="button" className={styles.zoomBtn} onClick={() => stepZoom(1)} aria-label="Увеличить">
            +
          </button>
        </div>
      </div>

      <div
        ref={viewportRef} data-ticket-map=""
        className={`${styles.viewport}${hallViewportBackground ? ` ${styles.viewportCustomBg}` : ''}`}
        style={hallViewportStyle}
        onPointerDown={onPointerDownPan}
        onPointerMove={onPointerMovePan}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onTouchStart={(ev) => {
          if (ev.touches.length > 1) ev.preventDefault();
        }}
        onTouchMove={(ev) => {
          if (ev.touches.length > 1) ev.preventDefault();
        }}
        onPointerLeave={() => {
          if (pointersRef.current.size === 0) hideSeatInfo();
        }}
        role="presentation"
      >
        <div ref={hoverProbeRef} className={styles.hoverProbeAnchor} aria-hidden="true" />
        {stadiumCanvasEnabled || numberOverlay ? (
          <canvas ref={canvasRef} className={styles.stadiumCanvas} style={numberOverlay ? {zIndex:2} : undefined} aria-hidden="true" />
        ) : null}
        <div ref={panInnerRef} className={styles.panInner}>
          <div
            ref={layersRef}
            className={styles.layers}
            style={layersStyle}
          >
            <div
              className={`${styles.svgLayer} ${hideDomSvgForCanvas ? styles.svgLayerCanvasBacked : ''} ${
                stadiumCanvasEnabled || theaterSvgSeatCanvas ? styles.svgLayerHideSeatCircles : ''
              } ${
                !stadiumCanvasEnabled && visibleBackgroundSeatCoordinates.length > 0 ? styles.svgLayerFocused : ''
              }`}
              // eslint-disable-next-line react/no-danger
              dangerouslySetInnerHTML={{ __html: svgHtmlForLayer }}
            />
            {useHallBackgroundRaster && !stadiumCanvasEnabled && hallBackgroundRasterUrl ? (
              <img
                className={styles.hallBackgroundRaster}
                src={hallBackgroundRasterUrl}
                alt=""
                aria-hidden="true"
                decoding="async"
              />
            ) : null}
            {sectorMode.enabled ? (
              <svg
                className={`${styles.sectorLayer} ${
                  pbiletCategoryCheckout ? styles.sectorLayerCategoryCheckout : ''
                } ${
                  hallPreviewSectorCheckout ? styles.sectorLayerHallPreview : ''
                } ${
                  whiteSectorWash ? styles.sectorLayerWhiteWash : ''
                } ${
                  theaterSectorCheckout && !useNativeTheaterSectorPaths ? styles.sectorLayerTheater : ''
                } ${
                  /** Театр: сектора всегда под местами (даже без stadium canvas). */
                  useCanvasCompositing || theaterSectorCheckout ? styles.sectorLayerUnderSeats : ''
                } ${
                  hideSectorFill ? `${styles.sectorLayerSeatPick} ${styles.sectorLayerFocused}` : styles.sectorLayerFitOverview
                }`}
                viewBox={svgViewBox.value}
                preserveAspectRatio="xMidYMid meet"
                aria-label="Секторы зала"
              >
                {hallMapFieldMasks.map((mask) => {
                  if (mask.path) return null;
                  if (
                    !Number.isFinite(mask.x) ||
                    !Number.isFinite(mask.y) ||
                    !Number.isFinite(mask.w) ||
                    !Number.isFinite(mask.h)
                  ) {
                    return null;
                  }
                  return (
                    <rect
                      key={`field-mask-${mask.id}`}
                      x={mask.x}
                      y={mask.y}
                      width={mask.w}
                      height={mask.h}
                      className={`${styles.sectorPath} ${styles.sectorPathFieldMask}`}
                      aria-hidden="true"
                    />
                  );
                })}
                {sectorSummaries.map((sector) => {
                  if (!sector.meta.path) return null;
                  const path = tintGeometry?.bySector.get(sector.meta.id);
                  const tinted = path && tintGroups?.get(path);
                  if (tinted?.length) {
                    const focus = () => focusAvailable(seatFocusBounds(tinted.map(point => ({
                      x: (point.x - svgViewBox.minX) * fitSize.width / svgViewBox.width,
                      y: (point.y - svgViewBox.minY) * fitSize.height / svgViewBox.height,
                    }))));
                    return (
                      <path key={sector.meta.id} d={sector.meta.path} data-sector-path="true"
                        fill="transparent" pointerEvents="fill" style={{cursor: 'zoom-in'}}
                        tabIndex={0} role="button" aria-label={`Приблизить свободные места · ${sector.meta.label}`}
                        onClick={ev => {
                          ev.stopPropagation();
                          if (!suppressMapClickRef.current) focus();
                        }}
                        onKeyDown={ev => {
                          if (ev.key !== 'Enter' && ev.key !== ' ') return;
                          ev.preventDefault();
                          focus();
                        }}
                      />
                    );
                  }
                  if (theaterSectorCheckout && !useNativeTheaterSectorPaths) return null;
                  const available =
                    sector.seatCount > 0 ||
                    sector.offers.length > 0 ||
                    (sector.meta.minPrice != null && Number.isFinite(Number(sector.meta.minPrice)));
                  const active = selectedSector === normalizeSectorLabel(sector.meta.label);
                  const priceForColor =
                    sector.maxPrice != null
                      ? String(
                          isLuzhnikiConcertFieldZoneLabel(sector.meta.label)
                            ? sector.maxPrice
                            : (sector.minPrice ?? sector.maxPrice),
                        )
                      : '0';
                  const fieldZone = isLuzhnikiConcertFieldZoneLabel(sector.meta.label);
                  const zoneOnly = isZoneOnlySector(sector.meta.label);
                  const priceAccent = colorForSeat(priceForColor);
                  /** White wash (New Stage): perimeter stroke uses offer hue = sellable dots. */
                  const sectorAccent = !available
                    ? '#9ca3af'
                    : isNearWhiteSectorFill(sector.meta.fill)
                      ? priceAccent
                      : sector.meta.fill || priceAccent;
                  return (
                    <path
                      key={sector.meta.id}
                      d={sector.meta.path}
                      data-sector-path="true"
                      className={`${styles.sectorPath} ${styles.sectorPathInteractive} ${
                        available ? styles.sectorPathAvailable : styles.sectorPathUnavailable
                      } ${
                        active ? styles.sectorPathActive : ''
                      } ${fieldZone ? styles.sectorPathFieldMask : ''}`}
                      style={
                        {
                          '--sector-accent': sectorAccent,
                        } as React.CSSProperties
                      }
                      tabIndex={0}
                      role="button"
                      aria-label={prepaidNutcracker ? `${sector.meta.label}: предзаказ` : `${sector.meta.label}: ${sector.seatCount > 0 ? `${sector.seatCount} мест` : 'нет мест в наличии'}`}
                      onPointerDown={(ev) => {
                        showSectorInfo(ev.currentTarget, sector);
                      }}
                      onPointerEnter={(ev) => {
                        const picked = mapZoomed ? pickSellableAtClient(ev.clientX, ev.clientY) : null;
                        if (picked) {
                          const probe = hoverProbeRef.current;
                          if (probe) {
                            const vpRect = viewportRef.current?.getBoundingClientRect();
                            if (vpRect) {
                              probe.style.left = `${ev.clientX - vpRect.left}px`;
                              probe.style.top = `${ev.clientY - vpRect.top}px`;
                            }
                            showSeatInfo(probe, {
                              key: picked.key,
                              offerId: picked.offerId,
                              sector: picked.sectorLabel,
                              row: picked.rowLabel,
                              seat: picked.seat,
                              priceKey: picked.priceKey,
                            });
                          }
                          return;
                        }
                        showSectorInfo(ev.currentTarget, sector);
                      }}
                      onPointerLeave={(ev) => {
                        if (ev.pointerType !== 'touch') hideSectorInfo();
                      }}
                      onFocus={(ev) => {
                        showSectorInfo(ev.currentTarget, sector);
                      }}
                      onBlur={hideSectorInfo}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        if (suppressMapClickRef.current) return;
                        if (zoneOnly || hallPreviewSectorCheckout) {
                          setSelectedSector(normalizeSectorLabel(sector.meta.label));
                          setSectorPanelCollapsed(false);
                          return;
                        }
                        if (mapZoomed) {
                          const picked = pickSellableAtClient(ev.clientX, ev.clientY);
                          if (picked) {
                            activatePlacementRef.current(picked);
                            return;
                          }
                        }
                        focusSector(sector);
                      }}
                    />
                  );
                })}
                {hallMapLabels.length > 0 ? (
                  <g
                    aria-hidden="true"
                    style={{ pointerEvents: 'none' }}
                    fontFamily="system-ui, -apple-system, Segoe UI, sans-serif"
                  >
                    {hallMapLabels.map((label) => {
                      const halfW = label.text.length * label.fontSize * 0.33;
                      const halfH = label.fontSize * 0.62;
                      return (
                        <g
                          key={`hall-label-${label.text}-${label.x}-${label.y}`}
                          transform={
                            label.rotate
                              ? `rotate(${label.rotate} ${label.x} ${label.y})`
                              : undefined
                          }
                        >
                          {label.plate ? (
                            <rect
                              x={label.x - halfW - 4}
                              y={label.y - halfH - 3}
                              width={(halfW + 4) * 2}
                              height={(halfH + 3) * 2}
                              rx={halfH + 3}
                              fill="rgba(255, 255, 255, 0.92)"
                              stroke="rgba(100, 116, 139, 0.25)"
                            />
                          ) : null}
                          <text
                            x={label.x}
                            y={label.y}
                            fontSize={label.fontSize}
                            fontWeight={700}
                            fill="#475569"
                            textAnchor="middle"
                            dominantBaseline="middle"
                          >
                            {label.text}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                ) : null}
              </svg>
            ) : null}
            <div
              className={`${styles.seatLayer} ${useCanvasCompositing ? styles.seatLayerCanvasPick : ''}`}
              aria-hidden={
                categorySectorOnlyCheckout
                  ? true
                  : useSvgNative
                    ? nativePlacements.length === 0
                    : sorted.length === 0
              }
            >
              {!stadiumCanvasEnabled &&
              visibleBackgroundSeatCoordinates.length > 0 &&
              visibleBackgroundSeatCoordinates.length <= 4000 ? (
                <svg
                  className={styles.backgroundSeatLayer}
                  viewBox={`0 0 ${svgViewBox.width} ${svgViewBox.height}`}
                  preserveAspectRatio="xMidYMid meet"
                  aria-hidden="true"
                >
                  {visibleBackgroundSeatCoordinates.map((seat, index) => (
                    <circle
                      key={`bg-seat-${index}-${seat.xPct.toFixed(3)}-${seat.yPct.toFixed(3)}`}
                      className={styles.backgroundSeatDot}
                      cx={(seat.xPct / 100) * svgViewBox.width}
                      cy={(seat.yPct / 100) * svgViewBox.height}
                      r="7"
                    />
                  ))}
                </svg>
              ) : null}
              {visibleUnavailableNativeSeats.length > 0
                ? visibleUnavailableNativeSeats
                    .map((seat) => (
                      <span
                        key={`unavailable-${seatMapKey(seat.sector, seat.row, seat.seat)}`}
                        className={`${styles.seatDotUnavailable} ${
                          useSvgNative ? styles.seatDotUnavailableNative : ''
                        }`}
                        style={{ left: `${seat.xPct}%`, top: `${seat.yPct}%` }}
                        title={`${seat.sector} · ряд ${seat.row} · место ${seat.seat} — недоступно`}
                      />
                    ))
                : null}
              {useSvgNative
                ? skipTheaterDomSeatButtons
                  ? null
                  : (() => {
                    const layerBoxOnce = getLayerScreenBox();
                    const stadiumLayerWidth =
                      layerBoxOnce?.width && layerBoxOnce.width > 1
                        ? layerBoxOnce.width
                        : Math.round(svgViewBox.width);
                    return visibleNativePlacements.map((p) => {
                    // A filtered-out canvas seat must not intercept taps on the sector or its neighbour.
                    if (gaps && useCanvasCompositing && !p.previewOnly && !seatPassesPriceFilter(p.priceKey)) return null;
                    const visualKey = p.key;
                    const active = selectedSeatKeySet.has(visualKey);
                    const bg = p.previewOnly ? DOM_UNIFORM_SEAT_ACCENT : colorForSeat(p.priceKey);
                    const seatInfo = {
                      key: visualKey,
                      offerId: p.offerId,
                      sector: p.sectorLabel,
                      row: p.rowLabel,
                      seat: p.seat,
                      priceKey: p.priceKey,
                    };
                    const syncCanvasHitbox =
                      sectorMode.enabled && useSvgNative && useCanvasCompositing;
                    const gapLimit = seatGap(p) * 0.69 / zoom;
                    const hitboxPx = syncCanvasHitbox
                      ? Math.min(gapLimit, Math.max(mapZoomed && highlightFew ? 28 / zoom : 0, stadiumSeatHitboxLayerPx(
                          zoom,
                          stadiumLayerWidth,
                          svgViewBox.width,
                          active,
                          mapZoomed,
                        )))
                      : null;
                    const seatPos = { left: `${p.xPct}%`, top: `${p.yPct}%` };
                    const useStadiumSeatChrome = sectorMode.enabled;
                    /**
                     * Зальная продажа зонами: конкретное место гарантировать нельзя,
                     * поэтому точка — только индикация. Кнопки здесь быть не должно,
                     * иначе на зуме клик по точке выбирает «ряд N, место M».
                     * `pointer-events: none` у span пропускает клик на path зоны.
                     */
                    if (p.previewOnly || hallPreviewSectorCheckout || seatSelectionDisabled) {
                      return (
                        <span
                          key={p.key}
                          className={`${styles.seatDot} ${styles.seatDotNative} ${styles.seatDotNonInteractive} ${
                            useStadiumSeatChrome ? styles.seatDotStadium : ''
                          } ${useStadiumSeatChrome && !selectedSector ? styles.seatDotOverview : ''} ${
                            uniformDomOverlayGhost ? styles.seatDotUniformCanvasGhost : ''
                          } ${syncCanvasHitbox ? styles.seatDotStadiumHitbox : ''}`}
                          style={
                            {
                              ...seatPos,
                              '--seat-accent': bg,
                              ...(hitboxPx != null
                                ? { width: `${hitboxPx}px`, height: `${hitboxPx}px` }
                                : null),
                            } as React.CSSProperties
                          }
                          title={hallPreviewSectorCheckout ? p.sectorLabel : p.title}
                          aria-hidden
                        >
                          <span className={styles.seatDotLabel}>{p.seat}</span>
                        </span>
                      );
                    }
                    return (
                      <button
                        key={p.key}
                        type="button"
                        data-seat-dot="true"
                        className={`${styles.seatDot} ${styles.seatDotNative} ${
                          useStadiumSeatChrome ? styles.seatDotStadium : ''
                        } ${
                          useCanvasCompositing ? styles.seatDotCanvasHit : ''
                        } ${uniformDomOverlayGhost ? styles.seatDotUniformCanvas : ''} ${
                          useStadiumSeatChrome && !selectedSector && !syncCanvasHitbox
                            ? styles.seatDotOverview
                            : ''
                        } ${active ? styles.seatDotOn : ''} ${
                          syncCanvasHitbox ? styles.seatDotStadiumHitbox : ''
                        } ${
                          useStadiumSeatChrome && !mapZoomed ? styles.seatDotNoPickAtOverview : ''
                        }`}
                        style={
                          {
                            ...seatPos,
                            '--seat-accent': bg,
                            ...(hitboxPx != null
                              ? { width: `${hitboxPx}px`, height: `${hitboxPx}px` }
                              : compactEdge && !uniformDomOverlayGhost
                                ? { width: Math.min(gapLimit, compactDotSize), height: Math.min(gapLimit, compactDotSize), border: 0 }
                                : null),
                          } as React.CSSProperties
                        }
                        aria-label={p.title}
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          if (ev.pointerType === 'touch') {
                            touchSeatPressRef.current = { key: visualKey, x: ev.clientX, y: ev.clientY };
                          }
                          showSeatInfo(ev.currentTarget, seatInfo);
                        }}
                        onPointerUp={(ev) => {
                          if (ev.pointerType !== 'touch') return;
                          ev.stopPropagation();
                          ev.preventDefault();
                          const press = touchSeatPressRef.current;
                          touchSeatPressRef.current = null;
                          if (
                            !press ||
                            press.key !== visualKey ||
                            Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 10
                          ) {
                            return;
                          }
                          touchSeatToggleRef.current = { key: visualKey, at: Date.now() };
                          showSeatInfo(ev.currentTarget, seatInfo);
                          updateSelectedDetails(seatInfo, p.available);
                          if (!onSelectionChange) onToggleSeat(p.offerId, p.seat, p.available);
                        }}
                        onPointerEnter={(ev) => {
                          showSeatInfo(ev.currentTarget, seatInfo);
                        }}
                        onPointerLeave={(ev) => {
                          if (ev.pointerType !== 'touch') hideSeatInfo();
                        }}
                        onFocus={(ev) => {
                          showSeatInfo(ev.currentTarget, seatInfo);
                        }}
                        onBlur={hideSeatInfo}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          const touchToggle = touchSeatToggleRef.current;
                          if (touchToggle?.key === visualKey && Date.now() - touchToggle.at < 700) return;
                          if (sectorMode.enabled && !mapZoomed) {
                            focusClickPoint(ev.clientX, ev.clientY);
                            return;
                          }
                          showSeatInfo(ev.currentTarget, seatInfo);
                          updateSelectedDetails(seatInfo, p.available);
                          if (!onSelectionChange) onToggleSeat(p.offerId, p.seat, p.available);
                        }}
                      >
                        {active && !uniformDomOverlayGhost ? <span className={styles.seatDotCheck}>✓</span> : null}
                        <span className={styles.seatDotLabel}>{p.seat}</span>
                      </button>
                    );
                  });
                  })()
                : categorySectorOnlyCheckout
                  ? null
                : sorted.map((row, rowIdx) => {
                    const oid = String(row.Id ?? '');
                    const seats = Array.isArray(row.SeatList) ? row.SeatList.map(String) : [];
                    const pk = getPriceKey(row);
                    const bg = colorForSeat(pk);
                    const n = seats.length;
                    return seats.map((seat, j) => {
                      const { xPct, yPct } = gridSeatPosition(overlay, numRows, maxSeatsInAnyRow, rowIdx, n, j);
                      const visualKey = selectionSeatKey(oid, row.Row, seat);
                      const active = selectedSeatDetails.some((d) => d.key === visualKey);
                      const seatInfo = {
                        key: visualKey,
                        offerId: oid,
                        sector: String(row.Sector ?? ''),
                        row: String(row.Row ?? ''),
                        seat,
                        priceKey: pk,
                      };
                      return (
                        <button
                          key={`${oid}-${seat}`}
                          type="button"
                          data-seat-dot="true"
                          className={`${styles.seatDot} ${active ? styles.seatDotOn : ''}`}
                          style={{
                            left: `${xPct}%`, top: `${yPct}%`, '--seat-accent': bg,
                            transform: numberOverlay && zoom > 2
                              ? `translate(-50%, -50%) scale(${2 / zoom})`
                              : undefined,
                          } as React.CSSProperties}
                          aria-label={`${row.Sector ?? ''} · ряд ${row.Row ?? ''} · место ${seat} · ${pk} ₽`}
                          onPointerDown={(ev) => {
                            ev.stopPropagation();
                            showSeatInfo(ev.currentTarget, seatInfo);
                          }}
                          onPointerEnter={(ev) => {
                            showSeatInfo(ev.currentTarget, seatInfo);
                          }}
                          onPointerLeave={(ev) => {
                            if (ev.pointerType !== 'touch') hideSeatInfo();
                          }}
                          onFocus={(ev) => {
                            showSeatInfo(ev.currentTarget, seatInfo);
                          }}
                          onBlur={hideSeatInfo}
                          onClick={(ev) => {
                            showSeatInfo(ev.currentTarget, seatInfo);
                            updateSelectedDetails(seatInfo, seats);
                            if (!onSelectionChange) onToggleSeat(oid, seat, seats);
                          }}
                        >
                          {active ? <span className={styles.seatDotCheck}>✓</span> : null}
                          <span className={styles.seatDotLabel}>{seat}</span>
                        </button>
                      );
                    });
                  })}
            </div>
            {seatPins.map(pin => (
              <SeatPin
                key={`${pin.x}:${pin.y}`}
                pin={pin}
                sectorTinted={Boolean(tintGroups?.size)}
                width={fitSize.width}
                height={fitSize.height}
                zoom={zoom}
                onClick={() => focusAvailable(pin)}
              />
            ))}
          </div>
          {selectedSectorSummary && sectorPanelCollapsed && !useCategoryQtyUi ? (
            <button
              type="button"
              className={styles.sectorPanelRestore}
              onPointerDown={(ev) => ev.stopPropagation()}
              onClick={() => setSectorPanelCollapsed(false)}
            >
              Показать места
            </button>
          ) : null}
          {selectedSectorSummary && useCategoryQtyUi ? (
            <>
              <div
                className={styles.categoryModalBackdrop}
                aria-hidden="true"
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={() => {
                  if (sectorQtyCheckout) {
                    setSelectedSector(null);
                    return;
                  }
                  resetSectorFocus();
                }}
              />
              <div
                className={styles.categoryModal}
                data-sector-panel="true"
                role="dialog"
                aria-modal="true"
                aria-label={selectedSectorSummary.meta.label}
                onPointerDown={(ev) => ev.stopPropagation()}
              >
                <button
                  type="button"
                  className={styles.categoryModalClose}
                  aria-label="Закрыть"
                  onClick={() => {
                    if (sectorQtyCheckout) {
                      setSelectedSector(null);
                      return;
                    }
                    resetSectorFocus();
                  }}
                >
                  ×
                </button>
                <div className={styles.categoryModalGrid}>
                  <div className={styles.categoryModalVisual}>
                    <div className={styles.categoryModalTitle}>{selectedSectorSummary.meta.label}</div>
                    <div className={styles.categoryModalImageWrap}>
                      {selectedSectorPreviewUrl ? (
                        <img
                          className={styles.categoryModalImage}
                          src={selectedSectorPreviewUrl}
                          alt={
                            hallPreviewSectorCheckout
                              ? `Вид из сектора — ${selectedSectorSummary.meta.label}`
                              : `Вид с трибуны — ${selectedSectorSummary.meta.label}`
                          }
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <div className={styles.categoryModalImageFallback} aria-hidden="true" />
                      )}
                    </div>
                    <p className={styles.categoryModalHint}>
                      {prepaidNutcracker ? 'Категория отражает ваше пожелание. Выбор на схеме не закрепляет места.' : selectedSectorSummary.meta.boxWhole
                        ? 'Места в ложе уже определены — бронируете её целиком. Выкупим билеты на старте продаж и отправим вам.'
                        : sectorQtyCheckout
                          ? hallPreviewSectorCheckout
                            ? 'Предзаказ до старта продаж. Места закрепляем в этом секторе, нумерацию пришлём вместе с билетами.'
                            : 'Выберите количество билетов. Цена единая для зоны (максимальная среди предложений).'
                          : `${categoryModalRowsLabel ? `${categoryModalRowsLabel}. ` : ''}Выберите количество билетов. Система автоматически подберёт лучшие места в выбранных зонах. При заказе более одного билета места будут рядом.`}
                    </p>
                  </div>
                  <div className={styles.categoryModalOffers}>
                    {sessionDateLabel ? (
                      <div className={styles.categoryModalDate}>{sessionDateLabel}</div>
                    ) : null}
                    <p className={styles.categoryModalLead}>
                      {prepaidNutcracker ? PREORDER_TERMS : selectedSectorSummary.meta.boxWhole
                        ? 'Предзаказ на ложу целиком. Билеты пришлём после старта продаж.'
                        : hallPreviewSectorCheckout
                          ? 'Гарантируем места в этом секторе. Ряд и место подтвердим при отправке билетов.'
                          : sectorQtyCheckout
                            ? 'Бронирование по сектору — места подберёт система.'
                            : 'Для вас собраны предложения из разных источников. Выбирайте лучшее!'}
                    </p>
                    <div className={styles.categoryModalOfferList}>
                      {sectorQtyCheckout ? (
                        sectorQtyCap > 0 && selectedSectorSummary.maxPrice != null ? (
                          <div className={styles.categoryModalOfferCard}>
                            <div className={styles.categoryModalOfferTop}>
                              <span className={styles.categoryModalOfferPrice}>
                                {selectedSectorSummary.meta.boxWhole
                                  ? `${formatRub(selectedSectorSummary.maxPrice)} за ложу`
                                  : `${formatRub(selectedSectorSummary.maxPrice)}/за билет`}
                              </span>
                              {selectedSectorSummary.meta.boxWhole ? null : (
                                <div className={styles.categoryQtyRow}>
                                  <button
                                    type="button"
                                    className={`${styles.categoryQtyBtn} ${styles.categoryQtyBtnMinus}`}
                                    aria-label="Меньше"
                                    disabled={categoryModalSelectedCount <= 0}
                                    onClick={() =>
                                      setFieldZoneQty(
                                        selectedSectorSummary.offers,
                                        categoryModalSelectedCount - 1,
                                        selectedSectorSummary.maxPrice!,
                                        selectedSectorSummary.meta.label,
                                        sectorQtyCap,
                                      )
                                    }
                                  >
                                    −
                                  </button>
                                  <span className={styles.categoryQtyValue}>{categoryModalSelectedCount}</span>
                                  <button
                                    type="button"
                                    className={`${styles.categoryQtyBtn} ${styles.categoryQtyBtnPlus}`}
                                    aria-label="Больше"
                                    disabled={categoryModalSelectedCount >= sectorQtyCap}
                                    onClick={() =>
                                      setFieldZoneQty(
                                        selectedSectorSummary.offers,
                                        categoryModalSelectedCount + 1,
                                        selectedSectorSummary.maxPrice!,
                                        selectedSectorSummary.meta.label,
                                        sectorQtyCap,
                                      )
                                    }
                                  >
                                    +
                                  </button>
                                </div>
                              )}
                            </div>
                            <div className={styles.sectorOfferAvail}>
                              {selectedSectorSummary.meta.boxWhole
                                ? `В ложе ${selectedSectorSummary.seatCount || sectorQtyCap} мест · только целиком`
                                : `До ${sectorQtyCap} билетов в заказе`}
                            </div>
                          </div>
                        ) : (
                          <div className={styles.sectorOfferEmpty}>
                            Сейчас в этом секторе нет мест для бронирования.
                          </div>
                        )
                      ) : selectedSectorOffersWithSeats.length > 0 ? (
                        selectedSectorOffersWithSeats.map((offer) => {
                          const oid = String(offer.Id ?? '');
                          const seats = Array.isArray(offer.SeatList) ? offer.SeatList.map(String) : [];
                          const priceKey = getPriceKey(offer);
                          const rowLabel = String(offer.Row ?? '');
                          const prefix = `${oid}|${rowLabel}|`;
                          const selectedCount = selectedSeatDetails.filter((d) => d.key.startsWith(prefix)).length;
                          return (
                            <div key={`${oid}-${rowLabel}-${priceKey}`} className={styles.categoryModalOfferCard}>
                              <div className={styles.categoryModalOfferTop}>
                                <span className={styles.categoryModalOfferPrice}>
                                  {formatRub(Number(priceKey))}/за билет
                                </span>
                                <div className={styles.categoryQtyRow}>
                                  <button
                                    type="button"
                                    className={`${styles.categoryQtyBtn} ${styles.categoryQtyBtnMinus}`}
                                    aria-label="Меньше"
                                    disabled={selectedCount <= 0}
                                    onClick={() => setCategoryOfferQty(offer, selectedCount - 1)}
                                  >
                                    −
                                  </button>
                                  <span className={styles.categoryQtyValue}>{selectedCount}</span>
                                  <button
                                    type="button"
                                    className={`${styles.categoryQtyBtn} ${styles.categoryQtyBtnPlus}`}
                                    aria-label="Больше"
                                    disabled={selectedCount >= seats.length}
                                    onClick={() => setCategoryOfferQty(offer, selectedCount + 1)}
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                              <div className={styles.sectorOfferAvail}>Свободно {seats.length}</div>
                            </div>
                          );
                        })
                      ) : (
                        <div className={styles.sectorOfferEmpty}>
                          Сейчас в этом секторе нет доступных мест для бронирования.
                        </div>
                      )}
                    </div>
                    {onReserveFromMap ? (
                      <Button
                        variant="contained"
                        fullWidth
                        size="large"
                        disabled={categoryModalSelectedCount <= 0 || reservePending}
                        onClick={() => onReserveFromMap()}
                        sx={{ mt: 2, borderRadius: 999, py: 1.2, fontWeight: 800 }}
                      >
                        {prepaidNutcracker ? (reservePending ? 'Оформление…' : 'Оформить предзаказ') : reservePending
                          ? 'Бронирование…'
                          : categoryModalSelectedCount > 0
                            ? selectedSectorSummary.meta.boxWhole
                              ? `Купить ложу · ${formatRub(categoryModalSelectedTotal)}`
                              : `Купить · ${formatRub(categoryModalSelectedTotal)}`
                            : selectedSectorSummary.meta.boxWhole
                              ? 'Купить ложу'
                              : 'Купить'}
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            </>
          ) : selectedSectorSummary && !sectorPanelCollapsed ? (
            <div className={styles.sectorPanel} data-sector-panel="true" onPointerDown={(ev) => ev.stopPropagation()}>
              <div className={styles.sectorPanelActions}>
                <button type="button" className={styles.sectorPanelClose} onClick={() => setSectorPanelCollapsed(true)}>
                  Скрыть
                </button>
                <button type="button" className={styles.sectorPanelClose} onClick={resetSectorFocus}>
                  Вся схема
                </button>
              </div>
              <div className={styles.sectorPanelTitle}>{selectedSectorSummary.meta.label}</div>
              <div className={styles.sectorPanelMeta}>
                {pbiletCategoryCheckout ? (
                  <>
                    {selectedSectorSummary.meta.label}. Выберите количество билетов. Система автоматически подберёт
                    лучшие места в выбранных зонах.
                  </>
                ) : (
                  <>
                    {selectedSectorSummary.seatCount > 0
                      ? `${selectedSectorSummary.seatCount} мест`
                      : 'Нет мест в наличии'}{' '}
                    {selectedSectorSummary.minPrice != null
                      ? `· ${formatRub(selectedSectorSummary.minPrice)}${
                          selectedSectorSummary.maxPrice &&
                          selectedSectorSummary.maxPrice !== selectedSectorSummary.minPrice
                            ? ` - ${formatRub(selectedSectorSummary.maxPrice)}`
                            : ''
                        }`
                      : ''}
                  </>
                )}
              </div>
              <div className={styles.sectorOfferList}>
                {selectedSectorOffersWithSeats.length > 0 ? (
                  pbiletCategoryCheckout ? (
                    selectedSectorOffersWithSeats.map((offer) => {
                      const oid = String(offer.Id ?? '');
                      const seats = Array.isArray(offer.SeatList) ? offer.SeatList.map(String) : [];
                      const priceKey = getPriceKey(offer);
                      const rowLabel = String(offer.Row ?? '');
                      const prefix = `${oid}|${rowLabel}|`;
                      const selectedCount = selectedSeatDetails.filter((d) => d.key.startsWith(prefix)).length;
                      return (
                        <div key={`${oid}-${rowLabel}-${priceKey}`} className={styles.sectorOfferRow}>
                          <div className={styles.sectorOfferHead}>
                            <span>{formatRub(Number(priceKey))}/за билет</span>
                            <span className={styles.sectorOfferAvail}>Свободно {seats.length}</span>
                          </div>
                          <div className={styles.categoryQtyRow}>
                            <button
                              type="button"
                              className={styles.categoryQtyBtn}
                              aria-label="Меньше"
                              disabled={selectedCount <= 0}
                              onClick={() => setCategoryOfferQty(offer, selectedCount - 1)}
                            >
                              −
                            </button>
                            <span className={styles.categoryQtyValue}>{selectedCount}</span>
                            <button
                              type="button"
                              className={styles.categoryQtyBtn}
                              aria-label="Больше"
                              disabled={selectedCount >= seats.length}
                              onClick={() => setCategoryOfferQty(offer, selectedCount + 1)}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    selectedSectorOffersWithSeats.map((offer) => {
                  const oid = String(offer.Id ?? '');
                  const seats = Array.isArray(offer.SeatList) ? offer.SeatList.map(String) : [];
                  const priceKey = getPriceKey(offer);
                  return (
                    <div key={`${oid}-${offer.Row ?? ''}`} className={styles.sectorOfferRow}>
                      <div className={styles.sectorOfferHead}>
                        <span>Ряд {offer.Row ?? '—'}</span>
                        <strong>{formatRub(Number(priceKey))}</strong>
                      </div>
                      <div className={styles.sectorSeatButtons}>
                        {seats.map((seat) => {
                          const detail = {
                            key: selectionSeatKey(oid, offer.Row, seat),
                            offerId: oid,
                            sector: String(offer.Sector ?? selectedSectorSummary.meta.label),
                            row: String(offer.Row ?? ''),
                            seat,
                            priceKey,
                          };
                          const active = selectedSeatDetails.some((d) => d.key === detail.key);
                          return (
                            <button
                              key={seat}
                              type="button"
                              className={`${styles.sectorSeatButton} ${active ? styles.sectorSeatButtonActive : ''}`}
                              onClick={() => updateSelectedDetails(detail, seats)}
                            >
                              {seat}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                    })
                  )
                ) : (
                  <div className={styles.sectorOfferEmpty}>
                    Сейчас в этом секторе нет доступных мест для бронирования.
                  </div>
                )}
              </div>
            </div>
          ) : null}
          {showFanIdNotice ? (
            <div className={styles.fanIdMapToast} role="status">
              <span className={styles.fanIdMapToastIcon} aria-hidden="true">
                !
              </span>
              <span>Внимание! Требуется Fan ID!</span>
            </div>
          ) : null}
          {selectedSeatDetails.length > 0 && !hideSelectionBar && !hallPreviewSectorCheckout ? (
            <div className={styles.selectionBar}>
              {onClearSelection ? (
                <IconButton
                  className={styles.selectionClose}
                  size="small"
                  aria-label="Сбросить выбранные места"
                  onClick={clearSelection}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              ) : null}
              <div className={styles.selectionSummary}>
                <div className={styles.selectionCount}>
                  {selectedPlacesText}
                </div>
                <div className={styles.selectionText}>
                  {selectionMetaText}
                </div>
              </div>
              <div className={styles.selectionActions}>
                <div className={styles.selectionTotal}>{formatRub(selectedTotal)}</div>
                {onReserveFromMap ? (
                  <Button variant="contained" size="small" disabled={reservePending} onClick={() => onReserveFromMap()}>
                    {reservePending ? 'Бронирование…' : 'Забронировать'}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
        {showZoneHint ? (
          <div className={styles.zoneHintLayer} data-zone-hint="true">
            <div className={styles.zoneHintCard} role="status">
              <span className={styles.zoneHintText}>
                <strong>Сектора зала</strong>
                <span>
                  {prepaidNutcracker ? PREORDER_TERMS : 'Партер, амфитеатр, бельэтаж, ярус или ложа. В секторе укажите число мест — ряд и место пришлём с билетами. Ложу берут целиком.'}
                </span>
              </span>
              <button
                type="button"
                className={styles.zoneHintClose}
                aria-label="Скрыть подсказку"
                onClick={dismissZoneHint}
                onPointerDown={(ev) => ev.stopPropagation()}
              >
                ×
              </button>
            </div>
          </div>
        ) : null}
        {ownHintBanner ? (
          <div
            className={`${styles.ownHintLayer}${ownHintLeaving ? ` ${styles.ownHintLeaving}` : ''}`}
            data-testid="own-seats-on-map"
          >
            <div className={styles.ownHintCardWrap} data-own-hint="true">
              <button
                type="button"
                className={styles.ownHintCard}
                onClick={() => {
                  onOwnHintActivate?.();
                  setOwnHintLeaving(true);
                }}
                onPointerDown={(ev) => ev.stopPropagation()}
              >
                <span
                  className={styles.ownHintSwatch}
                  style={{ background: ownHintBanner.color }}
                  aria-hidden
                />
                <span className={styles.ownHintText}>
                  <strong>Выгодное предложение</strong>
                  <span>Ищите места с рамкой — это самая выгодная цена</span>
                </span>
              </button>
              {onOwnHintDismiss ? (
                <button
                  type="button"
                  className={styles.ownHintClose}
                  aria-label="Скрыть"
                  onClick={() => setOwnHintLeaving(true)}
                  onPointerDown={(ev) => ev.stopPropagation()}
                >
                  ×
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {mapPreparing ? (
        <div className={styles.mapPreloader} aria-live="polite" aria-label="Схема загружается">
          <div className={styles.mapPreloaderCard}>
            <span className={styles.mapPreloaderSpinner} aria-hidden="true" />
            <span>Загрузка схемы</span>
          </div>
        </div>
      ) : null}

      {/* Mobile: hover-плашка бессмысленна (только tap). Выбор — в нижней корзине. */}
      {!isCoarsePointer ? (
        <Popper
          open={Boolean(hoverAnchor && hoverSeat)}
          anchorEl={hoverAnchor}
          placement="top"
          modifiers={[{ name: 'offset', options: { offset: [0, 8] } }]}
          sx={{ zIndex: 1600 }}
        >
          {hoverSeat && (
            <Paper elevation={4} sx={{ p: 1.25, maxWidth: 280, borderRadius: 2 }}>
              <Typography variant="body2" sx={{ lineHeight: 1.45 }}>
                <strong>{hoverSeat.sector || 'Сектор'}</strong>, {hoverSeat.row || '—'} ряд, место{' '}
                {hoverSeat.seat}, цена{' '}
                <strong>{formatRub(Number(hoverSeat.priceKey))}</strong>
              </Typography>
            </Paper>
          )}
        </Popper>
      ) : null}

      {!isCoarsePointer ? (
        <Popper
          open={Boolean(hoverSectorAnchor && hoverSector)}
          anchorEl={hoverSectorAnchor as HTMLElement | null}
          placement="top"
          modifiers={[{ name: 'offset', options: { offset: [0, 10] } }]}
          sx={{ zIndex: 30 }}
        >
          {hoverSector && (
            <Paper elevation={4} sx={{ p: 1.35, maxWidth: 260, borderRadius: 2 }}>
              <Typography variant="body2" sx={{ lineHeight: 1.45, color: 'rgba(0,0,0,0.82)' }}>
                <span style={{ color: 'rgba(0,0,0,0.5)' }}>{sectorAvailabilityLabel(hoverSector)}</span>
                <br />
                <strong>{hoverSector.meta.label}</strong>
                <br />
                {sectorPreorderNote(hoverSector) ? (
                  <>
                    <span style={{ color: 'rgba(0,0,0,0.5)' }}>{sectorPreorderNote(hoverSector)}</span>
                    <br />
                  </>
                ) : null}
                <strong>
                  {hoverSector.minPrice != null
                    ? `${formatRub(hoverSector.minPrice)}${
                        hoverSector.maxPrice && hoverSector.maxPrice !== hoverSector.minPrice
                          ? ` - ${formatRub(hoverSector.maxPrice)}`
                          : ''
                      }${hoverSector.meta.boxWhole ? ' за ложу' : '/за билет'}`
                    : 'Цена уточняется'}
                </strong>
              </Typography>
            </Paper>
          )}
        </Popper>
      ) : null}
    </div>
  );
  const missing = [...unmapped.values()].filter(s => seatPassesPriceFilter(s.priceKey));
  // Keep the entire offer selectable together, even if its last seat has no point.
  const offerIds = new Set(missing.map(s => s.offerId));
  const companions: HallSelectedSeat[] = isMdm && missing.length ? nativePlacements
    .filter(p => !p.previewOnly && offerIds.has(p.offerId) && seatPassesPriceFilter(p.priceKey))
    .map(p => ({ key:p.key, offerId:p.offerId, sector:p.sectorLabel, row:p.rowLabel, seat:p.seat, priceKey:p.priceKey })) : [];
  const listSeats = companions.length ? [...companions, ...missing].sort((a,b) =>
    a.row.localeCompare(b.row,'ru',{numeric:true}) || a.seat.localeCompare(b.seat,'ru',{numeric:true})) : missing;
  const circusBoxes = isGreatCircus && missing.length > 0 && missing.every(s => /^ложа [ае]$/i.test(s.sector.trim()));
  const fallbackList = missing.length > 0 && onSelectionChange ? (
    <UnmappedSeats
      key={JSON.stringify([activePriceKeys, missing[0].offerId])}
      listOnly={listOnly}
      seats={listSeats}
      mappedKeys={companions.length ? new Set(companions.map(s => s.key)) : undefined}
      circusBoxes={circusBoxes}
      circus={isGreatCircus}
      mdm={isMdm}
      busy={reservePending}
      selected={parentSelectedSeats ?? selectedSeatDetails}
      expanded={isMdm || isGreatCircus || !!activePriceKeySet || !nativePlacements.some(p => !p.previewOnly && p.offerId)}
      onToggle={group => {
        const current = parentSelectedSeats ?? selectedSeatDetails;
        const keys = new Set(group.map(s => s.key));
        const retained = current.filter(s => !keys.has(s.key));
        const next = current.length - retained.length === keys.size ? retained : [...retained, ...group];
        setSelectedSeatDetails(next);
        onSelectionChange(next);
      }}
    />
  ) : null;
  if (listOnly && onSelectionChange && unmapped.size) {
    return <div style={{width:'100%',overflowY:'auto'}}>
      {fallbackList ?? <p>По выбранной цене мест нет</p>}
      <BdtOverview />
    </div>;
  }
  if (!eligible || !stage || !onSelectionChange) {
    return allowList ? <>{fallbackList}{original}</> : original;
  }
  return <div ref={experiment.marker} style={{width:'100%',minWidth:0}}>
    {fallbackList}
    {experiment.show ? <Fallback stage={stage} fallback={original}>
      <Suspense fallback={original}>
        <Trial showSeatPins={showSeatPins} prepaidNutcracker={prepaidNutcracker} key={trialSession} stage={stage} layout={layoutJson} placements={nativePlacements}
          prices={activePriceKeys} sectors={sectorSummaries} selected={parentSelectedSeats??[]}
          busy={!!reservePending} classic={experiment.classic}
          choose={next=>{setSelectedSeatDetails(next);onSelectionChange(next)}}
          category={(zone,n)=>setFieldZoneQty(zone.offers,n,zone.maxPrice!,zone.meta.label,
            zone.meta.maxQuantity??undefined,{boxWhole:zone.meta.boxWhole})}/>
      </Suspense>
    </Fallback> : original}
  </div>;
}
