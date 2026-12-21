// Floor plans: vakhtangov.ru/theatre/stages/new/ (numbered photo),
// kinoafisha.info venues 124534/halls/2688/ and 124535/halls/3318/.
// Stage is above the New Stage seating and below the Studio seating.
export const NEW_STAGE = '5f3dee4f08192a003157dc71';
export const STUDIO = '5f3def3508192a003157dc76';

// Simonovskaya has multiple configurations. Even one supplier stage ID
// can refer to both the Chamber Hall and the Amphitheatre.
const simonovskaya = new Set([
  '5f3def9308192a003157dc78',
  '67166acb58f79d00302775b4',
  '5f3deede08192a003157dc74',
]);
export function isSimonovskaya(stageId) {
  return simonovskaya.has(String(stageId ?? '').trim());
}

const middle = [442,422,402,382,362,343,323,303,283,262,242,222,203,183,163,142,123,102];
const first = [413,393,373,353,333,313,293,273,253,233,213,193,173,153,132];
const last = [482,463,443,422,403,382,362,342,322,302,282,262,242,222,202,182,162,142,123,103,83,62];

function makeMap(stage) {
  const studio = stage === STUDIO;
  const title = 'Театр им. Вахтангова — ' + (studio ? 'Студия' : 'Новая сцена');
  const width = studio ? 242 : 545;
  const height = studio ? 233 : 450;
  const path = studio ? 'M27 21H215V145H27Z' : 'M88 106H457V378H520V410H25V378H88Z';
  const seats = [], circles = [], labels = [];
  for (let r=1; r <= (studio ? 5 : 12); r++) {
    const xs = studio ? [181,161,141,121,101,81,61] : r===1 ? first : r===12 ? last : middle;
    const y = studio ? 149-22*r : r===12 ? 389 : 102+24*r;
    const left = xs[xs.length-1]-21;
    for (const x of [left,width-left]) {
      labels.push({x,y,text:String(r),plate:false,fontSize:10});
    }
    xs.forEach((x,i) => {
      seats.push({sector:'Партер',row:String(r),seat:String(i+1),xPct:x/width*100,yPct:y/height*100});
      circles.push(`<circle cx="${x}" cy="${y}" r="2.4" place-name="Партер" row="${r}" place="${i+1}" fill="#f97316"/>`);
    });
  }
  const svg_markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <title>${title}</title><rect width="100%" height="100%" fill="#f5f5f5"/>
    <g id="bolshoi-new-stage-sector-outlines"><path class="sector-contour" d="${path}" fill="white" data-sector="Партер"/></g>
    <g id="bolshoi-new-stage-scene">
      <rect x="${width*.2}" y="${studio?163:42}" width="${width*.6}" height="32" rx="8" fill="#e5e5e5"/>
      <text x="${width/2}" y="${studio?184:63}" text-anchor="middle" font-family="system-ui" font-size="14" fill="#555">Сцена</text>
    </g>
    <g id="bolshoi-new-stage-seats">${circles.join('')}</g></svg>`;
  return {stage_external_id:stage,place_external_id:null,title,svg_markup,
    external_plan_url:'https://vakhtangov.ru/theatre/stages/'+(studio?'studia':'new')+'/',
    layout_json:{
      preserveHallViewBox:true,hallKind:'theater',layoutMode:'svgNative',preferLayoutSeatPositions:true,
      maxZoomMultiplier:8,showSeatsAtOverview:true,grayHallWhenNoOffers:true,showUnavailableSeats:true,
      hallViewportBackground:'#f5f5f5',sectorFocusZoomMultiplier:4,
      seats,allSeatCoordinates:seats.map(({xPct,yPct})=>({xPct,yPct})),
      pbilet:{hallWidth:width,hallHeight:height},
      hallMapLabels:labels,
      sectorMode:{enabled:true,source:'bolshoi-new-stage-afisha-outlines',sectors:[
        {id:'партер',label:'Партер',path,fill:'#fff',accent:'#fff',totalSeats:seats.length},
      ]},
    }};
}

const maps = new Map([NEW_STAGE,STUDIO].map(id=>[id,makeMap(id)]));
export function vakhtangovAdditionalMap(stageId, deferred=false) {
  const map = maps.get(stageId);
  if (!map) return null;
  if (deferred) return {...map,svg_markup:null,layout_json:null,svg_markup_deferred:true};
  return structuredClone(map);
}
