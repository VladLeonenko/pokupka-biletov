import type { SvgNativeSeat } from './svgNativeSeatLayout';

// Only these supplier labels are equivalent on the MHT main stage.
// Preserve letters, row zero, side and fold-down status. Never infer a seat by position.
const sectors = new Map([
  ['бенуар, ложа правая', 'ложа бенуара правая'],
  ['бенуар, ложа левая', 'ложа бенуара левая'],
  ['партер, откидные а', 'партер откидное а'],
  ['партер, откидные б', 'партер откидное б'],
  ['бельэтаж, левая сторона (откидное б)', 'бельэтаж, левая сторона, откидное'],
  ['бельэтаж, правая сторона (откидное а)', 'бельэтаж, правая сторона, откидное'],
]);
const clean = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const key = (sector: string, row: unknown, seat: unknown) =>
  JSON.stringify([sector, clean(row), clean(seat)]);

export function buildMhtSeatAliases(seats: SvgNativeSeat[]) {
  const index = new Map<string, SvgNativeSeat | null>();
  const points = new Set<string>();
  const duplicates = new Set<string>();
  const point = (s: SvgNativeSeat) => s.xPct + ':' + s.yPct;
  for (const s of seats) {
    const pos = point(s);
    if (points.has(pos)) duplicates.add(pos);
    points.add(pos);
    const id = key(clean(s.sector), s.row, s.seat);
    index.set(id, index.has(id) ? null : s);
  }
  return (sector: unknown, row: unknown, seat: unknown) => {
    const canonical = sectors.get(clean(sector));
    const hit = canonical && index.get(key(canonical, row, seat));
    return hit && !duplicates.has(point(hit)) ? hit : null;
  };
}

// The supplier often omits the visibility suffix. Only mark matching individual seats.
export function mhtRestrictedAmphitheatre(sector: unknown, row: unknown, seat: unknown) {
  return clean(sector)==='амфитеатр' && clean(row)==='2' && ['5','14'].includes(clean(seat));
}

export function mhtRestrictedSeats(layout: unknown) {
  const seats = (layout as { seats?: SvgNativeSeat[] } | null)?.seats;
  const restricted = new Set<string>();
  if (Array.isArray(seats)) {
    for (const seat of seats) {
      const match = /^(балкон, (?:левая|правая) сторона) с ограниченной видимостью$/.exec(clean(seat?.sector));
      if (mhtRestrictedAmphitheatre(seat?.sector,seat?.row,seat?.seat)) restricted.add(key('амфитеатр',seat.row,seat.seat));
      if (match) restricted.add(key(match[1], seat.row, seat.seat));
    }
  }
  return (sector: unknown, row: unknown, seat: string) => restricted.has(key(clean(sector), row, seat));
}

// The generic seatMapKey removes "№1" etc. before deduplication. Retain the
// number on this stage: boxes 1 and 5 both have seats 1–4, on opposite sides.
export function mhtBoxLabel(value: unknown): string | undefined {
  const match = /^ложа бельэтажа №?\s*(\d+)$/.exec(clean(value));
  return match ? 'ложа бельэтажа ' + match[1] : undefined;
}

export function preserveMhtBoxNumbers(layout: unknown): unknown {
  const data = layout as { seats?: SvgNativeSeat[] } | null;
  if (!Array.isArray(data?.seats)) return layout;
  return { ...data, seats: data.seats.map(s => {
    const sector = mhtBoxLabel(s?.sector);
    return sector ? { ...s, sector } : s;
  }) };
}
