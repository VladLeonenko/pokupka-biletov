import { drawSeatLabels, type SeatLabel } from '@/utils/hallSeatLabels';
import { SeatPin } from '../SeatPin';
import { hallSeatPins, PIN_LIMIT } from '@/utils/hallSeatPins';
import {useEffect,useRef,useState} from 'react';
import {drawHistorical} from './historical';
import type {Item} from './choices';
import css from './trial.module.css';

type Plan={seats:SeatLabel[];hallMapLabels?:{x:number;y:number;text:string}[];sectorMode:{sectors:{label:string;path:string}[]}};
type Props={showSeatPins?:boolean;plan:Plan;historical:boolean;items:Item[];selected:string[];picks:Item[];onPick:(item:Item)=>void;fallback:()=>void;focus:{items:Item[]}|null};
type Point={x:number;y:number};
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(v,b));
export function MapCanvas(props:Props){
  const [overview,setOverview]=useState<{w:number;h:number;k:number;cx:number;cy:number}|null>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const api=useRef<{scale:(n:number)=>void;home:()=>void;draw:()=>void;focus:(items:Item[])=>void}>();
  const live=useRef(props);
  const {historical:big,plan}=props;
  useEffect(()=>{
    live.current=props;
    api.current?.draw();
  },[props]);
  useEffect(()=>{
    const map=canvas.current!;
    const ctx=map.getContext('2d');
    if(!ctx){live.current.fallback();return}
    const width=big?1520:190,height=big?1300:221;
    const origin=big?{x:750,y:466}:{x:116.5,y:120};
    const contours=big?[]:plan.sectorMode.sectors.filter(s=>!/ограниченной видимостью|откидное/i.test(s.label)).map(s=>({label:s.label,path:new Path2D(s.path)}));
    const dots=big?[]:Array.from(new Map(plan.seats.map(s=>[s.xPct+'|'+s.yPct,{x:s.xPct*2.31,y:s.yPct*2.41}])).values());
    const pitch=new Map<string,number>();
    for(const a of dots){
      let step=4;
      for(const b of dots)if(a!==b&&Math.abs(a.x-b.x)<step)step=Math.min(step,distance(a,b));
      pitch.set(a.x.toFixed(3)+','+a.y.toFixed(3),step);
    }
    const dpi=Math.min(window.devicePixelRatio||1,3);
    let w=0,h=0,fit=0,k=0,cx=origin.x,cy=origin.y,animation=0;
    const X=(x:number)=>(x-cx)*k+w/2,Y=(y:number)=>(y-cy)*k+h/2;
    const world=(p:Point)=>({x:(p.x-w/2)/k+cx,y:(p.y-h/2)/k+cy});
    function render(){
      if(!w||!fit||!ctx)return;
      const {items,selected,picks}=live.current;
      if (!big && live.current.showSeatPins) {
        setOverview(prev => k > fit * 1.01 ? null :
          prev?.w === w && prev.h === h && prev.k === k && prev.cx === cx && prev.cy === cy
            ? prev : {w,h,k,cx,cy});
      }
      const label=(title:string,x:number,y:number,size:number)=>{
        ctx.fillStyle='#505966';ctx.font='650 '+size+'px Manrope,sans-serif';
        ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(title,X(x),Y(y));
      };
      ctx.setTransform(dpi,0,0,dpi,0,0);ctx.clearRect(0,0,w,h);
      if(big){
        drawHistorical(ctx,k,X,Y,w,h,picks[0]?.id);
        label('С Ц Е Н А',750,-48,clamp(28*k,10,19));
        if(k>.39)label('Оркестровая яма',750,36,clamp(k*16,9,13));
        if(k<.93)['Партер','Амфитеатр','1 ярус','2 ярус','3 ярус','4 ярус'].forEach((t,i)=>label(t,750,[340,584,751,861,958,1042][i],clamp(24*k,9,14)));
      }else{
        ctx.save();ctx.translate(X(0),Y(0));ctx.scale(k,k);
        for(const c of contours){
          ctx.fillStyle=picks.some(p=>p.label.toLowerCase().startsWith(c.label.toLowerCase()))?'#e6effc':'white';
          ctx.fill(c.path);
        }
        ctx.restore();
        ctx.fillStyle='#d7dee8';ctx.beginPath();
        for(const p of dots){
          const r=.8*k;
          ctx.moveTo(X(p.x)+r,Y(p.y));ctx.arc(X(p.x),Y(p.y),r,0,2*Math.PI);
        }
        ctx.fill();
        for(const l of plan.hallMapLabels||[])if(['Партер','Амфитеатр','Балкон','Бельэтаж'].includes(l.text))label(l.text,l.x,l.y,clamp(3*k,10,15));
        ctx.beginPath();ctx.moveTo(X(84),Y(216));ctx.quadraticCurveTo(X(116),Y(210),X(148),Y(216));ctx.strokeStyle='#c39863';ctx.stroke();
        label('С Ц Е Н А',116.5,222,clamp(3*k,11,17));
      }
      for(const s of items){
        const inCart=selected.includes(s.id),pick=picks.some(p=>p.id===s.id);
        ctx.fillStyle=inCart?'#ff4e18':pick?'#194790':'#78a7ee';
        if(s.path){
          ctx.save();ctx.translate(X(0),Y(0));ctx.scale(k,k);
          ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=1.5/k;ctx.stroke(s.path);
          ctx.globalAlpha=(pick||inCart) ? .85 : .34;ctx.fill(s.path);ctx.restore();
        }else if(s.seat){
          const step=pitch.get(s.x.toFixed(3)+','+s.y.toFixed(3))||3;
          const radius=Math.min(.39*step,pick||inCart?1.32:1.1)*k;
          ctx.beginPath();ctx.arc(X(s.x),Y(s.y),radius,0,Math.PI*2);ctx.fill();
          if(radius>8){
            ctx.fillStyle=inCart||pick?'white':'#102950';ctx.font='700 '+Math.min(15,radius)+'px Manrope';
            ctx.fillText(s.seat.seat,X(s.x),Y(s.y));
          }
        }
      }
      if (!big && live.current.showSeatPins && k > fit * 1.01) {
        const labels = items.flatMap(s => s.seat ? [{
          xPct:s.x/2.31, yPct:s.y/2.41, sector:s.label, row:s.seat.row, seat:s.seat.seat,
          color:selected.includes(s.id)?'#ff4e18':picks.some(p=>p.id===s.id)?'#194790':'#78a7ee',
          selected:selected.includes(s.id),
        }] : []);
        drawSeatLabels(ctx,plan.seats,labels,{width:w,height:h,x:X(0),y:Y(0),w:231*k,h:241*k});
      }
      if(k>fit*1.25){
        const scale=Math.min(68/width,66/height);
        ctx.save();ctx.translate(8,h-78);ctx.fillStyle='#ffffffec';ctx.fillRect(0,0,76,72);
        ctx.beginPath();ctx.rect(0,0,76,72);ctx.clip();ctx.translate(38,36);
        for(const s of big?items:dots){
          ctx.fillStyle=big?'#78a7ee':'#cad4df';ctx.fillRect((s.x-origin.x)*scale,(s.y-origin.y)*scale,big?3:1.2,big?3:1.2);
        }
        ctx.strokeStyle='#ff4e18';ctx.strokeRect((cx-origin.x-w/2/k)*scale,(cy-origin.y-h/2/k)*scale,w/k*scale,h/k*scale);ctx.restore();
      }
    }
    function draw(){try{render()}catch{live.current.fallback()}}
    const stop=()=>cancelAnimationFrame(animation);
    function move(x:number,y:number,z:number){
      stop();
      const a=cx,b=cy,c=k,start=performance.now();
      function tick(now:number){
        const t=matchMedia('(prefers-reduced-motion: reduce)').matches?1:clamp((now-start)/280,0,1);
        const u=t*t*(3-2*t);
        cx=a+(x-a)*u;cy=b+(y-b)*u;k=1/((1-u)/c+u/z);draw();
        if(t<1)animation=requestAnimationFrame(tick);
      }
      animation=requestAnimationFrame(tick);
    }
    const max=big?5:18;
    function gesture(a:Point,b:Point,factor:number){
      stop();const p=world(a);k=clamp(k*factor,fit,max);
      cx=clamp(p.x-(b.x-w/2)/k,origin.x-width/2,origin.x+width/2);
      cy=clamp(p.y-(b.y-h/2)/k,origin.y-height/2,origin.y+height/2);draw();
    }
    const home=()=>move(origin.x,origin.y,fit);
    const scale=(f:number)=>k*f<=fit?home():move(cx,cy,clamp(k*f,fit,max));
    const focus=(items:Item[])=>{
      if(!items.length)return;
      const xs=items.map(s=>s.x),ys=items.map(s=>s.y);
      move((Math.min(...xs)+Math.max(...xs))/2,(Math.min(...ys)+Math.max(...ys))/2,
        Math.max(fit,Math.min(big?(items[0].id.includes('parter')?w/480:1.6):16,(w-60)/(Math.max(...xs)-Math.min(...xs)+4))));
    };
    const taps=new Map<number,Point>();
    let start:Point,drag=false;
    const point=(e:MouseEvent)=>{const r=map.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}};
    function fingers(){
      const [a,b]=taps.values();
      return b?{center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},span:Math.max(1,distance(a,b))}:{center:a,span:1};
    }
    map.onpointerdown=e=>{
      if(e.button)return;
      stop();start=point(e);map.setPointerCapture(e.pointerId);taps.set(e.pointerId,start);drag=taps.size>1;
    };
    map.onpointermove=e=>{
      if(!taps.has(e.pointerId))return;
      const p=point(e);
      if(!drag&&distance(start,p)<5)return;
      drag=true;const a=fingers();taps.set(e.pointerId,p);const b=fingers();gesture(a.center,b.center,b.span/a.span);
    };
    map.onpointerup=map.onpointercancel=map.onlostpointercapture=(e:PointerEvent)=>{
      if(!taps.delete(e.pointerId))return;
      const q=point(e);
      if(drag||taps.size||e.type!=='pointerup'||distance(q,start)>=5){drag=true;return}
      const p=world(q);
      if(!big&&k<8){move(p.x,p.y,14);return}
      ctx!.save();ctx!.resetTransform();
      const hit=big?live.current.items.find(s=>s.path&&ctx!.isPointInPath(s.path,p.x,p.y)):
        live.current.items.find(s=>distance(p,s)<=1.44);
      ctx!.restore();
      if(hit){focus([hit]);live.current.onPick(hit)}
      else if(k<fit*3)move(p.x,p.y,fit*3);
    };
    map.onkeydown=e=>{
      const delta=({ArrowUp:[0,50],ArrowDown:[0,-50],ArrowLeft:[50,0],ArrowRight:[-50,0]} as Record<string,number[]>)[e.key];
      if(delta)gesture({x:0,y:0},{x:delta[0],y:delta[1]},1);
      else if(e.key==='Home')home();
      else if(['+','=','-'].includes(e.key))scale(e.key==='-' ? .65 : 1.5);
      else return;
      e.preventDefault();
    };
    const wheel=(e:WheelEvent)=>{e.preventDefault();gesture(point(e),point(e),Math.exp(-e.deltaY*.002))};
    map.addEventListener('wheel',wheel,{passive:false});
    const observer=new ResizeObserver(()=>{
      if(!map.clientWidth||!map.clientHeight)return;
      stop();const full=k<=fit*1.01;
      w=map.clientWidth;h=map.clientHeight;map.width=w*dpi;map.height=h*dpi;
      fit=Math.min((w-16)/width,(h-20)/height);
      if(full){cx=origin.x;cy=origin.y;k=fit}else k=Math.max(k,fit);
      draw();
    });
    observer.observe(map);api.current={scale,home,focus,draw};
    return ()=>{stop();map.removeEventListener('wheel',wheel);observer.disconnect();api.current=undefined};
  },[big,plan]);
  useEffect(()=>{if(props.focus)api.current?.focus(props.focus.items)},[props.focus]);
  const available = !big && props.showSeatPins && overview
    ? props.items.filter(item => !props.selected.includes(item.id)) : [];
  const pins = overview && available.length && available.length <= PIN_LIMIT
    ? hallSeatPins(available.map(item => ({
        item,
        xPct: 50 + (item.x - overview.cx) * overview.k * 100 / overview.w,
        yPct: 50 + (item.y - overview.cy) * overview.k * 100 / overview.h,
      })), overview.w, overview.h) : [];
  return <div className={css.frame} style={{background:big?'white':'#f5f5f5'}}>
    <canvas aria-label="Схема зала. Стрелки перемещают, плюс и минус меняют масштаб. Выбор доступен в списке." ref={canvas} tabIndex={0}/>
    {overview && pins.map(pin => (
      <SeatPin key={`${pin.x}:${pin.y}`} pin={pin} width={overview.w} height={overview.h}
        onClick={() => api.current?.focus(pin.points.map(p => p.item))} />
    ))}
    <button type="button" className={css.home} onClick={()=>api.current?.home()}>Весь зал</button>
    <div className={css.zoom}>{[1.55,1/1.55].map(f=><button type="button" key={f} aria-label={f>1?'Приблизить':'Отдалить'} onClick={()=>api.current?.scale(f)}>{f>1?'+':'−'}</button>)}</div>
  </div>;
}
