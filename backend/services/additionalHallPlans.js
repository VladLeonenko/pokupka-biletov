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

// Two physical halls across three supplier keys. The venue's production page
// determines the hall. Numbered plans at kinoafisha.info, venue 123859, 1609 and 1971.
const chamber = build('chamber', 'Симоновская сцена · Камерный зал', 302, 513, 447, ({section, row, label})=>{
  section('Партер', 42, 21, 218, 404);
  for (let r=1; r<=16; r++) {
    const y = 429-22*r-(r>=12?38:0);
    row(r, r===16?3:r===12?4:8, y, n=>{
      if (r===16) return 111+20*n;
      if (r===12) return 161+20*n;
      return 41+20*n+(n>4?40:0);
    });
    for (const x of [25,277]) label(x,y,r);
  }
});
const amphitheatre = build('amphitheatre', 'Симоновская сцена · Амфитеатр', 726, 264, 198, ({section, place, label})=>{
  const rows = [
    [537,168,518,160,500,152,481,145,462,140,442,135,422,131,402,129,382,127,362,127,342,127,322,129,302,131,282,135,263,140,243,146,224,152,206,160,188,169],
    [598,180,582,169,564,159,547,149,529,140,510,132,491,126,472,120,452,115,433,111,413,108,393,106,373,105,352,105,332,106,312,108,292,111,273,115,253,120,234,125,215,132,196,140,178,149,161,158,143,169,127,180],
    [636,182,621,170,606,159,590,148,573,138,557,129,539,121,522,113,504,107,486,101,467,96,449,91,430,88,411,85,392,84,373,83,354,83,334,84,315,85,296,88,278,91,259,95,241,100,222,106,204,113,187,120,170,129,153,138,136,147,120,158,105,169,90,181],
    [669,181,654,168,638,155,622,143,605,132,588,121,570,112,552,103,534,95,515,87,496,81,477,75,250,75,230,80,211,87,192,94,174,102,156,111,138,121,121,131,104,142,88,154,72,167,57,180],
    [655,140,638,128,620,116,602,104,584,94,565,84,545,76,526,68,200,67,181,75,162,83,143,93,125,103,107,114,90,125,73,138],
  ];
  section('Партер', 40, 42, 646, 151);
  rows.forEach((xy,i)=>{
    for (let j=0; j<xy.length; j+=2) place(i+1, 1+j/2, xy[j], xy[j+1]);
    label(xy[0]+15,xy[1]+6,i+1);
    label(xy.at(-2)-15,xy.at(-1)+6,i+1);
  });
});

// RAMT: numbered plans from the theatre's Yandex Afisha widget for
// zverskiy-detektiv, volshebnoe-koltso and begushchaya-stroka.
// The stepped 59-seat layout is from the production widgets at ramtteatr.ru.
const RAMT_SMALL = '5f4d7fb59a3e0700303116be';
function smallStage(counts, endX, width) {
  const front = 39+22*(counts.length-1);
  return build(RAMT_SMALL,'РАМТ · Маленькая сцена',width,front+115,front+50,({section,row,label})=>{
    section('Партер',40,22,width-80,front-5);
    counts.forEach((count,i)=>{
      const y = front-22*i;
      row(i+1,count,y,n=>endX(i,count)-20*(count-n));
      for(const x of [23,width-23]) label(x,y,i+1);
    });
  });
}
const detective = smallStage([10,12,11,11,11,12],(_,count)=>41+20*count,342);
detective.layout_json.restrictedStalls = ['1:10','2:11','2:12','3:10','3:11','4:10','4:11','5:10','5:11','6:11','6:12'];
const ring = smallStage([9,8,7,7,7,7,7,5,3],i=>i===8?222:221,282);
const line = smallStage([30,30],()=>641,702);
const stepped = smallStage([9,9,8,8,7,7,6,5],()=>221,282);
const byShow = new Map([
  ['6735c3a7569a15f2087b8dd5', ['5f4d7fb59a3e0700303116be', detective]], // zverskiy-detektiv-ramt
  ['6735c3a7569a15f2087b8dce', ['5f4d7fb59a3e0700303116be', ring]], // volshebnoe-koltso-ramt
  ['693ac9f446a4d000309ec9fa', ['5f3def9308192a003157dc78', amphitheatre]], // tanya-vahtangova
  ['6735c3a7569a15f2087b8b16', ['67166acb58f79d00302775b4', amphitheatre]], // noch-pered-rozhdestvom-vahtangova
  ['6ac3ed7de7a769003011e991', ['5f3deede08192a003157dc74', chamber]], // rozhdestvo-v-dome-sinora-kupello-vahtangova
  ['6756a7e358f79d0030277ff9', ['5f4d7fb59a3e0700303116be', stepped]], // grisha-ne-svidetel-ramt
  ['68d7d74458f79d0030278c5a', ['5f3def9308192a003157dc78', amphitheatre]], // pervaya-lyubov-poslednego-goda-vahtangova
  ['6735c3a7569a15f2087b8b05', ['67166acb58f79d00302775b4', amphitheatre]], // komediya-o-vdove-vahtangova
  ['6735c3a7569a15f2087b8dd7', ['5f4d7fb59a3e0700303116be', stepped]], // mizantrop-i-ya-ramt
  ['6735c3a7569a15f2087b8b06', ['67166acb58f79d00302775b4', amphitheatre]], // dnevnik-anny-frank-vahtangova
  ['6b0d3cba5d57588433dca6c5', ['5f4d7fb59a3e0700303116be', line]], // beguschaya-stroka
  ['6b08602b51b48d261ff66314', ['5f4d7fb59a3e0700303116be', stepped]], // nedopesok
  ['6ae721a0e1f2108a047999e7', ['5f3def9308192a003157dc78', amphitheatre]], // 1812-vahtangova
  ['6735c3a7569a15f2087b8afe', ['5f3deede08192a003157dc74', chamber]], // bovari-vahtangova
  ['6839ec0358f79d0030278ab3', ['5f4d7fb59a3e0700303116be', stepped]], // leva-ramt
]);
const showStages = new Set([...byShow.values()].map(([stage])=>stage));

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
  return plans.has(stage) || showStages.has(stage);
}
export function productionPlan(stage, repertoire, deferred=false) {
  if (showStages.has(stage)) {
    const entry = byShow.get(repertoire);
    if (!entry || entry[0]!==stage) return null;
    const source = entry[1];
    if (deferred) return {...source,stage_external_id:stage,svg_markup:null,layout_json:null,svg_markup_deferred:true};
    const copy = structuredClone(source);
    copy.stage_external_id = stage;
    copy.layout_json.productionId = repertoire;
    copy.layout_json.productionStage = stage;
    copy.layout_json.productionHall = source.title;
    return copy;
  }
  const map = plans.get(stage);
  if (!map || productions.get(repertoire)!==stage) return null;
  return deferred ? {...map,svg_markup:null,layout_json:null,svg_markup_deferred:true} : structuredClone(map);
}
