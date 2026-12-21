import test from 'node:test';
import assert from 'node:assert/strict';
import {isSimonovskaya, vakhtangovAdditionalMap, NEW_STAGE, STUDIO} from '../services/vakhtangovAdditionalStages.js';

for(const [id,count,rows] of [[NEW_STAGE,217,12],[STUDIO,35,5]]) {
  test('Separate plan '+id,()=>{
    const full=vakhtangovAdditionalMap(id);
    const brief=vakhtangovAdditionalMap(id,true);
    assert.equal(brief.stage_external_id,id);
    assert.equal(brief.svg_markup_deferred,true);
    assert.equal(brief.svg_markup,null);
    assert.equal(brief.layout_json,null);
    const seats=full.layout_json.seats;
    assert.equal(seats.length,count);
    assert.equal(new Set(seats.map(s=>s.xPct+','+s.yPct)).size,count);
    assert.equal(full.svg_markup.match(/<circle /g).length,count);
    for(let i=1;i<=rows;i++) {
      const row=seats.filter(s=>s.row===String(i));
      assert.equal(row.length,id===STUDIO?7:i===1?15:i===12?22:18);
      assert(row.every((s,j)=>s.seat===String(j+1)&&(!j||s.xPct<row[j-1].xPct)));
    }
    assert.equal(seats[0].yPct<seats.at(-1).yPct,id===NEW_STAGE);
    seats.pop();
    assert.equal(vakhtangovAdditionalMap(id).layout_json.seats.length,count);
  });
}
test('Other stages remain untouched',()=>{
  assert.equal(vakhtangovAdditionalMap('5f3dedaa08192a003157dc6d'),null);
  assert.equal(vakhtangovAdditionalMap(null),null);
});

test('Simonovskaya IDs stay separate from the main, New and Studio stages',()=>{
  for (const id of ['5f3def9308192a003157dc78', '67166acb58f79d00302775b4', '5f3deede08192a003157dc74']) {
    assert.equal(isSimonovskaya(id),true);
    assert.equal(vakhtangovAdditionalMap(id),null);
  }
  for (const id of [NEW_STAGE, STUDIO, '5f3dedaa08192a003157dc6d', null]) {
    assert.equal(isSimonovskaya(id),false);
  }
});
