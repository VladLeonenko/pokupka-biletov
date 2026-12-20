import { Component, type ReactNode, useEffect, useRef, useState } from 'react';
import { YANDEX_METRIKA_COUNTER_ID } from '@/utils/analyticsConstants';
export type Stage = 'mht'|'bolshoi';
type Arm = 'control'|'new';
export const trialName = 'hall_v1';
// A shared preview link must not change the visitor's assignment or count as exposure.
function preview() {
  return new URLSearchParams(window.location.search).get('hall_preview') === 'new';
}
export function record(stage:Stage, arm:Arm, action:string) {
  // Visit parameters allow a segment against the existing paid purchase goal.
  // Never send order identifiers, individual seats or contact information.
  try {
    if (preview()) return;
    window.ym?.(YANDEX_METRIKA_COUNTER_ID,'params',{[trialName]:{[stage]:{[arm]:{[action]:1}}}});
  } catch { /* analytics must not affect shopping */ }
}

export function useExperiment(stage:Stage|null,enabled:boolean) {
  const [arm,setArm]=useState<Arm|null>(null);
  const [classic,setClassic]=useState(false);
  const exposed=useRef('');
  useEffect(()=>{
    if(!stage || !enabled || !window.Path2D || !window.ResizeObserver || !window.IntersectionObserver || !window.CanvasRenderingContext2D ||
       !CanvasRenderingContext2D.prototype.roundRect || !Path2D.prototype.addPath)return;
    try {
      if (preview()) { setArm('new'); return; }
      const key='bv_'+trialName;
      const value=localStorage.getItem(key);
      const variant=value==='new'||value==='control'?value:Math.random()<.5?'new':'control';
      if(value!==variant)localStorage.setItem(key,variant);
      setArm(variant);
    } catch { /* no stable assignment: keep existing map */ }
  },[stage,enabled]);
  const marker=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const target=marker.current;
    if(!target||!stage||!arm||!enabled||exposed.current===stage)return;
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting)||exposed.current===stage)return;
      exposed.current=stage;
      record(stage,arm,'shown');
      observer.disconnect();
    });
    observer.observe(target);
    return ()=>observer.disconnect();
  },[stage,arm,enabled,classic]);
  return {marker,show:stage&&enabled&&arm==='new'&&!classic,classic:()=>{
    if(stage)record(stage,'new','classic');
    setClassic(true);
  }};
}

export class Fallback extends Component<{children:ReactNode;fallback:ReactNode;stage:Stage},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true}}
  componentDidCatch(){record(this.props.stage,'new','fallback')}
  render(){return this.state.failed?this.props.fallback:this.props.children}
}
