import {useEffect,useRef,useState} from 'react';
import type {ComplexPlot} from '../complex/render';
import type {PredicateRenderStatus} from './renderPredicate';
export function PredicateNotice({objects}:{objects:ComplexPlot[]}){
 const host=useRef<HTMLDivElement>(null),[stats,setStats]=useState<Record<string,PredicateRenderStatus>>({});
 const predicates=objects.filter(p=>p.geometry.kind==='predicate-region'),key=JSON.stringify(predicates.map(p=>[p.id,p.geometry]));
 useEffect(()=>{const slot=host.current?.closest('.source-slot');if(!slot)return;const ids=new Set(predicates.map(p=>p.id));setStats({});
  const listener=(e:Event)=>{const s=(e as CustomEvent<PredicateRenderStatus>).detail;if(ids.has(s.id))setStats(old=>({...old,[s.id]:s}));};slot.addEventListener('predicate-status',listener);return ()=>slot.removeEventListener('predicate-status',listener);
 },[key]);
 if(!predicates.length)return null;
 const current=predicates.flatMap(p=>stats[p.id]?[stats[p.id]]:[]),pending=current.length<predicates.length||current.some(s=>s.kind==='pending'),confirmed=current.length>0&&current.every(s=>s.kind==='interval-confirmed'),unsupported=current.some(s=>s.kind==='unsupported'||s.kind==='input-error');
 const label=pending?'Построение исходной области…':confirmed?'Интервально подтверждена классификация видимых ячеек':unsupported?'Условие принято · есть ограничение построения':'Приближённое построение · возможны неточности у границ';
 return <div className="predicate-note image-note" ref={host}>
  <span className="image-precision" role="status" title={label}>{label}</span>
  <details className="image-diagnostics"><summary>Подробности построения области</summary><div className="image-diagnostics-content">
   <p>Специализированная геометрия, интервальная классификация или адаптивная численная дискретизация выбираются автоматически. Численные контуры не являются сертификатом. Мелкие компоненты могут быть пропущены.</p>
   {current.filter(s=>s.kind!=='pending').map(s=><p key={s.id}>Подтверждённых ячеек: {s.verified}; численных: {s.approximate}; неразрешённых: {s.unknown}.{s.truncated?' Достигнут вычислительный бюджет.':''} {s.message}</p>)}
  </div></details>
 </div>;
}
