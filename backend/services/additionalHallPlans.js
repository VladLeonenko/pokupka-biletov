import { moscowHallSeats, railSeats, folkSeats, svetlanovSeats, durovaSeats, lensovetSeats, bronnayaSeats, ordynkaSeats, smallOrdSeats, maskSeats, gubernskySeats } from './winterHallSeats.js';
import { okolo, hamlet, helikon, legnano } from './chamberSeats.js';
import { ice, music, zar } from './concertAndIceSeats.js';
const MEGA = '66f1711109a369003081a03a';
const ZARYADYE = '5eedcef80d3a2a00310b4c90';
const KZCH = '5fd89ce97da1fe003118c7fc';
import { liveAreas } from './liveArenaLyube.js';
export const LIVE = '6557c1ae3bd226003014fbbe';
// Only verified productions. A venue can use several seating configurations.
export const SMALL = '603ad47e13cd03003015d813';
export const NEW = '6052f4a313cd03003015de9f';
export const KVN = '5fc378c17da1fe003118c5dc';

function build(stage, title, width, height, sceneY, draw, sceneHeight = stage===LIVE ? 130 : 44) {
  const arena = stage===LIVE || stage===MEGA;
  const seats = [], hallMapLabels = [], sectors = [];
  function label(x, y, text) {
    hallMapLabels.push({x, y, text: String(text), plate: arena, fontSize: stage===MEGA ? 105 : arena ? 48 : stage===ZARYADYE ? 29 : 12});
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
    if (!arena) circles.push(`<circle cx="${x}" cy="${y}" r="2.4" place-name="${area.label}" row="${number}" place="${n}" fill="#f97316"/>`);
  }
  draw({section, row, label, place});
  const svg_markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <title>${title}</title><rect width="100%" height="100%" fill="#f5f5f5"/>
    <g id="bolshoi-new-stage-sector-outlines">${sectors.map(s=>`<path class="sector-contour" d="${s.path}" fill="white" data-sector="${s.label}"/>`).join('')}</g>
    <g id="bolshoi-new-stage-scene"><rect x="${width/4}" y="${sceneY}" width="${width/2}" height="${sceneHeight}" rx="8" fill="#e5e5e5"/>
    <text x="${width/2}" y="${sceneY+sceneHeight/2+(arena?19:6)}" text-anchor="middle" font-family="system-ui" font-size="${stage===MEGA?110:arena?54:stage===ZARYADYE?36:18}" fill="#555">${stage===MEGA?'Лёд':'Сцена'}</text></g>
    <g id="bolshoi-new-stage-seats">${circles.join('')}</g></svg>`;
  return {stage_external_id:stage, place_external_id:null, title, svg_markup, external_plan_url:null,
    layout_json:{preserveHallViewBox:true, hallKind:'theater', layoutMode:'svgNative', preferLayoutSeatPositions:true,
      maxZoomMultiplier:arena?24:8, showSeatsAtOverview:true, grayHallWhenNoOffers:true, showUnavailableSeats:true,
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
// Numbered plans from the theatre's own ticket widget. Keep gaps in row numbers.
// https://theatreofnations.ru/event/0a79c76952c4278e4076be8f36531e60/
// https://theatreofnations.ru/event/a846ddf160e43f4e2eb5ffab920e52e0/
export const NEW_SPACE = '6052f7c813cd03003015deb3';
function newSpace(rows) {
  return build(NEW_SPACE,'Театр Наций · Новое Пространство',504,262,16,({section,place,label})=>{
    section('Партер',30,74,444,148);
    rows.forEach((seats,i)=>{
      for (const [n,x,y] of seats) place(i+1,n,x,y);
      const left = seats[0], right = seats.at(-1);
      label(left[1]-21,left[2],i+1);
      label(right[1]+21,right[2],i+1);
    });
  });
}
const notebookRows = [
  [[17,56,93],[16,76,94],[15,127,98],[14,147,98],[13,167,98],[12,187,98],[11,207,98],[10,227,98],[9,247,98],[8,267,98],[7,287,98],[6,307,98],[5,327,98],[4,347,98],[3,409,94],[2,429,94],[1,449,94]],
  [[13,167,118],[12,187,118],[11,207,118],[10,227,118],[9,247,118],[8,267,118],[7,287,118],[6,307,118],[5,327,118],[4,347,118],[3,409,114],[2,429,114],[1,449,114]],
  [[17,56,133],[16,76,134],[15,127,138],[14,147,138],[13,167,138],[12,187,138],[11,207,138],[10,227,138],[9,247,138],[8,267,138],[7,287,138],[6,307,138],[5,327,138],[4,347,138]],
  [[8,207,158],[7,227,158],[6,247,158],[5,267,158],[4,287,158],[3,307,158],[2,327,158],[1,347,158]],
  [[9,187,178],[8,207,178],[7,227,178],[6,247,178],[5,267,178],[4,287,178],[3,307,178],[2,327,178],[1,347,178]],
  [[8,207,198],[7,227,198],[6,247,198],[5,267,198],[4,287,198],[3,307,198],[2,327,198],[1,347,198]],
];
const photoRows = [
  [[17,56,93],[16,76,94],[13,167,98],[12,187,98],[11,207,98],[10,227,98],[9,247,98],[8,267,98],[7,287,98],[6,307,98],[5,327,98],[4,347,98],[3,409,94],[2,429,94],[1,449,94]],
  [[17,56,113],[16,76,114],[13,167,118],[12,187,118],[11,207,118],[10,227,118],[9,247,118],[8,267,118],[7,287,118],[6,307,118],[5,327,118],[4,347,118],[3,409,114],[2,429,114],[1,449,114]],
  [[13,167,138],[12,187,138],[11,207,138],[10,227,138],[9,247,138],[8,267,138],[7,287,138],[6,307,138],[5,327,138],[4,347,138]],
  [[10,167,158],[9,187,158],[8,207,158],[7,227,158],[6,247,158],[5,267,158],[4,287,158],[3,307,158],[2,327,158],[1,347,158]],
  [[9,187,178],[8,207,178],[7,227,178],[6,247,178],[5,267,178],[4,287,178],[3,307,178],[2,327,178],[1,347,178]],
  [[10,167,198],[9,187,198],[8,207,198],[7,227,198],[6,247,198],[5,267,198],[4,287,198],[3,307,198],[2,327,198],[1,347,198]],
];
const notebook = newSpace(notebookRows);
const photo = newSpace(photoRows);
// No published plan for this production. Only plot identical numbered positions.
// The checkout labels this partial plan and lists all other offers separately.
const brother = newSpace(notebookRows.map((row,i)=>row.filter(([n,x,y])=>
  photoRows[i].some(([m,u,v])=>n===m && x===u && y===v)
)));
// Numbered plans and session coordinates from parter.moscow/events/6555,
// /128991 and /293617. Keep the four sides of the arena separate.
// Layout 984 also contains a disabled NOTUSE sector outside the viewBox.
const centralPark = build(SMALL,'МХТ · Малая сцена',782,757,260,({section,row,place,label})=>{
  section('Сектор А',181,44,420,188);
  label(391,22,'Сектор А');
  for(let r=1;r<=8;r++){
    const y=237-22*r;
    row(r,r===8?10:r===1?16:20,y,n=>601-20*n);
    label(614,y,r);
  }
  for(const [name,x,step] of [['Сектор Б',84,-22],['Сектор Г',698,22]]){
    section(name,Math.min(x,x+step)-14,299,50,248);
    label(x+step/2,273,name);
    for(let r=1;r<=2;r++){
      const column=x+step*(r-1);
      label(column,570,r);
      label(column,294,r);
      for(let n=1;n<=10+r;n++)place(r,n,column,533+10*r-20*n);
    }
  }
  section('Сектор В',162,637,458,98);
  label(391,617,'Сектор В');
  [6,14,14,22].forEach((count,i)=>{
    const y=652+i*22;
    row(i+1,count,y,n=>391+(count+1-2*n)*10);
    for(const dir of [-1,1])label(391+dir*(10*count+12),y,i+1);
  });
},326);

function stalls(stage,title,w,h,scene,counts,rowY,firstX,dx) {
  return build(stage,title,w,h,scene,({section,row,label})=>{
    const firstY=rowY(0), lastY=rowY(counts.length-1);
    section('Партер',30,Math.min(firstY,lastY)-14,w-60,Math.abs(lastY-firstY)+28);
    counts.forEach((count,i)=>{
      const y=rowY(i), x=firstX(i);
      row(i+1,count,y,n=>x+dx*(n-1));
      const end=x+dx*(count-1);
      label(Math.min(x,end)-22,y,i+1);
      label(Math.max(x,end)+22,y,i+1);
    });
  });
}
const edward = stalls(SMALL,'МХТ · Малая сцена',548,378,318,
  [16,...Array(9).fill(20),22],i=>288-22*i,i=>i===10?64:84,20);
// Row 12 is separated from 11 by a wider aisle.
const europolis = stalls('6910b34346a4d000309ec8ca','Европолис Ростокино · Парковка',748,413,357,
  [22,20,20,20,23,25,27,29,31,31,33,14],i=>i===11?68:330-22*i,
  i=>[584,564,564,564,594,614,634,654,674,674,694,494][i],-20);

// fomenki.ru/boxoffice/#61913140 and #59814302. Sector А rotates 180°.
const masha = stalls('6027aa90cd73ba0030c21d08','Мастерская Фоменко · Новая сцена, Малый зал',
  330,365,14,Array(12).fill(12),i=>92+22*i,()=>275,-20);
const village = build('6027aad2cd73ba0030c21d0c','Мастерская Фоменко · Старая сцена, Зелёный зал',
  250,420,188,({section,row,label})=>{
    for(const dir of [-1,1]){
      const name=dir===1?'Сектор А':'Сектор Б';
      section(name,34,dir===1?236:42,182,142);
      label(125,210+dir*188,name);
      for(let r=2;r<=7;r++){
        const y=210+dir*(48+22*(r-2));
        row(r,r===7&&dir===-1?8:7,y,n=>115-dir*20*(n-4));
        for(const x of [22,228])label(x,y,r);
      }
    }
  });
// The source rows include gaps, split entrances and reversed numbering.
function numberedPlan(stage, title, width, height, sceneY, sceneHeight, areas, labels) {
  const plan = build(stage, title, width, height, sceneY, ({section,place,label})=>{
    for (const [name,path,rows] of areas) {
      const area = section(name,0,0,0,0);
      area.path = path;
      let sx=0, sy=0;
      for (const [row,...points] of rows) {
        for (let i=0;i<points.length;i+=3) {
          const x=points[i+1], y=points[i+2];
          place(row,points[i],x,y);
          sx+=x;
          sy+=y;
        }
      }
      if (/^сектор [abcd]\d+$/.test(name)) {
        const code = name.slice(7).toUpperCase();
        const outer = code.length===3;
        const axis = 'AC'.includes(code[0]) ? 2 : 1;
        const coords = rows.flatMap(([, ...points])=>points.filter((_,i)=>i%3===axis));
        const positive = 'AD'.includes(code[0])===outer;
        const offset = positive ? Math.max(...coords)+90 : Math.min(...coords)-90;
        label(axis===1 ? offset : sx/area.totalSeats,axis===2 ? offset : sy/area.totalSeats,code);
      }
    }
    for (const args of labels) label(...args);
  }, sceneHeight);
  plan.layout_json.numberedSeatRadius = stage===MEGA ? 7 : stage===ZARYADYE ? 8 : width>=1200 ? 6 : 2.86;
  return plan;
}
const hockey = numberedPlan(MEGA,'Мегаспорт · Хоккей',6736,5113,1990,1132,ice,[]);
// The labeled theater canvas already has every seat. A duplicate cloud above
// 8000 points switches checkout to stadium mode and disables the fallback list.
delete hockey.layout_json.allSeatCoordinates;
const philharmonic = numberedPlan(KZCH,'Концертный зал имени Чайковского',976,758,700,44,music,[
  [486,477,'Партер'],[486,408,'1-й амфитеатр'],[486,302,'2-й амфитеатр'],[486,78,'3-й амфитеатр']
]);
const grand = numberedPlan(ZARYADYE,'Зарядье · Большой зал',1920,2160,430,635,zar,[
  [960,1114,'Партер'],[960,2130,'Балкон'],
  [408,102,'Бельэтаж'],[1510,102,'Бельэтаж']
]);

// The city widget reports coordinates relative to each sector.
// Keep auxiliary seats separate even when their row numbers coincide.
function cityHall(stage,title,points,opera) {
  const scale=opera ? 1.5 : 2;
  const width=opera ? 780 : 484;
  return build(stage,title,width,opera?384:310,opera?8:254,({section,place,label})=>{
    for (const name of new Set(points.map(p=>p[0]))) {
      const seats=points.filter(p=>p[0]===name);
      const xs=seats.map(p=>p[3]*scale+(opera?28:0));
      const ys=seats.map(p=>p[4]*scale+(opera?75:33));
      const x=Math.min(...xs), y=Math.min(...ys);
      section(name,x-8,y-8,Math.max(...xs)-x+16,Math.max(...ys)-y+16);
      seats.forEach(([,r,n],i)=>place(r,n,xs[i],ys[i]));
    }
    if (opera) label(390,370,'Партер');
    else label(242,17,'Вход');
  });
}
const stravinsky = cityHall('60af38ff261aed00321035ae','Геликон-опера · Зал «Стравинский»',helikon,true);
const battle = cityHall(stravinsky.stage_external_id,stravinsky.title,legnano,true);
const near = cityHall('5fc3774c7da1fe003118c5d8','Около дома Станиславского',okolo,false);
const hamletPlan = cityHall(near.stage_external_id,near.title,hamlet,false);

// parter.moscow/events/294011 · layout 16437, four February performances.
const swallow = build('6adf09809cdb910030e37c15','Музей Москвы · Ласточка моя',508,381,329,({section,row,label})=>{
  section('Амфитеатр',41,52,426,252);
  label(254,30,'Амфитеатр');
  for(let r=1;r<=11;r++){
    row(r,21,311-22*r,n=>34+20*n);
    label(26,311-22*r,r);
  }
});

// mdtspb.com/events/kovarstvo-i-lyubov-25061 · layout 1945.
const dodin = build('6ad23ff0e7a769003011e9d1','МДТ — Театр Европы · Основная сцена',979,535,482,({section,row,label,place})=>{
  section('Бельэтаж',180,42,620,74);
  label(490,24,'Бельэтаж');
  for(let r=1;r<=3;r++) row(r,24+2*r,118.5-20*r,n=>(r===1?220.5:180.5)+20*n);
  for(const [name,x,dx] of [['А',58.5,20],['Б',922.5,-20]]){
    section('Ложа '+name,x-10+Math.min(0,dx*2),183,60,101);
    label(x+dx,166,'Ложа '+name);
    for(let i=0;i<15;i++)place(1,i+1,x+dx*(i%3),273.5-20*Math.floor(i/3));
  }
  section('Партер',160,187,660,273);
  label(490,162,'Партер');
  [20,24,29,29,29,29,29,29,30,30,27,26,12].forEach((count,i)=>{
    const y=442.8-20*i;
    const start=i===0?259.55:i===1?219.55:179.55;
    const left=[10,12,14,14,14,14,14,14,14,14,13,13,8][i];
    const right=i<8?519.55:i<10?499.55:i<12?539.55:359.55;
    row(i+1,count,y,n=>n<=left?start+20*(n-1):right+20*(n-left-1)+(i===11&&n>19?20:0));
    label(141,y,i+1);
  });
});

const blackRoom = '6557ca9a3bd226003014fbd5';
function ramtRoom(stage,counts,first,step,front,width){
  return build(stage,stage===blackRoom?'РАМТ · Чёрная комната':'РАМТ · Белая комната',
    width,front+113,front+56,({section,row,label})=>{
      section('Партер',38,18,width-76,front);
      counts.forEach((count,i)=>{
        const y=front-i*(step===20?22:24);
        row(i+1,count,y,n=>first[i]+step*(n-1));
        label(22,y,i+1);
      });
    });
}
const morning = ramtRoom(blackRoom,[11,11,12],[61,61,61],20,83,342);
const white = ramtRoom('6557ca3f3bd226003014fbd3',[9,11,11],[81,61,61],20,83,322);
const black = ramtRoom(blackRoom,[15,15,15,15,15],[120,120,120,120,120],24,144,576);
const north = ramtRoom(blackRoom,[10,10,10],[120,120,120],24,144,456);

const moscowHall = numberedPlan('656a40763bd226003014fd52','КЗ Москва · Высоцкий. Рождение легенды',2000,1900,1810,68,moscowHallSeats,[[1000, 863, 'Партер Б'], [1000, 436, 'Балкон']]);
const rail = numberedPlan('6b1929e99cdb910030e37c83','ЦДКЖ · Зрительный зал',1422,659,596,50,railSeats,[[711, 222, 'Бельэтаж']]);
const folk = numberedPlan('6993101446a4d000309ecc60','Русская песня · Основная сцена',1765,1181,45,77,folkSeats,[]);
const svetlanov = numberedPlan('5f5f29bedfdc28003038f107','Дом музыки · Светлановский зал',2156,1845,330,300,svetlanovSeats,[]);
const durova = numberedPlan('5f917bba35dae10030191e22','Театр Терезы Дуровой · Основная сцена',962,1018,957,48,durovaSeats,[]);
const lensovet = numberedPlan('639ca356d6cfc5004d20dd17','Театр имени Ленсовета · Большая сцена',868,1092,1030,48,lensovetSeats,[]);
const bronnaya = numberedPlan('656b34263bd226003014fdaa','Театр на Бронной · Основная сцена',550,824,16,44,bronnayaSeats,[]);
const ordynka = numberedPlan('603ad0e413cd03003015d809','Малый театр · Сцена на Ордынке',648,509,14,44,ordynkaSeats,[[324, 488, 'Партер']]);
const smallOrd = numberedPlan('6557c5863bd226003014fbcb','Малый театр · Малая сцена на Ордынке',400,336,24,44,smallOrdSeats,[]);
const mask = numberedPlan('6b0040869cdb910030e37c59','Театр «Маска»',1232,1400,1150,172,maskSeats,[[616, 490, 'Балкон'], [616, 1120, 'Партер']]);
const gubernsky = numberedPlan('66f15e6f09a369003081a002','Губернская сцена · Большой зал',864,1030,8,45,gubernskySeats,[[432, 790, 'Балкон']]);

// VIPKassa, 02.01.2027, 19:00. Two different lines labelled row 4, neither is safe to match.
const historical = build('60b862f1cffddd0030ca265d','Театр Табакова · Историческая сцена',524,588,510,({section,row,label})=>{
  section('Партер',46,37,430,409);
  for (const [r,y,count] of [[1,423,10],[2,390,10],[3,357,10],[6,258,11],[7,225,10],
    [8,193,10],[9,160,10],[10,127,8],[11,94,8],[12,61,10]]) {
    label(26,y,r);
    row(r,count,y,n=>{
      const column = r===6 ? n-1 : n;
      return column>=9 && r!==12 ? 417+(column-9)*31 : Math.round(107.4+(column-1)*31.1);
    });
  }
});

// vk-stadium.ru/shemazala, numbered VIP Center only. Keep the standing floor unnumbered.
const vipCenter = build('61ee2dfc594206004ea0247a','VK Stadium · VIP Center',820,570,18,({section,row,label})=>{
  label(410,132,'Танцпол');
  label(410,236,'VIP Center');
  section('VIP Center',55,254,710,230);
  for (let r=1;r<=6;r++) {
    const y=284+(r-1)*32;
    label(37,y,r);
    row(r,45,y,n=>410+(n-23)*14.75);
  }
});

const byShow = new Map([
  ['6a38e68f46a4d000309ed012',['60b862f1cffddd0030ca265d',historical]],
  ['6b071bd451b48d261fefb71e',['61ee2dfc594206004ea0247a',vipCenter]],
  ['6735c3a7569a15f2087b7b1d',['603ad0e413cd03003015d809',ordynka]], // snezhnaya-koroleva-malyy
  ['6735c3a7569a15f2087b7b4b',['603ad0e413cd03003015d809',ordynka]], // tartyuf
  ['6b192aabb1ec64b4967d629d',['6b1929e99cdb910030e37c83',rail]], // plohie-devchonki
  ['697dd24146a4d000309ecc36',['6557c5863bd226003014fbcb',smallOrd]], // zaschita-luzhina-malyy
  ['6735c3a7569a15f2087b7b22',['603ad0e413cd03003015d809',ordynka]], // svadba-svadba-svadba
  ['6735c3a7569a15f2087b7b4f',['603ad0e413cd03003015d809',ordynka]], // vsegda-zovite-dolli-malyy
  ['6ac5dadde7a769003011e997',['639ca356d6cfc5004d20dd17',lensovet]], // tri-sestry-lensoveta
  ['6735c3a8569a15f2087b922f',['5f5f29bedfdc28003038f107',svetlanov]], // kubanskiy-kazachiy-hor-dom-muzyki
  ['6b004191d75a849eeddc4c98',['5f917bba35dae10030191e22',durova]], // zakroy-glaza-i-smotri-3
  ['6b004146d75a849eeddc4b7f',['6b0040869cdb910030e37c59',mask]], // zakroy-glaza-i-smotri
  ['6aff0064d75a849eedd57c23',['656a40763bd226003014fd52',moscowHall]], // vysotskiy-rozhdenie-legendy
  ['6b1c48b6caedc786d298aa3a',['656b34263bd226003014fdaa',bronnaya]], // krovavaya-svadba
  ['6735c3a8569a15f2087b935f',['66f15e6f09a369003081a002',gubernsky]], // huligan-ispoved-moskovskiy-gubernskiy
  ['6993108846a4d000309ecc62',['6993101446a4d000309ecc60',folk]], // tihiy-don
  ['6b0860cb51b48d261ff66aa2',['639ca356d6cfc5004d20dd17',lensovet]], // teatr
  ['6735c3a8569a15f2087b9b83',['5fc3774c7da1fe003118c5d8',hamletPlan]], // gamlet-okolo-doma
  ['6735c3a7569a15f2087b7fd4',['60af38ff261aed00321035ae',stravinsky]], // rozhdestvenskiy-bal-gelikon-opera
  ['69eb5be146a4d000309ece98',['60af38ff261aed00321035ae',stravinsky]], // novogodniy-bal-knyagini-shahovskoy-gelikon-opera
  ['6735c3a8569a15f2087b9b80',['5fc3774c7da1fe003118c5d8',near]], // revizor-okolo-doma
  ['6735c3a8569a15f2087b9b82',['5fc3774c7da1fe003118c5d8',near]], // sirano-de-berzherak-okolo-doma
  ['6735c3a7569a15f2087b8003',['60af38ff261aed00321035ae',stravinsky]], // cherevichki-gelikon-opera
  ['678d1c0b58f79d00302782ce',['5fc3774c7da1fe003118c5d8',near]], // klouny-okolo-doma
  ['68e3588e58f79d0030278c85',['5fc3774c7da1fe003118c5d8',near]], // doktor-zhivago-okolo-doma
  ['6b10254ac00d2a32b9349d97',['5fc3774c7da1fe003118c5d8',near]], // myortvye-dushi
  ['6b004265d75a849eeddc52ac',['6ad23ff0e7a769003011e9d1',dodin]], // kovarstvo-i-lyubov
  ['6adf0a759cdb910030e37c18',['6adf09809cdb910030e37c15',swallow]], // lastochka-moya-muzey-moskvy
  ['6735c3a7569a15f2087b7fd1',['60af38ff261aed00321035ae',stravinsky]], // malchishnik-gala-kontsert-gelikon-opera
  ['6ac5dcd3e7a769003011e99b',['60af38ff261aed00321035ae',battle]], // bitva-pri-lenyano
  ['6735c3a8569a15f2087ba185',['6557ca9a3bd226003014fbd5',black]], // volna-ramt
  ['6735c3a8569a15f2087ba189',['6557ca9a3bd226003014fbd5',black]], // ostrov-sahalin-ramt
  ['6735c3a8569a15f2087ba186',['6557ca9a3bd226003014fbd5',morning]], // korichnevoe-utro-ramt
  ['6ae0ab989cdb910030e37c1d',['6557ca3f3bd226003014fbd3',white]], // ohota-na-snarka-ramt
  ['6735c3a8569a15f2087ba18a',['6557ca9a3bd226003014fbd5',north]], // pyatirechie-ramt
  ['6735c3a7569a15f2087b894c',[MEGA,hockey]],
  ['6735c3a8569a15f2087b968b',[KZCH,philharmonic]],
  ['6735c3a8569a15f2087b9659',[KZCH,philharmonic]],
  ['6735c3a8569a15f2087b967a',[KZCH,philharmonic]],
  ['6735c3a8569a15f2087b96c5',[KZCH,philharmonic]],
  ['6b057fdf51b48d261fe65a1e',[ZARYADYE,grand]],
  ['6aba0ac7e7a769003011e96d',[ZARYADYE,grand]],
  ['6735c3a7569a15f2087b89c3',[ZARYADYE,grand]],
  ['6735c3a7569a15f2087b7e81', [SMALL,centralPark]],
  ['6735c3a7569a15f2087b7e6c', [SMALL,edward]],
  ['6910b4f246a4d000309ec8cd', [europolis.stage_external_id,europolis]],
  ['6735c3a8569a15f2087b93be', [masha.stage_external_id,masha]],
  ['6735c3a7569a15f2087b7e00', [village.stage_external_id,village]],
  ['6735c3a7569a15f2087b8891', [NEW_SPACE, brother]],
  ['6735c3a7569a15f2087b888e', [NEW_SPACE, notebook]],
  ['693aca2646a4d000309ec9fc', [NEW_SPACE, photo]],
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
  return stage===TABAKOV_GUEST || plans.has(stage) || showStages.has(stage);
}
export function productionPlan(stage, repertoire, deferred=false) {
  if (byShow.has(repertoire)) {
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

// https://tabakov.ru/afisha/ — these performances are hosted at Sovremennik.
// Reuse the host's numbered map without changing its DB record or the offer stage.
export const TABAKOV_GUEST = '67166ff158f79d00302775bf';
const SOVREMENNIK = '6027bcf4cd73ba0030c21d38';
const guestDates = new Map([
  ['6735c3a8569a15f2087ba5c4',['2027-01-28','2027-02-10','2027-02-27']],
  ['6735c3a8569a15f2087ba5c6',['2027-01-05','2027-01-14','2027-02-06']],
  ['69248d9846a4d000309ec95a',['2027-01-06','2027-01-13','2027-02-09','2027-02-26']],
  ['6735c3a8569a15f2087ba5c3',['2027-01-07','2027-01-26','2027-02-08','2027-02-25']],
]);

export async function resolveProductionPlan(pool, stage, repertoire, deferred=false) {
  if (stage!==TABAKOV_GUEST) return productionPlan(stage,repertoire,deferred);
  const dates = guestDates.get(repertoire);
  if (!dates) return null;
  const title = 'Театр «Современник» · Основная сцена';
  const base = {stage_external_id:stage, title, external_plan_url:null, place_external_id:null};
  if (deferred) return {...base,svg_markup:null,layout_json:null,svg_markup_deferred:true};
  const {rows} = await pool.query(
    'SELECT svg_markup, layout_json FROM getbilet_stage_maps WHERE stage_external_id = $1 ORDER BY id LIMIT 1',
    [SOVREMENNIK],
  );
  const host = rows[0];
  const layout = host?.layout_json;
  if (!host?.svg_markup || layout?.seats?.length!==686 || layout.layoutMode!=='svgNative') return null;
  return {...base,svg_markup:host.svg_markup,layout_json:{...layout,productionId:repertoire,
    productionStage:stage,productionHall:title,productionDates:dates}};
}
