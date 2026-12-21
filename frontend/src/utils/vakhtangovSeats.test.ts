import {describe,expect,it} from 'vitest';
import {vakhtangovSeats,vakhtangovRow,vakhtangovSector} from './vakhtangovSeats';
import {parseLayoutSeatPositions} from './svgNativeSeatLayout';
import {buildLabeledSeatIndex,lookupLabeledSeat} from './hallSeatSeatLookup';
import {readFileSync} from 'node:fs';

describe('Vakhtangov main hall', () => {
  it('only aliases the same folding seat letter',()=>{
    expect(vakhtangovSector('партер откидное а','А')).toBe('Партер');
    expect(vakhtangovSector('партер откидное г','Б')).toBe('партер откидное г');
    expect(vakhtangovSector('амфитеатр','А')).toBe('амфитеатр');
  });
  it('ignores other plans',()=>{
    const seats = [{row:'1',seat:'1',sector:'Партер',xPct:20,yPct:30}];
    expect(vakhtangovSeats(null,seats)).toBe(seats);
    expect(vakhtangovSeats({pbilet:{layoutId:'1564'}},seats)).toBe(seats);
  });
  it.runIf(process.env.VAKHTANGOV_MAP)('checks the public layout against the theatre plan',()=>{
    const layout = JSON.parse(readFileSync(process.env.VAKHTANGOV_MAP!, 'utf8')).layout_json;
    const source = parseLayoutSeatPositions(layout);
    const fixed = vakhtangovSeats(layout,source);
    expect(source).toHaveLength(1044);
    expect(fixed).toHaveLength(1055);
    const point = (p:{xPct:number,yPct:number}) => [Math.round(p.xPct*14.94),Math.round(p.yPct*12.92)].join(',');
    const all = new Set(layout.allSeatCoordinates.map(point));
    expect(new Set(fixed.map(point)).size).toBe(fixed.length);
    expect(fixed.every(p=>all.has(point(p)))).toBe(true);
    const index = buildLabeledSeatIndex(fixed);
    for(const [row,seat,xy] of [
      ['1','А','1023,1195'],['2','Г','477,1173'],['7','Б','567,1029'],
      ['12','Б','567,919'],['13','Б','567,897'],['14','Б','568,875'],
      ['17','8','699,809'],['17','9','679,809'],
    ]) expect(point(lookupLabeledSeat(index,'партер',row,seat)!)).toBe(xy);
    expect(lookupLabeledSeat(index,'партер','17','6')).toBeNull();
    for(const seat of ['1','2','3','7','8']){
      const box = lookupLabeledSeat(index,'ложа бенуара 2 левая сторона','1',seat);
      expect(box!.xPct).toBeGreaterThan(79);
    }
    for(const [section,row,seat,x] of [
      ['амфитеатр откидное','1','А',943],['амфитеатр','1','1',924],
      ['амфитеатр откидное','4','Б',529],['амфитеатр','4','21',548],
      ['бельэтаж откидное','1','А',1020],['ложа бенуара 1 левая сторона','0','5',1232],
      ['партер','18','14',609],['ложа бенуара 3 правая сторона','3','8',349],
    ] as const){
      const hit = lookupLabeledSeat(index,vakhtangovSector(section,seat),vakhtangovRow(section,row,seat),seat);
      expect(Math.round(hit!.xPct*14.94)).toBe(x);
    }
    expect(lookupLabeledSeat(index,'амфитеатр','4','22')).toBeNull();
    expect(vakhtangovRow('партер','0')).toBe('0');
    const changed = {...layout, allSeatCoordinates:layout.allSeatCoordinates.slice(1)};
    expect(vakhtangovSeats(changed,source)).toBe(source);
  });
});
