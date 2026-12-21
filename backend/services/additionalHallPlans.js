import { liveAreas } from './liveArenaLyube.js';
export const LIVE = '6557c1ae3bd226003014fbbe';
// Only verified productions. A venue can use several seating configurations.
export const SMALL = '603ad47e13cd03003015d813';
export const NEW = '6052f4a313cd03003015de9f';
export const KVN = '5fc378c17da1fe003118c5dc';

function build(stage, title, width, height, sceneY, draw) {
  const seats = [], hallMapLabels = [], sectors = [];
  function label(x, y, text) {
    hallMapLabels.push({x, y, text: String(text), plate: stage===LIVE, fontSize: stage===LIVE ? 48 : 12});
  }
  function section(name, x, y, w, h) {
    sectors.push({id: 'area'+sectors.length, label: name, path: `M${x} ${y}h${w}v${h}h-${w}Z`,
      fill: '#fff', accent: '#fff', totalSeats: 0});
    return sectors.at(-1);
  }
  const circles = [];
  function row(number, count, y, position) {
    for (let n = 1; n <= count; n++) {
      place(number,n,position(n),y);
    }
  }
  function place(number,n,x,y) {
    const area = sectors.at(-1);
    area.totalSeats++;
    seats.push({sector: area.label, row: String(number), seat: String(n), xPct: x*100/width, yPct: y*100/height});
    if (stage!==LIVE) circles.push(`<circle cx="${x}" cy="${y}" r="2.4" place-name="${area.label}" row="${number}" place="${n}" fill="#f97316"/>`);
  }
  draw({section, row, label, place});
  const svg_markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <title>${title}</title><rect width="100%" height="100%" fill="#f5f5f5"/>
    <g id="bolshoi-new-stage-sector-outlines">${sectors.map(s=>`<path class="sector-contour" d="${s.path}" fill="white" data-sector="${s.label}"/>`).join('')}</g>
    <g id="bolshoi-new-stage-scene"><rect x="${width/4}" y="${sceneY}" width="${width/2}" height="${stage===LIVE?130:44}" rx="8" fill="#e5e5e5"/>
    <text x="${width/2}" y="${sceneY+(stage===LIVE?84:28)}" text-anchor="middle" font-family="system-ui" font-size="${stage===LIVE?54:18}" fill="#555">Сцена</text></g>
    <g id="bolshoi-new-stage-seats">${circles.join('')}</g></svg>`;
  return {stage_external_id:stage, place_external_id:null, title, svg_markup, external_plan_url:null,
    layout_json:{preserveHallViewBox:true, hallKind:'theater', layoutMode:'svgNative', preferLayoutSeatPositions:true,
      maxZoomMultiplier:stage===LIVE?24:8, showSeatsAtOverview:true, grayHallWhenNoOffers:true, showUnavailableSeats:true,
      hallViewportBackground:'#f5f5f5', sectorFocusZoomMultiplier:4, seats, allSeatCoordinates:seats.map(({xPct,yPct})=>({xPct,yPct})),
      pbilet:{hallWidth:width,hallHeight:height}, hallMapLabels,
      sectorMode:{enabled:true,source:'bolshoi-new-stage-afisha-outlines',sectors}}};
}

// https://mxat.ru/zritelyam/shema-zalov/ — s-scene.png, n-scene.png
function mht(stage) {
  const small = stage === SMALL;
  const counts = small ? [...Array(9).fill(20), 22] : [13,16,20,20,20];
  const front = small ? 310 : 222;
  return build(stage, 'МХТ им. Чехова — '+(small?'Малая':'Новая')+' сцена', 540, front+90, front+32, ({section,row,label})=>{
    section('Партер', 40, front-29*(counts.length-1)-17, 460, 29*(counts.length-1)+34);
    counts.forEach((count,i)=>{
      const y = front-29*i;
      row(i+1, count, y, n=>270+(2*n-count-1)*10);
      for (const x of [24,516]) label(x,y,i+1);
    });
    if (!small) {
      section('Галерея',60,14,220,36);
      row(1,10,32,n=>60+n*20);
      label(170,66,'Галерея');
    }
  });
}

// https://domkvn.ru/o-tsentre/shema.html — continuous stalls numbering across price sectors.
// The supplier numbers box rows locally (1–4), printed hall rows are 21–24.
const kvn = build(KVN, 'Сатирикон — Планета КВН', 960, 870, 24, ({section,row,label})=>{
  section('Партер',44,92,872,594);
  for (let r=1; r<=20; r++) {
    const count = r<=2 ? 32+2*r : r<=16 ? 38 : [30,28,26,30][r-17];
    const y = 110+28*(r-1)+(r>11?26:0);
    row(r,count,y,n=>{
      const offset = (count+1-2*n)*10;
      return 480+offset+(r<=16?0:Math.sign(offset)*(r===20?120:80));
    });
    for (const x of [24,936]) label(x,y,r);
  }
  for (const [name,x,direction] of [['Ложа левая',160,-1],['Ложа центр',480,0],['Ложа правая',800,1]]) {
    label(x,712,name);
    section(name,x-105,730,210,direction?118:62);
    for(let i=0;i<(direction?4:2);i++) {
      row(i+1,direction?9-i:9,748+i*27,n=>x+100-20*n+Math.min(direction,0)*20*i);
    }
  }
  for(let i=0;i<4;i++) label(24,748+i*27,21+i);
});

// Same seated configuration on both announced nights, https://livearena.ru/performances/482
const live = build(LIVE, 'Live Арена — Любэ', 3440, 2760, 70, ({section,place,label})=>{
  for (const {name,outline,rows} of liveAreas) {
    const area = section(name==='Партер'?name:'Сектор '+name,0,0,0,0);
    area.path = outline.replace(/\d+/g, value=>String(Number(value)*4/10));
    let sx=0, sy=0;
    for (const [number,xy] of Object.entries(rows)) {
      for (let i=0; i<xy.length; i+=2) {
        const x=xy[i]*4/10, y=xy[i+1]*4/10;
        place(number,1+i/2,x,y);
        sx+=x;
        sy+=y;
      }
    }
    label(sx/area.totalSeats,sy/area.totalSeats,name);
  }
});

const plans = new Map([
  [LIVE, live], [SMALL, mht(SMALL)], [NEW, mht(NEW)], [KVN, kvn],
]);
const productions = new Map([
  ['6941aa8d46a4d000309eca64', LIVE], // lyube-kz-live
  ['6b163e87c00d2a32b9563ff1', NEW], // chukokkala-laboratoriya-arthab
  ['6735c3a7569a15f2087b7e72', SMALL], // kabare-mht
  ['68de020e58f79d0030278c7b', SMALL], // idioty-mht
  ['6a905840e7a769003011e924', SMALL], // lyubov-dolgi-i-senokos-mht
  ['6735c3a7569a15f2087b7ea1', SMALL], // zhizel-botanicheskaya-mht
  ['6940391446a4d000309eca5e', NEW], // viy-mht
  ['69930c0846a4d000309ecc5c', NEW], // pyl-da-nebyl-mht
  ['6735c3a8569a15f2087b9a4d', NEW], // sonya-9-mht
  ['6735c3a7569a15f2087b7e83', SMALL], // vesy-mht
  ['6735c3a7569a15f2087b7e89', SMALL], // igra-v-gorodki-mht
  ['6735c3a8569a15f2087b9a2c', NEW], // shinel
  ['6a61c04946a4d000309ed102', KVN], // nakanune-satirikon
  ['6810d4b958f79d0030278a00', KVN], // r-satirikon
]);
export function hasProductionPlans(stage) {
  return plans.has(stage);
}
export function productionPlan(stage, repertoire, deferred=false) {
  const map = plans.get(stage);
  if (!map || productions.get(repertoire)!==stage) return null;
  return deferred ? {...map,svg_markup:null,layout_json:null,svg_markup_deferred:true} : structuredClone(map);
}
