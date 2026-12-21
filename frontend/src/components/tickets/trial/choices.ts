import type { SvgNativePlacement } from '@/utils/svgNativeSeatLayout';
import type { HallSelectedSeat, SectorSummary } from '../TicketHallInteractiveBlock';
export type Item={id:string;label:string;x:number;y:number;price:number;cap:number;whole?:boolean;path?:Path2D;seat?:HallSelectedSeat;restrictedView?:boolean;zone?:SectorSummary;photo?:string};
export type Group={items:Item[];qty:number;cost:number};
export const rub=(n:number)=>n.toLocaleString('ru-RU')+' ₽';

export function seatItems(placements:SvgNativePlacement[]):Item[]{
  return placements.filter(p=>!p.previewOnly&&p.offerId&&p.available.includes(p.seat)&&Number(p.priceKey)>0&&Number.isFinite(Number(p.priceKey))).map(p=>({
    id:p.key,label:p.sectorLabel,restrictedView:p.restrictedView,price:Number(p.priceKey),cap:1,x:p.xPct*2.31,y:p.yPct*2.41,
    seat:{offerId:p.offerId,key:p.key,row:p.rowLabel,seat:p.seat,sector:p.sectorLabel,priceKey:p.priceKey}
  }));
}
export function categoryItems(zones:SectorSummary[],paths:{id:string;x:number;y:number;path:Path2D}[]):Item[]{
  return zones.flatMap(zone=>{
    const loc=paths.find(p=>p.id===zone.meta.id);
    const price=zone.maxPrice;
    const cap=Math.min(zone.meta.maxQuantity||zone.seatCount,zone.seatCount);
    if(zone.meta.boxWhole&&zone.seatCount!==zone.meta.maxQuantity)return [];
    if(!loc||!price||!Number.isFinite(price)||price<=0||cap<1)return [];
    const url=zone.meta.previewImageUrl||'';
    const photo=/^\/hall-maps\/bolshoi-views\/view-(parter|parter-vip|tier1|beletazh|balkon3)\.jpg$/.test(url)?url:undefined;
    return [{...loc,price,zone,photo,label:zone.meta.label,cap,whole:zone.meta.boxWhole}];
  })
}
export function twoPairs(items:Item[],limit:number,goal:string):Group|undefined{
  const pairs=groups(items,2,limit,goal);
  // One cheapest partner per row is sufficient to check budget feasibility.
  const row=(g:Group)=>JSON.stringify([g.items[0].label,g.items[0].seat?.row]);
  const cheapest=new Map<string,Group>();
  for(const g of pairs)if(g.cost<(cheapest.get(row(g))?.cost??Infinity))cheapest.set(row(g),g);
  const candidates=[...cheapest.values()].sort((a,b)=>a.cost-b.cost);
  for(const g of pairs){
    const partner=candidates.find(p=>row(p)!==row(g)&&g.cost+p.cost<=limit);
    if(partner)return {items:[...g.items,...partner.items],qty:4,cost:g.cost+partner.cost};
  }
}
export function groups(items:Item[],qty:number,limit:number,goal:string):Group[]{
  const result:Group[]=[];
  const rows=new Map<string,Item[]>();
  for(const item of items){
    if(!item.seat){
      const cost=item.price*(item.whole?1:qty);
      if(item.cap>=qty&&cost<=limit)result.push({items:[item],qty:item.whole?item.cap:qty,cost});
    }else{
      const key=JSON.stringify([item.label,item.seat.row]);
      if(!rows.has(key))rows.set(key,[]);
      rows.get(key)!.push(item);
    }
  }
  for(const row of rows.values()){
    row.sort((a,b)=>a.x-b.x);
    for(let i=0;i+qty<=row.length;i++){
      const batch=row.slice(i,i+qty);
      if(qty>1&&(!batch[0].seat!.row||batch[0].seat!.row==='-'||batch.some((s,j)=>{
        if(!j)return false;
        const prev=batch[j-1];
        return Math.abs(Number(s.seat!.seat)-Number(prev.seat!.seat))!==1||Math.hypot(s.x-prev.x,s.y-prev.y)>3.8;
      })))continue;
      const cost=batch.reduce((n,s)=>n+s.price,0);
      if(cost<=limit)result.push({items:batch,qty,cost});
    }
  }
  function score(g:Group){
    const first=g.items[0];
    const x=g.items.reduce((v,s)=>v+s.x,0)/g.items.length-(first.seat?116.5:750);
    const y=first.y-(first.seat?221.5:-40);
    return goal==='price'?g.cost:goal==='center'?Math.abs(x):Math.hypot(x,y);
  }
  return result.sort((a,b)=>score(a)-score(b)||a.cost-b.cost);
}
export function describe({items}:Group):string{
  const first=items[0];
  if(first.seat&&items.length===4&&items.some(i=>i.label!==first.label||i.seat?.row!==first.seat?.row))
    return 'Две пары отдельно · '+[items.slice(0,2),items.slice(2)].map(pair=>describe({items:pair,qty:2,cost:0})).join(' / ');
  if(!first.seat)return first.label+(first.whole?' · целиком':'');
  return first.label+' · ряд '+first.seat.row+' · '+(items.length>1?'места ':'место ')+items.map(i=>i.seat!.seat).sort((a,b)=>a.localeCompare(b,'ru',{numeric:true})).join(', ');
}
