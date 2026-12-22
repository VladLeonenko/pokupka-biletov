import { seatGaps } from './hallSeatPins';

export type SeatLabel = {
  xPct: number;
  yPct: number;
  sector: string;
  row: string;
  seat: string;
  color?: string;
  selected?: boolean;
};

export function numberInk(fill: string) {
  if (!/^#[a-f0-9]{6}$/i.test(fill)) return '#172033';
  const [r,g,b] = [1,3,5].map(i => {
    const v = parseInt(fill.slice(i,i+2),16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126*r + 0.7152*g + 0.0722*b > 0.18 ? '#111827' : '#fff';
}

export function rowCaption(value: string) {
  const row = String(value ?? '').trim().replace(/^ряд\s*/i, '');
  return /^[\dа-яёa-z-]{1,6}$/i.test(row) && row !== '0' && row !== '-' ? 'Ряд ' + row : '';
}

type ScreenSeat = SeatLabel & {x:number; y:number; radius:number};
type Screen = {width:number; height:number; x:number; y:number; w:number; h:number};

// Use only supplied coordinates. Offer labels take precedence over the underlying plan.
export function visibleLabels(plan: SeatLabel[], available: SeatLabel[], box: Screen) {
  const byPosition = new Map<string, ScreenSeat>();
  const add = (point: SeatLabel) => {
    const x = box.x + point.xPct * box.w / 100;
    const y = box.y + point.yPct * box.h / 100;
    if (x < -18 || y < -18 || x > box.width + 18 || y > box.height + 18) return;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const key = Number(point.xPct).toFixed(2) + '|' + Number(point.yPct).toFixed(2);
    // Display names in the catalogue can differ from the plan's sector identifier.
    const sector = byPosition.get(key)?.sector ?? point.sector;
    byPosition.set(key, {...point, sector, seat: String(point.seat ?? '').trim(), x, y, radius:0});
  };
  for (const point of plan) add(point);
  for (const point of available) add(point);
  const visible = [...byPosition.values()];
  // A dense overview has no room for individual digits.
  if (visible.length > box.width * box.height / 180) return [];
  const gaps = seatGaps(visible, box.w, box.h);
  for (const seat of visible) {
    seat.radius = Math.min(seat.color ? 15 : 12, (gaps.get(seat) ?? Infinity) * 0.4);
  }
  return visible.filter(p => p.radius >= 9 && /^[0-9а-яёa-z-]{1,5}$/i.test(p.seat) && p.seat !== '0' && p.seat !== '-');
}

export function drawSeatLabels(ctx: CanvasRenderingContext2D, plan: SeatLabel[], available: SeatLabel[], box: Screen) {
  const visible = visibleLabels(plan, available, box);
  if (!visible.length) return;
  const rows = new Map<string, ScreenSeat[]>();
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const p of visible) {
    const row = rowCaption(p.row);
    if (row && p.x >= 0 && p.x <= box.width && p.y >= 0 && p.y <= box.height) {
      const key = p.sector + '|' + row;
      const group = rows.get(key) ?? [];
      group.push(p);
      rows.set(key,group);
    }
  }

  // Follow the row direction, including nearly vertical sections of circular plans.
  const offers = visible.filter(p => p.color);
  const placed: {x:number; y:number; w:number; caption:string; live:boolean}[] = [];
  const overlaps = (p: ScreenSeat, x:number, y:number, w:number) =>
    Math.abs(p.x-x) < w/2+p.radius+2 && Math.abs(p.y-y) < p.radius+12;
  const bands = [...rows.values()].map(points => ({points, live:points.some(p=>p.color)}));
  bands.sort((a,b) => Number(b.live)-Number(a.live));
  const tagFont = '650 11px system-ui, sans-serif';
  ctx.font = tagFont;
  for (const {points,live} of bands) {
    const xs = points.map(p=>p.x);
    const ys = points.map(p=>p.y);
    const vertical = Math.max(...ys)-Math.min(...ys) > Math.max(...xs)-Math.min(...xs);
    points.sort((a,b) => vertical ? a.y-b.y : a.x-b.x);
    if (live && offers.length <= 4) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#9bacc6';
      ctx.beginPath();
      points.forEach((p,i) => {
        const prev = points[i-1];
        if (!prev || Math.hypot(p.x-prev.x,p.y-prev.y)>110) ctx.moveTo(p.x,p.y);
        else ctx.lineTo(p.x,p.y);
      });
      ctx.stroke();
    }
    const caption = rowCaption(points[0].row);
    const w = Math.ceil(ctx.measureText(caption).width)+14;
    for (const side of [-1,1]) {
      const end = side < 0 ? points[0] : points[points.length-1];
      const dx = vertical ? 0 : side*(end.radius+6+w/2);
      const dy = vertical ? side*(end.radius+16) : 0;
      const x = Math.max(6+w/2,Math.min(box.width-6-w/2,end.x+dx));
      const y = Math.max(14,Math.min(box.height-14,end.y+dy));
      if (x > box.width-160 && y < 72) continue;
      if (offers.some(p=>overlaps(p,x,y,w))) continue;
      if (placed.some(p=>Math.abs(p.x-x)<(p.w+w)/2+4 && Math.abs(p.y-y)<25)) continue;
      placed.push({x,y,w,caption,live});
      break;
    }
  }
  for (const p of visible) {
    if (!p.color && placed.some(tag => overlaps(p,tag.x,tag.y,tag.w))) continue;
    const size = Math.min(p.color ? 14 : 11, Math.floor(p.radius * 1.06));
    ctx.font = (p.color ? '700 ' : '500 ') + size + 'px system-ui, sans-serif';
    const max = p.radius * 1.77;
    if (ctx.measureText(p.seat).width > max * 1.25) continue;
    ctx.beginPath();
    ctx.arc(p.x,p.y,p.radius,0,Math.PI*2);
    ctx.fillStyle = p.color || '#e6eaf0';
    ctx.fill();
    if (p.selected) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x,p.y,p.radius+2,0,Math.PI*2);
      ctx.strokeStyle = '#172033';
      ctx.stroke();
    }
    ctx.fillStyle = p.color ? numberInk(p.color) : '#637085';
    ctx.fillText(p.seat,p.x,p.y+0.5,max);
  }

  ctx.font = tagFont;
  for (const {x,y,w,live,caption} of placed) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x-w/2,y-10,w,20,7);
    else ctx.rect(x-w/2,y-10,w,20);
    ctx.fillStyle = live ? '#26354b' : '#fff';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = live ? '#fff' : '#d6dce5';
    ctx.stroke();
    ctx.fillStyle = live ? '#fff' : '#64748b';
    ctx.fillText(caption,x,y+0.5);
  }
  ctx.restore();
}
