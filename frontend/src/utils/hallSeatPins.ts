export const PIN_LIMIT = 4;

// Capacity is the number of seats in the plan, independent of live inventory.
export function compactHallEdge(capacity: number) {
  if (capacity < 2 || capacity > 250) return 0;
  return Math.round(390 + capacity * 1.25);
}

// SVG group names and bolshoiNewStage layout flags are shared by unrelated venues.
export function allowSeatPins(...labels: (string | null | undefined)[]) {
  const identity = labels.filter(Boolean).join(' ').toLowerCase().replace(/ё/g, 'е');
  return !!identity && !/больш(?:ой|ого|ом)\s+театр|габт|bolshoi|bolshoy[-_ ](?:theat|teatr|histor|new|chamber|stage)|щелкунчик|nutcracker|shch(el|yol)kunchik/.test(identity);
}

type Position = { xPct: number; yPct: number; color?: string };

export function gridSeatPosition(rect: {x:number; y:number; w:number; h:number},
  rows: number, columns: number, row: number, count: number, column: number): Position {
  return {
    xPct: 100 * (rect.x + rect.w * ((columns - count) / 2 + column + 0.5) / columns),
    yPct: 100 * (rect.y + rect.h * (row + 0.5) / rows),
  };
}

// Keep the focus target over the seats. Merge touch areas that would overlap.
export function hallSeatPins<T extends Position>(seats: T[], width: number, height: number) {
  if (!width || !height || seats.length > PIN_LIMIT) return [];
  function pin(points: T[]) {
    const xs = points.map(p => p.xPct * width / 100);
    const ys = points.map(p => p.yPct * height / 100);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const y = (Math.min(...ys) + Math.max(...ys)) / 2;
    const n = points.length;
    return {
      points, x, y,
      color: points.every(p => p.color === points[0].color) ? points[0].color : '#475569',
      label: n + (n === 1 ? ' место' : n <= 4 ? ' места' : ' мест'),
      spanX: Math.max(...xs) - Math.min(...xs),
      spanY: Math.max(...ys) - Math.min(...ys),
    };
  }
  const pins: ReturnType<typeof pin>[] = [];
  for (const seat of seats) {
    let next = pin([seat]);
    for (;;) {
      const i = pins.findIndex(p =>
        Math.abs(p.x - next.x) < 44 + (p.spanX + next.spanX) / 2 &&
        Math.abs(p.y - next.y) < 44 + (p.spanY + next.spanY) / 2);
      if (i < 0) break;
      next = pin([...pins.splice(i, 1)[0].points, ...next.points]);
    }
    pins.push(next);
  }
  return pins;
}

// Resolve by the rendered coordinates, never by similar-looking sector names.
// Leave ambiguous overlaps and points outside the plan unpainted.
export function sectorTints<T>(
  seats: (Position & {color: string})[],
  paths: T[],
  box: { minX: number; minY: number; width: number; height: number },
  contains: (path: T, x: number, y: number) => boolean,
) {
  const groups = new Map<T, {x: number; y: number; color: string}[]>();
  if (seats.length > PIN_LIMIT) return groups;
  for (const seat of seats) {
    const x = box.minX + box.width * seat.xPct / 100;
    const y = box.minY + box.height * seat.yPct / 100;
    const hits = paths.filter(path => contains(path, x, y));
    if (hits.length !== 1) continue;
    const points = groups.get(hits[0]) ?? [];
    points.push({x, y, color: seat.color});
    groups.set(hits[0], points);
  }
  return groups;
}

export function paintSectorTints(
  ctx: CanvasRenderingContext2D,
  groups: ReturnType<typeof sectorTints<Path2D>>,
  scale: number,
) {
  for (const [path, points] of groups) {
    ctx.save();
    ctx.clip(path);
    const colors = new Set(points.map(p => p.color));
    ctx.fillStyle = colors.size === 1 ? points[0].color : '#9285d9';
    ctx.globalAlpha = colors.size === 1 ? 0.15 : 0.09;
    ctx.fill(path);
    // Keep the exact price color on the dots. Fade the tint towards the aisle.
    const radius = 108 / scale;
    const painted: typeof points = [];
    for (const point of points) {
      if (painted.some(p => p.color === point.color &&
        Math.hypot(p.x - point.x, p.y - point.y) < radius / 2)) continue;
      const {x, y, color} = point;
      const wash = ctx.createRadialGradient(x, y, 0, x, y, radius);
      wash.addColorStop(0, color);
      wash.addColorStop(1, /^#[0-9a-f]{6}$/i.test(color) ? color + '00' : 'transparent');
      ctx.fillStyle = wash;
      ctx.globalAlpha = 0.19;
      ctx.fill(path);
      painted.push(point);
    }
    ctx.restore();
  }
}
