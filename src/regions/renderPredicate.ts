import type JXG from 'jsxgraph';
import type {DrawablePlot} from '../complex/render';
import {preparePredicateTiling,type PredicateTiling,type PredicateSamplingRequest} from '../core/regions/samplePredicate';
import type {PredicateRegion} from '../core/regions/predicate';
import {valueOf,type MathResult} from '../core/results';
import type {ComputationTask} from '../core/tasks';
import type {Viewport} from '../state/view';
const NS='http://www.w3.org/2000/svg';let serial=0;
// Join only exactly shared endpoints. Dash phases then survive the cell tessellation.
function contourPath(segments:PredicateTiling['contours']):string {
 const key=(p:{re:number;im:number})=>p.re+','+p.im,edges=new Map<string,number[]>(),used=new Set<number>();
 segments.forEach((s,i)=>[s.start,s.end].forEach(p=>{const k=key(p),list=edges.get(k)??[];list.push(i);edges.set(k,list);}));
 let path='';
 for(let i=0;i<segments.length;i++)if(!used.has(i)){
  const first=segments[i],start=edges.get(key(first.start))!.length===1?first.start:edges.get(key(first.end))!.length===1?first.end:first.start;let point=start,index=i;path+=`M${point.re} ${point.im}`;
  for(;;){used.add(index);const s=segments[index];point=key(s.start)===key(point)?s.end:s.start;path+=`L${point.re} ${point.im}`;const adjoining=edges.get(key(point))!;if(adjoining.length!==2)break;const next=adjoining.find(j=>!used.has(j));if(next===undefined)break;index=next;}
  if(key(point)===key(start))path+='Z';
 }return path;
}

export interface PredicateRenderStatus {id:string;kind:MathResult<unknown>['kind']|'pending';verified:number;approximate:number;unknown:number;truncated:boolean;message:string;method:string}
const node=(tag:string,attributes:Record<string,string>)=>{const n=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attributes))n.setAttribute(k,v);return n;};
/** SVG adapter only. Classification and approximate contours belong to src/core. */
export function createPredicateLayer(board:JXG.Board){
 const renderer=board.renderer as typeof board.renderer&{layer:SVGGElement[]},fills=node('g',{'pointer-events':'none','data-region-layer':'predicate-fill'}),strokes=node('g',{'pointer-events':'none','data-region-layer':'predicate-boundary'});renderer.layer[0].append(fills);renderer.layer[7].append(strokes);
 const entries=new Map<string,{key:string;geometry:PredicateRegion;fill:SVGElement;stroke:SVGElement;verified:SVGElement;approximate:SVGElement;strict:SVGElement;inclusive:SVGElement;exclusions:SVGElement}>();
 let frame:number|undefined,timer:ReturnType<typeof setTimeout>|undefined,refine:ReturnType<typeof setTimeout>|undefined,active:ComputationTask<PredicateTiling,PredicateSamplingRequest>|undefined,generation=0,disposed=false,viewKey='';
 const status=(id:string,data:Partial<PredicateRenderStatus>)=>board.containerObj.dispatchEvent(new CustomEvent('predicate-status',{bubbles:true,detail:{id,verified:0,approximate:0,unknown:0,truncated:false,message:'',method:'numeric',...data}}));
 function project(){const v=board.getBoundingBox(),matrix=`matrix(${board.unitX},0,0,${-board.unitY},${-v[0]*board.unitX},${v[1]*board.unitY})`;fills.setAttribute('transform',matrix);strokes.setAttribute('transform',matrix);}
 const boxes=(cells:PredicateTiling['verifiedInside'])=>cells.map(c=>`M${c[0]} ${c[2]}H${c[1]}V${c[3]}H${c[0]}Z`).join('');
 function run(quality:'interactive'|'settled'){
  if(disposed||!entries.size)return;active?.cancel('Новая детализация.');if(frame!==undefined)cancelAnimationFrame(frame);
  const token=++generation,queue=[...entries.entries()],view=[...board.getBoundingBox()] as Viewport,unit=board.unitY;let index=0,task:ComputationTask<PredicateTiling,PredicateSamplingRequest>|undefined;
  function next(){
   frame=undefined;if(disposed||token!==generation)return;const start=performance.now();
   do{
    const [id,e]=queue[index];
    if(!task){
     status(id,{kind:'pending'});
     const budget=Math.max(128,Math.floor((quality==='interactive'?1000:8192)/queue.length)),ready=preparePredicateTiling({schema:1,id:`predicate-${++serial}`,kind:'source-predicate',region:e.geometry,view,unit,options:{budget,maxOperations:Math.max(30000,Math.floor((quality==='interactive'?300000:2000000)/queue.length)),maxEvaluations:quality==='interactive'?12000:120000,minPixelSize:quality==='interactive'?8:4,probePixelSize:quality==='interactive'?32:16}});
     if(!ready.ok){status(id,{kind:'input-error',message:ready.diagnostic.message});index++;continue;}task=ready.value;active=task;
    }
    // A single cell is the scheduling quantum; the surrounding 8 ms loop can
    // batch cheap cells without letting sixteen expensive ones monopolize a frame.
    const result=task.step(1);if(result.state==='pending')continue;
    task=undefined;active=undefined;index++;if(token!==generation||disposed)return;
    const data=valueOf(result.result);
    if(data){
     e.exclusions.replaceChildren(...data.exclusions.points.map(p=>node('circle',{cx:String(p.re),cy:String(p.im),r:String(3/unit),fill:'var(--panel)',stroke:e.strict.getAttribute('stroke')!,'stroke-width':'1.8','vector-effect':'non-scaling-stroke'})),node('path',{d:contourPath(data.exclusions.segments.map(s=>({...s,strict:true}))),fill:'none',stroke:e.strict.getAttribute('stroke')!,'stroke-width':'2','stroke-dasharray':'5 4','vector-effect':'non-scaling-stroke'}));
     e.verified.setAttribute('d',boxes(data.verifiedInside));e.approximate.setAttribute('d',boxes(data.approximateInside));
     for(const [path,strict] of [[e.strict,true],[e.inclusive,false]] as const)path.setAttribute('d',contourPath(data.contours.filter(s=>s.strict===strict)));
     for(const [k,v] of Object.entries({'data-quality':quality,'data-generation':String(token),'data-sample-view':JSON.stringify(view),'data-result-kind':result.result.kind,'data-method':data.method,'data-evaluations':String(data.resources.evaluations),'data-operations':String(data.resources.operations),'data-cells':String(data.resources.cells),'data-verified-cells':String(data.verifiedInside.length+data.verifiedOutside.length),'data-approximate-cells':String(data.approximateInside.length+data.approximateOutside.length),'data-unresolved-cells':String(data.unresolved.length),'data-truncated':String(data.truncated)}))e.fill.setAttribute(k,v);
     status(id,{kind:result.result.kind,method:data.method,verified:data.verifiedInside.length+data.verifiedOutside.length,approximate:data.approximateInside.length+data.approximateOutside.length,unknown:data.unresolved.length,truncated:data.truncated,message:result.result.diagnostics.map(d=>d.message).join(' ')});
    }else if('reason' in result.result){status(id,{kind:result.result.kind,message:result.result.reason.message});e.fill.setAttribute('data-result-kind',result.result.kind);e.fill.setAttribute('data-quality',quality);}
   }while(index<queue.length&&performance.now()-start<8);
   if(index<queue.length)frame=requestAnimationFrame(next);
  }frame=requestAnimationFrame(next);
 }
 function update(force=false){
  project();const key=JSON.stringify(board.getBoundingBox())+board.unitY;if(key===viewKey&&!force)return;viewKey=key;generation++;active?.cancel('Изменились область или окно.');active=undefined;if(frame!==undefined)cancelAnimationFrame(frame);if(refine)clearTimeout(refine);
  if(!timer&&entries.size)timer=setTimeout(()=>{timer=undefined;run('interactive');},32);
  if(entries.size)refine=setTimeout(()=>run('settled'),200);
 }
 const onUpdate=()=>update();board.on('update',onUpdate);
 return {update(plots:DrawablePlot[]){
  const source=plots.filter(p=>p.geometry.kind==='predicate-region'),ids=new Set(source.map(p=>p.id));let dirty=false;
  for(const [id,e] of entries)if(!ids.has(id)){e.fill.remove();e.stroke.remove();entries.delete(id);dirty=true;}
  for(const p of source){const geometry=p.geometry as PredicateRegion,key=JSON.stringify(geometry),old=entries.get(p.id);
   if(old?.key===key){old.verified.setAttribute('fill',p.color);old.approximate.setAttribute('fill',p.color);old.strict.setAttribute('stroke',p.color);old.inclusive.setAttribute('stroke',p.color);old.exclusions.querySelectorAll('[stroke]').forEach(n=>n.setAttribute('stroke',p.color));continue;}
   dirty=true;old?.fill.remove();old?.stroke.remove();
   const fill=node('g',{'data-predicate-id':p.id,'data-geometry':'predicate-region','fill-opacity':'.17'}),stroke=node('g',{'data-predicate-boundary-id':p.id}),verified=node('path',{'data-predicate-fill':'verified',fill:p.color}),approximate=node('path',{'data-predicate-fill':'approximate',fill:p.color}),strict=node('path',{fill:'none',stroke:p.color,'stroke-width':'1.8','stroke-dasharray':'6 5','vector-effect':'non-scaling-stroke','data-predicate-boundary':'strict'}),inclusive=node('path',{fill:'none',stroke:p.color,'stroke-width':'1.8','vector-effect':'non-scaling-stroke','data-predicate-boundary':'inclusive'}),exclusions=node('g',{'data-predicate-exclusions':''});
   fill.append(verified,approximate);stroke.append(strict,inclusive,exclusions);fills.append(fill);strokes.append(stroke);entries.set(p.id,{key,geometry,fill,stroke,verified,approximate,strict,inclusive,exclusions});
  }update(dirty);
 },clear(){disposed=true;generation++;active?.cancel('Плоскость закрыта.');if(frame!==undefined)cancelAnimationFrame(frame);if(timer)clearTimeout(timer);if(refine)clearTimeout(refine);board.off('update',onUpdate);entries.clear();fills.remove();strokes.remove();}};
}
