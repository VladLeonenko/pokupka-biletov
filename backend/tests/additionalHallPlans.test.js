import test from 'node:test';
import assert from 'node:assert/strict';
import {SMALL,NEW,KVN,LIVE,productionPlan} from '../services/additionalHallPlans.js';

for (const [stage,id,total] of [
  [SMALL,'6735c3a7569a15f2087b7e72',202],
  [NEW,'6940391446a4d000309eca5e',99],
  [KVN,'6a61c04946a4d000309ed102',794],
  [LIVE,'6941aa8d46a4d000309eca64',8017],
]) {
  test('Verified production only, unique coordinates and numbers '+stage,()=>{
    assert.equal(productionPlan(stage,''),null);
    assert.equal(productionPlan(stage,id,true).layout_json,null);
    const {seats,sectorMode}=productionPlan(stage,id).layout_json;
    assert.equal(seats.length,total);
    assert.equal(sectorMode.sectors.reduce((n,s)=>n+s.totalSeats,0),total);
    assert.equal(new Set(seats.map(s=>[s.sector,s.row,s.seat].join('|'))).size,total);
    assert.equal(new Set(seats.map(s=>[s.xPct,s.yPct].join('|'))).size,total);
    assert(seats.every(s=>s.xPct>0&&s.xPct<100&&s.yPct>0&&s.yPct<100));
    const find=(r,n,name='Партер')=>seats.find(s=>s.row===String(r)&&s.seat===String(n)&&s.sector===name);
    if(stage===KVN){
      assert(find(17,15).xPct-find(17,16).xPct>17);
      assert(find(1,9,'Ложа центр'));
      assert(!find(19,27));
    }else if(stage===LIVE){
      assert.equal(find(1,1,'Сектор 101').xPct,1111*40/3440);
      assert(find(5,31));
      assert(find(11,22,'Сектор 112'));
    }else{
      assert(find(1,1).xPct<find(1,2).xPct);
      assert(find(1,1).yPct>find(2,1).yPct);
      if(stage===NEW){
        assert(!find(1,14));
        assert(find(1,10,'Галерея').xPct<50);
      }else assert(find(10,22)&&!find(9,21));
    }
  });
}
test('Do not borrow the regular plan for other productions',()=>{
  for(const id of ['6735c3a7569a15f2087b7e81','6735c3a7569a15f2087b7e6c','6940391446a4d000309eca5e'])
    assert.equal(productionPlan(SMALL,id),null);
  assert.equal(productionPlan(LIVE,'6ac73151e7a769003011e99e'),null);
});
