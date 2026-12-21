import test from 'node:test';
import assert from 'node:assert/strict';
import {SHALOM_MAIN,shalomMainMap} from '../services/shalomMainStage.js';
test('Novoslobodskaya main hall, numbered stalls and gallery',()=>{
  const map=shalomMainMap(SHALOM_MAIN);
  const seats=map.layout_json.seats;
  assert.equal(seats.length,283);
  assert.equal(new Set(seats.map(s=>[s.xPct,s.yPct].join())).size,283);
  assert.equal(map.svg_markup.match(/<circle /g).length,283);
  for(let i=1;i<=10;i++){
    const row=seats.filter(s=>s.sector==='Партер'&&s.row===String(i));
    assert.equal(row.length,i===10?29:26);
    assert.ok(row.every((s,j)=>s.seat===String(j+1)&&(!j||s.xPct<row[j-1].xPct)));
  }
  assert.equal(seats.filter(s=>s.sector==='Места на галерее').length,20);
  assert.equal(shalomMainMap(SHALOM_MAIN,true).svg_markup,null);
  assert.equal(shalomMainMap('other'),null);
});
