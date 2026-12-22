import { drawSeatLabels, numberInk, rowCaption, visibleLabels } from './hallSeatLabels';
import { expect, it } from 'vitest';
import { capSvgIntrinsicRasterSize } from './svgNativeSeatLayout';
import { seatFocusBounds, seatGaps, spacedSeatRadius, sectorTints, compactHallEdge, allowSeatPins, gridSeatPosition, hallSeatPins } from './hallSeatPins';

it('protects Bolshoi venues, canonical stage aliases and Nutcracker', () => {
  for (const id of ['bolshoi-new-stage', 'bolshoi-historical-stage', 'ГАБТ', 'Камерная сцена Большого театра',
    'Большой театр', 'Щелкунчик', 'Щелкунчик и мышиный король', 'nutcracker']) {
    expect(allowSeatPins('other', id)).toBe(false);
  }
  expect(allowSeatPins('Большой Московский цирк', 'novogodnee-predstavlenie-lepota-bolshoy')).toBe(true);
  expect(allowSeatPins('Малый театр')).toBe(true);
  expect(allowSeatPins()).toBe(false);
});

const point = (xPct: number, yPct = 50) => ({xPct, yPct});

it('counts only sparse sets and uses Russian inflection', () => {
  for (const n of [0, 1, 2, 4, 5, 11, 12, 13]) {
    const pins = hallSeatPins(Array(n).fill(point(20)), 360, 500);
    if (!n || n > 4) expect(pins).toHaveLength(0);
    else expect(pins.map(p => p.label)).toEqual([n + (n === 1 ? ' место' : n < 5 ? ' места' : ' мест')]);
  }
});

it('separates distant groups and merges overlapping buttons on smaller screens', () => {
  const seats = [point(20), point(22), point(32), point(95)];
  expect(hallSeatPins(seats, 360, 300).map(p => p.label)).toEqual(['3 места','1 место']);
  expect(hallSeatPins(seats, 1200, 600).map(p => p.label)).toEqual(['2 места','1 место','1 место']);
});

it('keeps the outline centered on seats at the edges', () => {
  const pins = hallSeatPins([point(1,1),point(99,99)], 300, 300);
  expect(pins[0]).toMatchObject({x:3, y:3});
  expect(pins[1]).toMatchObject({x:297,y:297});
});

it('matches the centered fallback grid', () => {
  expect(gridSeatPosition({x:0,y:0,w:1,h:1},2,5,0,1,0)).toEqual(point(50,25));
});

it('limits the overview by capacity, never by the remaining inventory', () => {
  expect(compactHallEdge(97)).toBe(511);
  expect(compactHallEdge(220)).toBeLessThan(700);
  expect(compactHallEdge(3287)).toBe(0);
  expect(compactHallEdge(0)).toBe(0);
});

it('preserves price colors and uses a neutral outline for mixed prices', () => {
  const seat = {...point(30), color:'#ed5620'};
  expect(hallSeatPins([seat,seat], 390, 600)[0].color).toBe(seat.color);
  expect(hallSeatPins([seat,{...seat,color:'#0055ff'}],390,600)[0].color).toBe('#475569');
});

it('increases SVG resolution without changing inner geometry or unscaled views', () => {
  const src = '<svg viewBox="0 0 300 150"><rect width="100" height="50"/></svg>';
  const svg = capSvgIntrinsicRasterSize(src, undefined, 2048);
  expect(svg).toContain('width="2048"');
  expect(svg).toContain('height="1024"');
  expect(svg).toContain('viewBox="0 0 300 150"><rect width="100" height="50"/>');
  expect(capSvgIntrinsicRasterSize(src)).toBe(src);
  const fixed = '<svg width="300" height="150"></svg>';
  expect(capSvgIntrinsicRasterSize(fixed, undefined, 2048)).toBe(fixed);
});

it('tints only sectors containing actual seats in a shifted viewBox', () => {
  const seats = [{ ...point(25), color: '#f60' }, { ...point(75), color: '#27f' }];
  const box = {minX:-30, minY:10, width:200, height:100};
  const paths = [0, 100, 200];
  const hit = (left: number, x: number, y: number) => x >= left && x < left + 90 && y === 60;
  const groups = sectorTints(seats, paths, box, hit);
  expect([...groups.keys()]).toEqual([0,100]);
  expect(groups.get(0)).toEqual([{x:20, y:60, color:'#f60'}]);
  expect([...sectorTints(seats.slice(1), paths, box, hit).keys()]).toEqual([100]);
  expect(sectorTints([], paths, box, hit).size).toBe(0);
  expect(sectorTints(Array(5).fill(seats[0]), paths, box, hit).size).toBe(0);
  expect(sectorTints(seats, paths, box, () => true).size).toBe(0);
  expect(sectorTints(seats, paths, box, () => false).size).toBe(0);
});

it('frames all available seats of the tapped sector, independently of the tap position', () => {
  const box = {minX:0, minY:0, width:400, height:300};
  const seats = [point(10,20),point(20,80),point(70,50)].map(p=>({...p,color:'#f60'}));
  const groups = sectorTints(seats, ['left','right'], box, (part,x)=>part === (x<200?'left':'right'));
  expect(seatFocusBounds(groups.get('left')!)).toEqual({x:60,y:150,spanX:40,spanY:180});
  expect(seatFocusBounds(groups.get('right')!)).toEqual({x:280,y:150,spanX:0,spanY:0});
});

it('limits radii by the closest available neighbour across cell boundaries', () => {
  const seats = [point(47,20),point(49,20),point(52,24),point(100,100)];
  const gaps = seatGaps(seats,100,100);
  expect(seats.map(p=>gaps.get(p))).toEqual([2,2,5,undefined]);
  for (const gap of [2,3.8,8,12,24]) {
    const normal = spacedSeatRadius(5,5,gap,false);
    const selected = spacedSeatRadius(7,5,gap,true);
    expect(normal * 2 + gap * 0.12).toBeLessThan(gap);
    expect(selected * 2 + gap * 0.26).toBeLessThan(gap);
  }
  expect(spacedSeatRadius(6,8,36,false)).toBe(8);
  expect(spacedSeatRadius(10,5,Infinity,false)).toBe(10);
});

it('labels zoomed seats using the offer at the same position, without guessing missing numbers', () => {
  const box = { width: 400, height: 300, x: -100, y: 0, w: 1000, h: 500 };
  const seat = { sector: 'А', row: '10', seat: '12', xPct: 20, yPct: 30 };
  const offer = { ...seat, seat: '14', color: '#ff6b00' };
  const plan = [seat, { ...seat, xPct: 5 }, { ...seat, xPct: 25, seat: '0' }];
  expect(visibleLabels(plan, [{ ...offer, sector: "Сектор А" }], box)[0].sector).toBe(seat.sector);
  expect(visibleLabels(plan, [offer], box)).toEqual([{ ...offer, x: 100, y: 150, radius: 15 }]);
  expect(visibleLabels([seat, { ...seat, xPct: 21 }], [offer], box)).toEqual([]);
  const pair = visibleLabels([], [offer, { ...offer, seat: '13', xPct: 22.5 }], box);
  expect(pair.map(p => p.radius)).toEqual([10, 10]);
});

it('keeps row suffixes, omits placeholders and contrasts digits with the price color', () => {
  expect(rowCaption('ряд 7А')).toBe('7А');
  for (const row of ['', '-', '0', 'Без ряда']) expect(rowCaption(row)).toBe('');
  expect(numberInk('#ff6b00')).toBe('#111827');
  expect(numberInk('#194790')).toBe('#fff');
});

it('prints only bookable seat numbers and a bare number for their row', () => {
  const box = { width: 400, height: 300, x: 0, y: 0, w: 400, h: 300 };
  const seat = { sector: 'А', row: 'Ряд 9', seat: '12', xPct: 50, yPct: 50, color: '#ff6b00' };
  const plan = [seat, { ...seat, xPct: 60, seat: '13' }, { ...seat, yPct: 70, row: '10' }];
  const printed: string[] = [];
  const ctx = {
    save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    fill() {}, arc() {}, strokeText() {}, measureText: () => ({ width: 10 }),
    fillText: (value: string) => printed.push(value),
  } as unknown as CanvasRenderingContext2D;
  drawSeatLabels(ctx, plan, [], box);
  expect(printed).toEqual([]);
  drawSeatLabels(ctx, plan, [seat], box);
  expect(printed).toEqual(['12', '9']);
});
