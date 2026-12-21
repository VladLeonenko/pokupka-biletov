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

const smallRamt='5f4d7fb59a3e0700303116be';
const simonovChamber='5f3deede08192a003157dc74';
const simonovDiary='67166acb58f79d00302775b4';
const simonovTanya='5f3def9308192a003157dc78';
const shows=[
  [smallRamt,'6735c3a7569a15f2087b8dd5',[10,12,11,11,11,12]],
  [smallRamt,'6735c3a7569a15f2087b8dce',[9,8,7,7,7,7,7,5,3]],
  [smallRamt,'6b0d3cba5d57588433dca6c5',[30,30]],
  [smallRamt,'6b08602b51b48d261ff66314',[9,9,8,8,7,7,6,5]],
  [simonovChamber,'6735c3a7569a15f2087b8afe',[...Array(11).fill(8),4,8,8,8,3]],
  [simonovDiary,'6735c3a7569a15f2087b8b06',[19,26,32,24,16]],
  [simonovTanya,'693ac9f446a4d000309ec9fa',[19,26,32,24,16]],
];
for (const [stage,id,counts] of shows) {
  test('Check every numbered row and production guard '+id,()=>{
    const {layout_json:layout}=productionPlan(stage,id);
    assert.equal(layout.productionId,id);
    assert.equal(layout.productionStage,stage);
    assert.equal(productionPlan(stage,id,true).layout_json,null);
    assert.equal(productionPlan(stage,'unknown'),null);
    assert.equal(productionPlan(stage===simonovTanya?simonovDiary:simonovTanya,id),null);
    assert.equal(layout.seats.length,counts.reduce((a,b)=>a+b));
    assert.equal(new Set(layout.seats.map(s=>[s.xPct,s.yPct].join())).size,layout.seats.length);
    counts.forEach((n,i)=>{
      const row=layout.seats.filter(s=>s.row===String(i+1));
      assert.deepEqual(row.map(s=>s.seat),Array.from({length:n},(_,j)=>String(j+1)));
      const reverse=stage===simonovTanya||stage===simonovDiary;
      assert(row.every((s,j)=>!j||(reverse?s.xPct<row[j-1].xPct:s.xPct>row[j-1].xPct)));
    });
  });
}
test('Only Detective has restricted-view seats, and chamber row 12 starts to the right of the aisle',()=>{
  const detective=productionPlan(smallRamt,shows[0][1]).layout_json;
  assert.equal(detective.restrictedStalls.length,11);
  assert(detective.restrictedStalls.includes('3:10'));
  assert(!productionPlan(smallRamt,shows[1][1]).layout_json.restrictedStalls);
  const chamber=productionPlan(simonovChamber,shows[4][1]).layout_json;
  assert(chamber.seats.filter(s=>s.row==='12').every(s=>s.xPct>50));
});
