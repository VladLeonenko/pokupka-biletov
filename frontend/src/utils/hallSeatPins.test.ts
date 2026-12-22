import { expect, it } from 'vitest';
import { allowSeatPins, gridSeatPosition, hallSeatPins } from './hallSeatPins';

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
    if (!n || n > 12) expect(pins).toHaveLength(0);
    else expect(pins.map(p => p.label)).toEqual([n + (n === 1 ? ' место' : n < 5 ? ' места' : ' мест')]);
  }
});

it('separates distant groups and merges overlapping buttons on smaller screens', () => {
  const seats = [point(20), point(22), point(40), point(95)];
  expect(hallSeatPins(seats, 360, 300).map(p => p.label)).toEqual(['3 места','1 место']);
  expect(hallSeatPins(seats, 1200, 600).map(p => p.label)).toEqual(['2 места','1 место','1 место']);
});

it('keeps focus on seats and labels in bounds at the edges', () => {
  const pins = hallSeatPins([point(1,1),point(99,99)], 300, 300);
  expect(pins[0]).toMatchObject({x:3, y:3, left:54, top:33});
  expect(pins[1]).toMatchObject({x:297,y:297,left:246,top:267});
});

it('matches the centered fallback grid', () => {
  expect(gridSeatPosition({x:0,y:0,w:1,h:1},2,5,0,1,0)).toEqual(point(50,25));
});
