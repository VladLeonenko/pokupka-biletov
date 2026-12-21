// Bolshaya stage, Novoslobodskaya 23. Numbered plan:
// https://www.kinoafisha.info/russia/msk/places/shalom-scena-na-novoslobodskoy_id124070/halls/2672/
export const SHALOM_MAIN = '676fa3f158f79d0030278156';
const title = 'Театр «Шалом» — Большая сцена на Новослободской';
const sectors = [
  {id:'stalls',label:'Партер',path:'M52 132H652V388H52Z',totalSeats:263},
  {id:'gallery',label:'Места на галерее',path:'M740 154H784V418H740Z M480 466H664V510H480Z',totalSeats:20},
];

function plan() {
  const seats=[], labels=[], circles=[];
  const place=(sector,row,seat,x,y)=>{
    seats.push({sector,row:String(row),seat:String(seat),xPct:x*100/831,yPct:y*100/550});
    circles.push(`<circle cx="${x}" cy="${y}" r="2.4" place-name="${sector}" row="${row}" place="${seat}" fill="#f97316"/>`);
  };
  for(let row=1;row<=10;row++){
    const y=128+24*row;
    for(const x of [36,668]) labels.push({x,y,text:String(row),plate:false,fontSize:11});
    for(let n=1;n<=(row===10?29:26);n++) place('Партер',row,n,(row===10?652:622)-20*n,y);
  }
  for(let n=1;n<=12;n++) place(sectors[1].label,1,n,762,156+20*n);
  for(let n=13;n<=20;n++) place(sectors[1].label,1,n,642-20*(n-13),488);
  labels.push({x:762,y:137,text:'Галерея',plate:false,fontSize:12},{x:572,y:448,text:'Галерея',plate:false,fontSize:12});
  const svg_markup=`<svg xmlns="http://www.w3.org/2000/svg" width="831" height="550" viewBox="0 0 831 550">
    <title>${title}</title><rect width="100%" height="100%" fill="#f5f5f5"/>
    <g id="bolshoi-new-stage-sector-outlines">${sectors.map(s=>`<path class="sector-contour" d="${s.path}" fill="white" data-sector="${s.label}"/>`).join('')}</g>
    <g id="bolshoi-new-stage-scene"><rect x="142" y="46" width="420" height="44" rx="8" fill="#e5e5e5"/>
    <text x="352" y="74" text-anchor="middle" font-family="system-ui" font-size="18" fill="#555">Сцена</text></g>
    <g id="bolshoi-new-stage-seats">${circles.join('')}</g></svg>`;
  return {stage_external_id:SHALOM_MAIN,place_external_id:null,title,svg_markup,external_plan_url:null,
    layout_json:{preserveHallViewBox:true,hallKind:'theater',layoutMode:'svgNative',preferLayoutSeatPositions:true,
      maxZoomMultiplier:8,showSeatsAtOverview:true,grayHallWhenNoOffers:true,showUnavailableSeats:true,
      hallViewportBackground:'#f5f5f5',sectorFocusZoomMultiplier:4,seats,allSeatCoordinates:seats.map(({xPct,yPct})=>({xPct,yPct})),
      pbilet:{hallWidth:831,hallHeight:550},hallMapLabels:labels,
      sectorMode:{enabled:true,source:'bolshoi-new-stage-afisha-outlines',sectors:sectors.map(s=>({...s,fill:'#fff',accent:'#fff'}))}}};
}
const map=plan();
export function shalomMainMap(stage,deferred=false){
  if(stage!==SHALOM_MAIN) return null;
  return deferred ? {...map,svg_markup:null,layout_json:null,svg_markup_deferred:true} : structuredClone(map);
}
