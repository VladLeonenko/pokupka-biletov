export const PIN_LIMIT = 12;

// SVG group names and bolshoiNewStage layout flags are shared by unrelated venues.
export function allowSeatPins(...labels: (string | null | undefined)[]) {
  const identity = labels.filter(Boolean).join(' ').toLowerCase().replace(/ё/g, 'е');
  return !!identity && !/больш(?:ой|ого|ом)\s+театр|габт|bolshoi|bolshoy[-_ ](?:theat|teatr|histor|new|chamber|stage)|щелкунчик|nutcracker|shch(el|yol)kunchik/.test(identity);
}

type Position = { xPct: number; yPct: number };

export function gridSeatPosition(rect: {x:number; y:number; w:number; h:number},
  rows: number, columns: number, row: number, count: number, column: number): Position {
  return {
    xPct: 100 * (rect.x + rect.w * ((columns - count) / 2 + column + 0.5) / columns),
    yPct: 100 * (rect.y + rect.h * (row + 0.5) / rows),
  };
}

// Group by screen distance at fit zoom. The target stays on the actual seats,
// even when the button has to move inward at the edge of the plan.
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
      left: Math.max(54, Math.min(width - 54, x)),
      top: Math.max(21, Math.min(height - 21, y < 54 ? y + 30 : y - 30)),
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
        Math.abs(p.left - next.left) < 108 && (Math.abs(p.top - next.top) < 52 || Math.abs(p.y - next.y) < 54));
      if (i < 0) break;
      next = pin([...pins.splice(i, 1)[0].points, ...next.points]);
    }
    pins.push(next);
  }
  return pins;
}
