import {PREORDER_TERMS} from '@/utils/nutcrackerPreorder';
import {useMemo,useState,useRef,useEffect,type ComponentProps} from 'react';
import {MapCanvas} from './MapCanvas';
import {historyZones} from './historical';
import {categoryItems,seatItems,groups,twoPairs,describe,rub,type Group,type Item} from './choices';
import {record,type Stage} from './experiment';
import type {SvgNativePlacement} from '@/utils/svgNativeSeatLayout';
import type {HallSelectedSeat,SectorSummary} from '../TicketHallInteractiveBlock';
import css from './trial.module.css';

type Props={
  prepaidNutcracker?:boolean;
  showSeatPins?:boolean; stage:Stage; layout:unknown; placements:SvgNativePlacement[]; sectors:SectorSummary[];
  selected:HallSelectedSeat[];prices?:string[]|null;busy:boolean;classic:()=>void;
  choose:(seats:HallSelectedSeat[])=>void;category:(sector:SectorSummary,qty:number)=>void;
};
const priorities=[['price','Подешевле'],['center','К центру'],['stage','Ближе к сцене']];
const identity=(g:Group)=>JSON.stringify([g.items.map(i=>i.id),g.qty,g.cost]);
export default function Trial({showSeatPins,prepaidNutcracker,stage,layout,placements,sectors,selected,prices,busy,classic,choose,category}:Props){
  const big=stage==='bolshoi';
  const all=useMemo(()=>big?categoryItems(sectors,historyZones):seatItems(placements),[big,sectors,placements]);
  const selectedIds=all.filter(i=>selected.some(s=>big?s.sector===i.label:s.key===i.id)).map(i=>i.id);
  const items=all.filter(i=>!prices?.length||prices.includes(String(i.price))||selectedIds.includes(i.id));
  const [count,setCount]=useState(2);
  const [budget,setBudget]=useState('');
  const [goal,setGoal]=useState('price');
  const [focused,setFocused]=useState<{items:Item[]}|null>(null);
  const [manual,setManual]=useState('');
  const [offset,setOffset]=useState(0);
  const [compare,setCompare]=useState(false);
  const [list,setList]=useState(false);
  const [qty,setQty]=useState(1);
  const finder=useRef<HTMLDetailsElement>(null);
  const area=useRef<HTMLDivElement>(null);
  const available=items.filter(i=>!selectedIds.includes(i.id));
  const limit=budget?Number(budget):Infinity;
  const ranked=groups(available,count,limit,goal);
  const separate=!big&&count===4?twoPairs(available,limit,goal):undefined;
  if(separate)ranked.push(separate);
  const first=ranked[offset%ranked.length];
  const second=(separate&&first!==separate?separate:null)||first&&ranked.find(g=>!g.items.some(i=>first.items.includes(i))&&g.items[0].label!==first.items[0].label)
    ||ranked.find(g=>!g.items.some(i=>first?.items.includes(i)));
  const item=items.find(i=>i.id===manual);
  const amount=item?.whole?item.cap:Math.min(qty,item?.cap||1);
  const card:Group|undefined=item?{items:[item],qty:amount,cost:item.price*(item.whole?1:amount)}:first;
  const reset=()=>{setOffset(0);setManual('');setCompare(false);setFocused(null)};
  const show=(group:Item[])=>{
    if(finder.current)finder.current.open=false;
    setFocused({items:group});
    area.current?.scrollIntoView({block:'start'});
  };
  const pick=(i:Item)=>{
    setManual(i.id);setCompare(false);setList(false);
    setQty(big?Math.min(count,i.cap):1);
    show([i]);record(stage,'new','inspect');
  };
  useEffect(()=>{if(!all.length)classic()},[all.length]);
  function accept(g:Group){
    const i=g.items[0];
    if(busy||g.items.some(s=>!all.includes(s)||selectedIds.includes(s.id)))return;
    if(i.zone)category(i.zone,g.qty);
    else choose([...selected,...g.items.map(s=>s.seat!)]);
    record(stage,'new','select');reset();
  }
  function remove(seat:HallSelectedSeat){
    choose(selected.filter(s=>big?s.sector!==seat.sector:s.key!==seat.key));reset();
  }
  const lines=selected.filter((s,j)=>!big||selected.findIndex(other=>other.sector===s.sector)===j);
  const note=goal==='price'?'Меньше общая сумма':goal==='center'?'Ближе к центру на плане':'Ближе к сцене на плане';
  const display=(g:Group)=>{
    const i=g.items[0],inCart=selectedIds.includes(i.id);
    return <section className={css.card} key={identity(g)}>
      <strong>{describe(g)}</strong>
      {g.items.some(s=>s.seat&&(s.restrictedView||/ограниченн/i.test(s.label)))&&<small>Возможен ограниченный обзор</small>}
      {i.photo&&<details><summary>Пример вида из сектора</summary><img loading="lazy" src={i.photo} alt={'Пример вида · '+i.label}/><small>Точка съёмки не подтверждена</small></details>}
      {item&&big&&!item.whole&& !inCart&&<label>Билетов <input type="number" min={1} max={item.cap} value={amount} onChange={e=>setQty(Math.max(1,Math.min(item.cap,Math.floor(+e.target.value||1))))}/></label>}
      <div className={css.row}><b>{rub(g.cost)} {i.whole?'за ложу':g.qty>1?'за '+g.qty:'за билет'}</b>
      <button type="button" onClick={()=>show(g.items)}>На схеме</button></div>
      {inCart?<small>Уже в корзине</small>:<button type="button" disabled={busy} className={css.add} onClick={()=>accept(g)}>{big?'Выбрать категорию':g.qty>1?'Выбрать места':'Выбрать место'}</button>}
    </section>
  };
  return <div className={css.root} ref={area} data-hall-trial={stage}>
    <details ref={finder} className={css.find}><summary>Подобрать билеты <small>{count} чел.{budget?' · до '+rub(+budget):''}</small></summary>
      <div className={css.fields}><label>Бюджет на всех, ₽<input type="text" inputMode="numeric" placeholder="Без лимита" maxLength={10} value={budget} onChange={e=>{setBudget(e.target.value.replace(/\D/g,''));reset()}}/></label>
      <label>Зрителей<select value={count} onChange={e=>{setCount(+e.target.value);reset()}}>{[1,2,3,4,5,6].map(n=><option key={n}>{n}</option>)}</select></label></div>
      <div className={css.tabs}>{priorities.map(([key,label])=><button type="button" key={key} aria-pressed={key===goal} onClick={()=>{setGoal(key);reset()}}>{label}</button>)}</div>
    </details>
    <div className={css.columns}>
      <div>
        <MapCanvas showSeatPins={showSeatPins && !big && !prepaidNutcracker} plan={layout as ComponentProps<typeof MapCanvas>['plan']} historical={big} items={items} selected={selectedIds} picks={card?.items||[]} onPick={pick} focus={focused} fallback={classic}/>
        <div className={css.row}><small>Синие — в продаже · Оранжевые — выбраны</small><button type="button" onClick={()=>setList(!list)}>{list?'Скрыть':'Список'}</button></div>
        {list&&<div className={css.list}>{items.map(i=><button type="button" key={i.id} onClick={()=>pick(i)}>{describe({items:[i],qty:1,cost:i.price})}{i.restrictedView&&" · Ограниченный обзор"} · {rub(i.price)}</button>)}</div>}
      </div>
      <div>
        {lines.map(s=><div className={css.row} key={s.key}><span>{s.sector} · {big?s.boxWhole?'ложа целиком':selected.filter(o=>o.sector===s.sector).length+' бил.':'ряд '+s.row+', место '+s.seat}</span><button type="button" disabled={busy} onClick={()=>remove(s)}>Убрать</button></div>)}
        <div className={css.row}><b>{item?'Ваш выбор':big?'Категория':count===1?'Место':separate&&first===separate?'Две пары в разных рядах':'Места рядом'}</b>
        {item?<button type="button" onClick={reset}>К подбору</button>:ranked.length>1&&<button type="button" onClick={()=>{const n=(offset+1)%ranked.length;setOffset(n);show(ranked[n].items)}}>Ещё вариант →</button>}</div>
        {card?<>{!item&&!offset&&(!separate||first!==separate)&&<small>{note}{!big&&count>1?' · без прохода между местами':''}</small>}{display(card)}</>:<p>Нет подходящего варианта. Измените фильтры или выберите вручную.</p>}
        {first&&second&&!item&&<><button className={css.compare} type="button" onClick={()=>{setCompare(!compare);if(!compare)record(stage,'new','compare')}}>{compare?'Скрыть сравнение':'Сравнить · '+rub(Math.abs(second.cost-first.cost))+' разницы'}</button>
          {compare&&<>{display(second)}<small>{first.cost===second.cost?'Цена одинакова.':(second.cost>first.cost?'Второй':'Первый')+' вариант дороже на '+rub(Math.abs(second.cost-first.cost))+' за всю группу.'}</small></>}</>}
        {big&&<p><small>{prepaidNutcracker ? PREORDER_TERMS : 'Предзаказ по категории. Ряд и место сообщим при отправке билетов. Ложа продаётся целиком, если это указано.'}</small></p>}
        <button type="button" onClick={classic}>Привычная схема</button>
      </div>
    </div>
  </div>
}
