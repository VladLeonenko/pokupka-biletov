import { describe, expect, it } from 'vitest';
import { parseLayoutSeatPositions, seatMapKey } from './svgNativeSeatLayout';
import { buildMhtSeatAliases, mhtRestrictedSeats, preserveMhtBoxNumbers } from './mhtSeatAliases';

const right = { sector: 'Ложа бенуара правая', row: '0', seat: '19', xPct: 20, yPct: 40 };

describe('МХТ, основная сцена', () => {
  it.each([
    ['бенуар, ложа правая', 'Ложа бенуара правая', '0', '19'],
    ['бенуар, ложа левая', 'Ложа бенуара левая', '0', '21'],
    ['партер, откидные а', 'Партер откидное А', '18', 'А'],
    ['партер, откидные б', 'Партер откидное Б', '7', 'Б'],
    ['бельэтаж, левая сторона (откидное б)', 'Бельэтаж, левая сторона, откидное', '5', 'Б'],
    ['бельэтаж, правая сторона (откидное а)', 'Бельэтаж, правая сторона, откидное', '5', 'А'],
  ])('находит %s с сохранением ряда и номера', (from, sector, row, seat) => {
    const point = { ...right, sector, row, seat };
    const lookup = buildMhtSeatAliases([point]);
    expect(lookup(from.toUpperCase(), Number(row), seat)).toBe(point);
    expect(lookup(from, row + 'а', seat)).toBeNull();
    expect(lookup(from, row, seat + '1')).toBeNull();
  });

  it('не переносит места на другую сторону и не выбирает неоднозначную точку', () => {
    expect(buildMhtSeatAliases([right])('бенуар, ложа левая', 0, '19')).toBeNull();
    for (const other of [{ ...right, xPct: 50 }, { ...right, seat: '20' }]) {
      expect(buildMhtSeatAliases([right, other])('бенуар, ложа правая', '0', '19')).toBeNull();
    }
  });

  it('отмечает только номера из подсектора с ограниченной видимостью', () => {
    const sector = 'Балкон, левая сторона';
    const restricted = mhtRestrictedSeats({seats: [
      { ...right, sector: sector + ' с ограниченной видимостью', row: '3', seat: '10' },
    ]});
    expect(restricted(sector, '3', '10')).toBe(true);
    expect(restricted(sector, '3', '4')).toBe(false);
    expect(restricted('Балкон, правая сторона', '3', '10')).toBe(false);
  });
});

it('сохраняет одинаковые номера кресел в разных ложах до устранения дублей', () => {
  const a = { ...right, sector: 'Ложа бельэтажа №1', seat: '2', row: '1' };
  const b = { ...a, sector: 'Ложа бельэтажа №5', xPct: 80 };
  const points = parseLayoutSeatPositions(preserveMhtBoxNumbers({ seats: [a, b] }));
  expect(points.map(p => p.xPct)).toEqual([20, 80]);
  expect(new Set(points.map(p => seatMapKey(p.sector, p.row, p.seat))).size).toBe(2);
  expect(a.sector).toBe('Ложа бельэтажа №1');
});
