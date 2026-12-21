import {describe, expect, it} from 'vitest';
import {readFileSync} from 'node:fs';
import {circusHall,exactCircusKey,ramtNeedsList, bdtOverview, hodzhaHall, performanceHall} from './performanceHall';

describe('production-specific seating', () => {
  const nations = '6052f80413cd03003015deb6';
  const bdt = '6396b7f0d6cfc5004d20db64';
  const hodzha = '6735c3a7569a15f2087b9049';
  const chto = '6735c3a8569a15f2087ba45d';
  it('requires both the stage and repertoire', () => {
    expect(performanceHall(hodzha,nations)).toBe('hodzha');
    expect(performanceHall(chto,bdt)).toBe('chto');
    expect(performanceHall(hodzha,bdt)).toBeNull();
    expect(performanceHall(chto,nations)).toBeNull();
    expect(performanceHall('other',bdt)).toBeNull();
    expect(performanceHall('other',nations)).toBeNull();
  });
  it('matches the 126 numbered seats of the official plan', () => {
    const base = {seats:Array(105)};
    const map = hodzhaHall(base)!;
    expect(base.seats).toHaveLength(105);
    expect(map.layout.seats).toHaveLength(126);
    expect(map.svg.match(/<circle /g)).toHaveLength(126);
    for(const [i,s] of map.layout.seats.entries()){
      expect([s.sector,+s.row,+s.seat]).toEqual(['Партер',1+Math.floor(i/21),1+i%21]);
      expect(Math.round(s.xPct*5.2)*4-32).toBe(168+80*(+s.seat-1));
      expect(Math.round(s.yPct*1.9)*4-32).toBe(168+80*(+s.row-1));
    }
  });
  it('does not replace a new stage plan', () => {
    expect(hodzhaHall({seats:Array(126)})).toBeNull();
    expect(hodzhaHall(null)).toBeNull();
  });
  it('keeps all 400 points of the BDT overview unnumbered', () => {
    const points=bdtOverview();
    expect(points).toHaveLength(400);
    expect(new Set(points.map(p=>p.join(','))).size).toBe(400);
    expect(points.filter(([,y])=>y===250)).toHaveLength(20);
    expect(points.filter(([,y])=>y===200)).toHaveLength(12);
  });
});

it('keeps exact RAMT sections and avoids guessing a side for unlabelled seats',()=>{
  const stage = '5f4d7f1d9a3e0700303116ba';
  const layout = {pbilet:{layoutId:'1659'},sectorMode:{sectors:[{label:'Партер, середина'}]}};
  const generic = [{Sector:'партер'}];
  expect(ramtNeedsList(stage,layout,generic)).toBe(true);
  expect(ramtNeedsList(stage,layout,[{Sector:'партер, середина'}])).toBe(false);
  expect(ramtNeedsList(stage,layout,[{Sector:'1 ярус, правая сторона, места с ограниченной видимостью'}])).toBe(true);
  expect(ramtNeedsList(stage,{...layout,seats:[{}]},generic)).toBe(false);
  expect(ramtNeedsList('other',layout,generic)).toBe(false);
});

it('keeps circus sectors distinct and never folds seat suffixes',()=>{
  expect(exactCircusKey('Сектор В','22',82)).not.toBe(exactCircusKey('Сектор Б',22,'82'));
  expect(exactCircusKey(' сектор в ','22','82')).toBe(exactCircusKey('Сектор В',22,82));
  expect(circusHall({},'')).toBeNull();
});
it.runIf(process.env.CIRCUS_MAP)('aligns the arena, including box E row 2 seat 4, with Intickets',()=>{
  const data=JSON.parse(readFileSync(process.env.CIRCUS_MAP!, 'utf8'));
  const rotated=circusHall(data.layout_json,data.svg_markup)!;
  const seats=rotated.layout.seats;
  expect(seats).toHaveLength(3287);
  expect(new Set(seats.map(p=>exactCircusKey(p.sector,p.row,p.seat))).size).toBe(3287);
  const target=seats.find(s=>s.sector==='Ложа Е'&&s.row==='2'&&s.seat==='4')!;
  expect(target.xPct).toBeCloseTo(61.01);
  expect(target.yPct).toBeCloseTo(94.37);
  for (const label of rotated.layout.hallMapLabels) {
    const a=('rotate' in label ? Number(label.rotate) : 0)*Math.PI/180;
    const overlapped=seats.some(s=>{
      const dx=s.xPct*21.67-label.x,dy=s.yPct*21.66-label.y;
      return Math.abs(dx*Math.cos(a)+dy*Math.sin(a))<label.fontSize*3.4 &&
        Math.abs(dy*Math.cos(a)-dx*Math.sin(a))<label.fontSize*0.7;
    });
    expect(overlapped).toBe(false);
  }
  expect(rotated.svg).toContain('Манеж');
  expect(rotated.svg).toContain('Оркестр');
  expect(rotated.layout.sectorMode.sectors.every(s=>rotated.svg.includes(s.path))).toBe(true);
  expect(circusHall(rotated.layout,rotated.svg)).toBeNull();
});
