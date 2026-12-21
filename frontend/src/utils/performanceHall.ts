// Special seating applies only to these productions on these stages.
export function performanceHall(repertoire: string, stage?: string | null) {
  if (stage === '6052f80413cd03003015deb6' && repertoire === '6735c3a7569a15f2087b9049') return 'hodzha';
  if (stage === '6396b7f0d6cfc5004d20db64' && repertoire === '6735c3a8569a15f2087ba45d') return 'chto';
  return null;
}

// theatreofnations.ru/event/dc218fd939aed78c6b99f655fa3fb472/
// Official coordinates (168 + 80*n) scaled to the existing 20px seat pitch.
export function hodzhaHall(base: unknown) {
  if (!base || typeof base !== 'object') return null;
  const layout = base as Record<string, unknown>;
  if (!Array.isArray(layout.seats) || layout.seats.length !== 105) return null;
  const seats = Array.from({length:126}, (_, i) => ({
    row:String(1 + Math.floor(i / 21)), seat:String(1 + i % 21), sector:'Партер',
    xPct:100 * (50 + i % 21 * 20) / 520, yPct:100 * (50 + Math.floor(i / 21) * 20) / 190,
  }));
  const path = 'M34 34H466V166H34Z';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 190" width="520" height="190">
    <rect width="520" height="190" fill="#f5f5f5"/>
    <g id="bolshoi-new-stage-sector-outlines"><path class="sector-contour" d="${path}" fill="white" data-sector="Партер"/></g>
    <g id="bolshoi-new-stage-scene"><text x="250" y="26" text-anchor="middle" font-family="system-ui" font-size="16" fill="#777">Сцена</text></g>
    <g id="bolshoi-new-stage-seats">${seats.map(s =>
      `<circle cx="${Math.round(s.xPct*5.2)}" cy="${Math.round(s.yPct*1.9)}" r="2.4" place-name="Партер" row="${s.row}" place="${s.seat}" fill="#f97316"/>`
    ).join('')}</g></svg>`;
  return {svg, layout:{
    ...layout, preserveHallViewBox:true, seats, allSeatCoordinates:seats.map(({xPct,yPct}) => ({xPct,yPct})),
    pbilet:{hallWidth:520,hallHeight:190},
    bolshoiNewStage:{hallWidth:520,hallHeight:190,transform:'identity',placeCount:126,sectorCount:1,sectorCounts:{Партер:126}},
    hallMapLabels:[{x:250,y:100,text:'Партер',plate:false,fontSize:11}],
    sectorMode:{enabled:true,source:'bolshoi-new-stage-afisha-outlines',sectors:[
      {id:'партер',label:'Партер',path,fill:'#fff',accent:'#fff',totalSeats:126,maxQuantity:8},
    ]},
  }};
}

// Bileter performances 21470489–21470493 have identical floor plans.
// Empty places have x/y only. Never assign a ticket number by array order.
export function bdtOverview() {
  const points: [number, number][] = [];
  function line(y: number, x: number, count: number) {
    for (let i=0; i<count; i++) points.push([x+50*i,y]);
  }
  for (let y=200; y<=1150; y+=50) {
    if (y===600) continue;
    if (y===1150) line(y,350,18);
    else line(y,500,12);
    if (y>=250 && y<=550) {
      line(y,250,4);
      line(y,1150,4);
    }
  }
  for (let i=0;i<8;i++) {
    points.push([75+i*25,970+i*40],[1475-i*25,970+i*40]);
  }
  [8,9,11,12,7].forEach((count,i) => {
    line(1350+i*50,i===4 ? 200 : 700-count*50,count);
    line(1350+i*50,i===4 ? 1050 : 900,count);
  });
  return points;
}

// Guard against cached main-hall plans returned for other stages.
const simonovskaya = new Set([
  '5f3def9308192a003157dc78',
  '67166acb58f79d00302775b4',
  '5f3deede08192a003157dc74',
]);
export function alternateVakhtangovStage(stage?: string | null) {
  if (stage && simonovskaya.has(stage)) return 'Симоновская сцена';
  if (stage === '5f3dee4f08192a003157dc71') return 'Новая сцена';
  if (stage === '5f3def3508192a003157dc76') return 'Студия';
  return null;
}

export const MALY_MAIN = '603acf3513cd03003015d806';

// seatMapKey discards № followed by digits. Keep the digits for every Maly box.
export function malyBox(sector?: string) {
  return sector?.trim().toLowerCase().match(/^ложа (?:бенуара|бельэтажа|первого яруса) №?\s*\d+, (?:левая|правая) сторона$/u)
    ? sector.trim().toLowerCase().replace(/№\s*/, '') : undefined;
}

export function malyLayout(layout: unknown) {
  const data = layout as { seats?: {sector?:string}[] } | null;
  if (!Array.isArray(data?.seats)) return layout;
  return {...data, seats:data.seats.map(s => {
    const sector = malyBox(s?.sector);
    return sector ? {...s, sector} : s;
  })};
}

// RAMT 1659 has unnumbered sector outlines. Generic "партер" ties all
// three sections, and one tier label contains a typo. Never guess a side.
export function ramtNeedsList(stage: string | null | undefined, layout: unknown,
  offers: readonly {Sector?: string | null}[]) {
  if (stage !== '5f4d7f1d9a3e0700303116ba') return false;
  const plan = layout as {pbilet?:{layoutId?:string}, seats?:unknown[],
    sectorMode?:{sectors?:{label?:string}[]}} | null;
  if (plan?.pbilet?.layoutId !== '1659' || plan.seats?.length) return false;
  const sectors = plan.sectorMode?.sectors;
  if (!Array.isArray(sectors)) return false;
  const labels = new Set(sectors.map(s => s.label?.trim().toLowerCase()));
  return offers.some(o => !!o.Sector && !labels.has(o.Sector.trim().toLowerCase()));
}

export const SHALOM_MAIN = '676fa3f158f79d0030278156';

export function needsSeatConfirmation(stage: string | null | undefined, seats: string[]) {
  return (stage === SHALOM_MAIN || stage === '5f3dedaa08192a003157dc6d') &&
    seats.some(n => /^0(?:\s*центр)?$/iu.test(n.trim()));
}

export const GREAT_CIRCUS = '656b3e2f3bd226003014fde6';

// The operator's Intickets plan faces the orchestra at the bottom.
// Rotate the known 3233 geometry as a unit, leaving text upright.
export function circusHall(base: unknown, svg: string) {
  type Point = {xPct:number; yPct:number; sector:string; row:string; seat:string};
  type Label = {x:number; y:number; text:string; fontSize:number};
  const source = base as {pbilet?:{hallWidth:number;hallHeight:number};seats?:Point[];
    hallMapLabels?:Label[];sectorMode?:{sectors?:{path:string;label:string}[]};
    sellableSeats?:unknown[];allSeatCoordinates?:unknown[]} | null;
  const w=2167, h=2166;
  const paths=source?.sectorMode?.sectors;
  if (source?.pbilet?.hallWidth!==w || source.pbilet.hallHeight!==h ||
      source.seats?.length!==3287 || paths?.length!==8 || source.hallMapLabels?.length!==8 ||
      source.sellableSeats?.length || source.allSeatCoordinates?.length ||
      !source.seats.some(s=>s.sector==='Ложа Е' && s.row==='2' && s.seat==='4' && s.xPct<50 && s.yPct<10) ||
      !svg.includes('>Сцена</text>') || svg.includes('<circle')) return null;
  const sectors=[];
  for(const sector of paths) {
    // All paths in this import use absolute pairs, including cubic control points.
    if (!/^[MLCZ0-9.\s-]+$/.test(sector.path) || !svg.includes('d="'+sector.path+'"')) return null;
    let axis=0;
    const path=sector.path.replace(/-?\d+(?:\.\d+)?/g, n=>String((axis++%2?h:w)-Number(n)));
    if (axis%2) return null;
    sectors.push({...sector,path});
    svg=svg.replace('d="'+sector.path+'"','d="'+path+'"');
  }
  const seats=source.seats.map(s=>({...s,xPct:100-s.xPct,yPct:100-s.yPct}));
  // Keep the sector names outside the outer row (radius <= 1025).
  const angles:Record<string,number>={'Сектор А':145,'Сектор Б':-155,'Сектор В':-113,
    'Сектор Г':-67,'Сектор Д':-25,'Сектор Е':35};
  const labels=source.hallMapLabels.map(l=>{
    const angle=angles[l.text];
    if (angle==null) return {...l,x:w-l.x,y:2100,fontSize:32};
    const rad=angle*Math.PI/180;
    return {...l,x:w/2+1068*Math.cos(rad),y:h/2+1068*Math.sin(rad),
      rotate:angle+(angle<0?90:-90),fontSize:40};
  });
  svg=svg.replace(/<g id="bolshoi-new-stage-sector-labels"[^>]*>[\s\S]*?<\/g>/,'')
    .replace(/<g id="bolshoi-new-stage-scene">[\s\S]*?<\/g>/,
      '<g id="bolshoi-new-stage-scene" text-anchor="middle" fill="#777" font-family="system-ui"><ellipse cx="1083" cy="1083" rx="434" ry="434" fill="white" stroke="#e4e4e4" stroke-width="12"/><text x="1083" y="1100" font-size="54">Манеж</text><text x="1083" y="2115" font-size="32">Оркестр</text></g>');
  return {svg,layout:{...source,preserveHallViewBox:true,seats,hallMapLabels:labels,
    sectorMode:{...source.sectorMode,sectors}}};
}

// Cyrillic В is a separate sector from Б. Transliteration may resolve В to B and then Б.
export function exactCircusKey(sector:unknown,row:unknown,seat:unknown) {
  return JSON.stringify([String(sector??'').trim().toLowerCase().replace(/\s+/g,' '),
    String(row??'').trim(),String(seat??'').trim()]);
}
