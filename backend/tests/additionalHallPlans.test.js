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
  for(const id of ['unknown','6940391446a4d000309eca5e'])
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

import { NEW_SPACE, TABAKOV_GUEST, resolveProductionPlan } from '../services/additionalHallPlans.js';

test('New Space has two different 69-seat plans with gaps in numbering',()=>{
  const notebook=productionPlan(NEW_SPACE,'6735c3a7569a15f2087b888e').layout_json.seats;
  const photo=productionPlan(NEW_SPACE,'693aca2646a4d000309ec9fc').layout_json.seats;
  for (const seats of [notebook,photo]) {
    assert.equal(new Set(seats.map(s=>s.row+':'+s.seat)).size,69);
    assert.equal(new Set(seats.map(s=>s.xPct+':'+s.yPct)).size,69);
    assert(seats.every(s=>s.xPct>0&&s.xPct<100&&s.yPct>0&&s.yPct<100));
    assert(!seats.some(s=>s.row==='3'&&+s.seat<4));
  }
  assert(notebook.some(s=>s.row==='1'&&s.seat==='15'));
  assert(!photo.some(s=>s.row==='1'&&s.seat==='15'));
  assert(photo.some(s=>s.row==='2'&&s.seat==='17'));
  assert(!notebook.some(s=>s.row==='2'&&s.seat==='17'));
  const common=productionPlan(NEW_SPACE,'6735c3a7569a15f2087b8891').layout_json.seats;
  assert.equal(common.length,63);
  for (const seat of common) {
    for (const plan of [notebook,photo])
      assert.deepEqual(seat,plan.find(s=>s.row===seat.row && s.seat===seat.seat));
  }
  for(const [row,numbers] of [[4,[5,6,7,8]],[1,[3,4,5,6]],[3,[5,6]]])
    for(const n of numbers) assert(common.some(s=>+s.row===row && +s.seat===n));
  for(const id of ['6735c3a7569a15f2087b8890','unknown'])
    assert.equal(productionPlan(NEW_SPACE,id),null);
});

test('Guest performances use host coordinates but keep the supplier stage and dates',async()=>{
  const id='6735c3a8569a15f2087ba5c4';
  const layout={layoutMode:'svgNative',seats:Array(686).fill({})};
  const pool={query:async(sql,params)=>{
    assert.deepEqual(params,['6027bcf4cd73ba0030c21d38']);
    return {rows:[{svg_markup:'<svg/>',layout_json:layout}]};
  }};
  assert.equal(await resolveProductionPlan(null,TABAKOV_GUEST,'other'),null);
  assert.equal((await resolveProductionPlan(null,TABAKOV_GUEST,id,true)).svg_markup_deferred,true);
  const map=await resolveProductionPlan(pool,TABAKOV_GUEST,id);
  assert.equal(map.stage_external_id,TABAKOV_GUEST);
  assert.equal(map.layout_json.productionId,id);
  assert.deepEqual(map.layout_json.productionDates,['2027-01-28','2027-02-10','2027-02-27']);
  assert.equal(layout.productionId,undefined);
  layout.seats.pop();
  assert.equal(await resolveProductionPlan(pool,TABAKOV_GUEST,id),null);
});

for (const [stage,id,total] of [
  [SMALL,'6735c3a7569a15f2087b7e81',248],
  [SMALL,'6735c3a7569a15f2087b7e6c',218],
  ['6027aa90cd73ba0030c21d08','6735c3a8569a15f2087b93be',144],
  ['6027aad2cd73ba0030c21d0c','6735c3a7569a15f2087b7e00',85],
  ['6910b34346a4d000309ec8ca','6910b4f246a4d000309ec8cd',295],
]) {
  test('Production-specific numbered seats '+id,()=>{
    assert.equal(productionPlan(stage,'unknown'),null);
    assert.equal(productionPlan(NEW,id),null);
    assert.equal(productionPlan(stage,id,true).layout_json,null);
    const {seats,productionId,productionStage}=productionPlan(stage,id).layout_json;
    assert.equal(productionId,id);
    assert.equal(productionStage,stage);
    assert.equal(seats.length,total);
    assert.equal(new Set(seats.map(s=>[s.sector,s.row,s.seat].join('|'))).size,total);
    assert.equal(new Set(seats.map(s=>[s.xPct,s.yPct].join('|'))).size,total);
    assert(seats.every(s=>s.xPct>0&&s.xPct<100&&s.yPct>0&&s.yPct<100));
    const at=(r,n,name='Партер')=>seats.find(s=>+s.row===r&&+s.seat===n&&s.sector===name);
    if(total===248){
      assert(!at(1,19,'Сектор Г'));
      assert(at(1,5,'Сектор Г').xPct>at(1,5,'Сектор Б').xPct);
      assert(at(5,20,'Сектор А').xPct<at(5,1,'Сектор А').xPct);
      assert(at(4,12,'Сектор В').yPct>90);
    }
    if(total===218)assert(at(11,18)&&!at(1,17));
    if(total===144)assert(at(11,6).xPct>at(11,7).xPct);
    if(total===85){
      assert(at(7,8,'Сектор Б')&&!at(7,8,'Сектор А'));
      assert(at(2,1,'Сектор Б').xPct<at(2,1,'Сектор А').xPct);
    }
    if(total===295)assert(at(10,25).xPct<at(10,11).xPct);
  });
}

for (const [stage,id,total,sector,row,seat,missing] of [
  ['66f1711109a369003081a03a','6735c3a7569a15f2087b894c',12605,'сектор c2','1','3','2'],
  ['5fd89ce97da1fe003118c7fc','6735c3a8569a15f2087b9659',1529,'партер','10','10','11'],
  ['5eedcef80d3a2a00310b4c90','6b057fdf51b48d261fe65a1e',1556,'бельэтаж левый','1','7','999'],
]) {
  test('Numbered hall and production isolation '+stage,()=>{
    assert.equal(productionPlan(stage,'other'),null);
    assert.equal(productionPlan(SMALL,id),null);
    assert.equal(productionPlan(stage,id,true).layout_json,null);
    const {seats,productionId}=productionPlan(stage,id).layout_json;
    assert.equal(productionId,id);
    assert.equal(seats.length,total);
    assert.equal(new Set(seats.map(s=>[s.sector,s.row,s.seat].join('|'))).size,total);
    assert.equal(new Set(seats.map(s=>[s.xPct,s.yPct].join('|'))).size,total);
    assert(seats.every(s=>s.xPct>0&&s.xPct<100&&s.yPct>0&&s.yPct<100));
    const present=n=>seats.some(s=>s.sector===sector&&s.row===row&&s.seat===n);
    assert(present(seat));
    assert(!present(missing));
  });
}

for (const [stage,id,sector,row,seat,total] of [
  ['61ee2dfc594206004ea0247a', '6b071bd451b48d261fefb71e', 'vip center', '6', '35', 270],
  ['60b862f1cffddd0030ca265d', '6a38e68f46a4d000309ed012', 'партер', '1', '6', 97],
  ['603ad0e413cd03003015d809', '6735c3a7569a15f2087b7b4f', 'партер', '2', '7', 298],
  ['6b1929e99cdb910030e37c83', '6b192aabb1ec64b4967d629d', 'партер', '11', '32', 739],
  ['6557c5863bd226003014fbcb', '697dd24146a4d000309ecc36', 'партер', '2', '7', 126],
  ['639ca356d6cfc5004d20dd17', '6b0860cb51b48d261ff66aa2', 'партер', '1', '8', 605],
  ['5f5f29bedfdc28003038f107', '6735c3a8569a15f2087b922f', 'партер', '1', '11', 1760],
  ['5f917bba35dae10030191e22', '6b004191d75a849eeddc4c98', 'партер', '5', '12', 994],
  ['6b0040869cdb910030e37c59', '6b004146d75a849eeddc4b7f', 'партер', '1', '13', 268],
  ['656a40763bd226003014fd52', '6aff0064d75a849eedd57c23', 'партер б', '8', '15', 3666],
  ['656b34263bd226003014fdaa', '6b1c48b6caedc786d298aa3a', 'партер', '9', '10', 395],
  ['66f15e6f09a369003081a002', '6735c3a8569a15f2087b935f', 'балкон', '1', '26', 783],
  ['6993101446a4d000309ecc60', '6993108846a4d000309ecc62', 'партер', '2', '7', 1013],
  ['5fc3774c7da1fe003118c5d8', '6735c3a8569a15f2087b9b83', 'партер', '7', '5', 100],
  ['60af38ff261aed00321035ae', '6735c3a7569a15f2087b7fd4', 'партер', '2', '11', 488],
  ['5fc3774c7da1fe003118c5d8', '6735c3a8569a15f2087b9b80', 'партер', '6', '2', 100],
  ['6ad23ff0e7a769003011e9d1', '6b004265d75a849eeddc52ac', 'партер', '4', '13', 457],
  ['6adf09809cdb910030e37c15', '6adf0a759cdb910030e37c18', 'амфитеатр', '9', '8', 231],
  ['60af38ff261aed00321035ae', '6ac5dcd3e7a769003011e99b', 'партер', '2', '9', 488],
  ['6557ca9a3bd226003014fbd5', '6735c3a8569a15f2087ba185', 'партер', '3', '6', 75],
  ['6557ca9a3bd226003014fbd5', '6735c3a8569a15f2087ba186', 'партер', '3', '7', 34],
  ['6557ca3f3bd226003014fbd3', '6ae0ab989cdb910030e37c1d', 'партер', '2', '1', 31],
  ['6557ca9a3bd226003014fbd5', '6735c3a8569a15f2087ba18a', 'партер', '1', '1', 30],
]) {
  test('Production-specific seats '+id,()=>{
    assert.equal(productionPlan(stage,'other'),null);
    const {seats,productionId}=productionPlan(stage,id).layout_json;
    assert.equal(productionId,id);
    assert.equal(seats.length,total);
    assert.equal(new Set(seats.map(s=>[s.sector,s.row,s.seat].join('|'))).size,total);
    assert.equal(new Set(seats.map(s=>[s.xPct,s.yPct].join('|'))).size,total);
    assert(seats.every(s=>s.xPct>0&&s.xPct<100&&s.yPct>0&&s.yPct<100));
    assert(seats.some(s=>s.sector.toLowerCase()===sector&&s.row===row&&s.seat===seat));
    if(total===97)assert(!seats.some(s=>['4','5'].includes(s.row)));
    if(total===231)assert(!seats.some(s=>s.sector==='партер'));
    if(total===34)assert(!seats.some(s=>s.sector==='основной сектор'));
  });
}
