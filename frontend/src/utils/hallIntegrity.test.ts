import {describe,it,expect} from 'vitest';
import {alternateVakhtangovStage, malyBox, malyLayout} from './performanceHall';
import {mhtRestrictedSeats} from './mhtSeatAliases';
import {parseLayoutSeatPositions} from './svgNativeSeatLayout';
import {buildLabeledSeatIndex,labeledSeatLookupKeys} from './hallSeatSeatLookup';

describe('Stage identity and seat identity',()=>{
  it('distinguishes three Vakhtangov stages',()=>{
    expect(alternateVakhtangovStage('5f3dedaa08192a003157dc6d')).toBeNull();
    expect(alternateVakhtangovStage('5f3dee4f08192a003157dc71')).toBe('Новая сцена');
    expect(alternateVakhtangovStage('5f3def3508192a003157dc76')).toBe('Студия');
    expect(alternateVakhtangovStage(null)).toBeNull();
  });
  it('preserves box number, side and level while indexing identical row and seat',()=>{
    const names=['Ложа бельэтажа №3, левая сторона','Ложа бельэтажа №6, левая сторона',
      'Ложа бельэтажа №3, правая сторона','Ложа бенуара №3, левая сторона',
      'Ложа первого яруса №3, левая сторона'];
    const layout={seats:names.map((sector,i)=>({sector,row:'1',seat:'2',xPct:i+5,yPct:30}))};
    const seats=parseLayoutSeatPositions(malyLayout(layout));
    expect(seats).toHaveLength(names.length);
    const index=buildLabeledSeatIndex(seats);
    const get=(sector:string)=>index.get(labeledSeatLookupKeys(malyBox(sector),'1','2')[0]);
    names.forEach((name,i)=>expect(get(name)?.xPct).toBe(i+5));
    expect(get('Ложа бельэтажа №4, левая сторона')).toBeUndefined();
    expect(layout.seats[0].sector).toEqual(names[0]);
  });
  it('shows the MHT warning only on the two affected amphitheatre seats',()=>{
    const restricted=mhtRestrictedSeats({seats:['4','5','6','14'].map(seat=>({sector:'Амфитеатр',row:'2',seat}))});
    expect(['4','5','6','14'].filter(n=>restricted('амфитеатр','2',n))).toEqual(['5','14']);
    expect(restricted('партер','2','5')).toBe(false);
    expect(restricted('амфитеатр','3','14')).toBe(false);
  });
});
