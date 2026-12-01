import {compilePredicate,type PredicateRegion,type BoundPredicate,type PredicateBoundary,type PredicateTruth} from './predicate';
import {compileIntervalRegion,INTERVAL_EVIDENCE} from '../interval/program';
import {boxRectangle} from '../interval/geometry';
import {isSerializable} from '../serialization';
import {diagnosis,type Diagnostic} from '../diagnostics';
import {approximate,diagnosticOf,type MathResult,type Validation} from '../results';
import type {ComputationTask,TaskStep,TaskRequestBase} from '../tasks';
import type {ComplexCoordinate,Viewport} from '../types';
import type {Box} from './inverse';
export interface PredicateSamplingOptions {budget:number;maxEvaluations:number;maxOperations:number;maxDepth:number;minPixelSize:number;probePixelSize:number}
export const DEFAULT_PREDICATE_SAMPLING:Readonly<PredicateSamplingOptions>=Object.freeze({budget:8192,maxEvaluations:120000,maxOperations:2000000,maxDepth:20,minPixelSize:2,probePixelSize:16});
export interface PredicateSamplingRequest extends TaskRequestBase {kind:'source-predicate';region:PredicateRegion;view:Viewport;unit:number;options?:Partial<PredicateSamplingOptions>}
export interface PredicateContour {start:ComplexCoordinate;end:ComplexCoordinate;strict:boolean}
export interface PredicateTiling {
 semantics:'source-viewport';view:Viewport;exclusions:{points:ComplexCoordinate[];segments:{start:ComplexCoordinate;end:ComplexCoordinate}[]};verifiedInside:Box[];verifiedOutside:Box[];approximateInside:Box[];approximateOutside:Box[];unresolved:Box[];contours:PredicateContour[];
 method:'interval'|'numeric'|'hybrid';truncated:boolean;maxUncertaintyPx:number;diagnostics:Diagnostic[];cellVerification:typeof INTERVAL_EVIDENCE;
 resources:{cells:number;evaluations:number;operations:number};limits:PredicateSamplingOptions;
}
const bad=():Validation<never>=>({ok:false,diagnostic:diagnosis('syntax','predicate-sampling-options','Проверьте сериализуемый запрос, конечное окно и бюджеты построения области.')});
const freeze=(v:unknown):void=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}};
class Stop {constructor(readonly reason:Diagnostic){}}
export function preparePredicateTiling(request:PredicateSamplingRequest):Validation<ComputationTask<PredicateTiling,PredicateSamplingRequest>> {
 if(!isSerializable(request)||request.schema!==1||request.kind!=='source-predicate'||typeof request.id!=='string'||!request.id||request.id.length>128||request.region?.kind!=='predicate-region'||!Array.isArray(request.view)||request.view.length!==4||!request.view.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e12)||request.view[2]<=request.view[0]||request.view[1]<=request.view[3]||!Number.isFinite(request.unit)||request.unit<=0||request.unit>1e15)return bad();
 const o={...DEFAULT_PREDICATE_SAMPLING,...request.options};
 if(Object.keys(request.options??{}).some(k=>!Object.hasOwn(DEFAULT_PREDICATE_SAMPLING,k))||!Number.isInteger(o.budget)||o.budget<1||o.budget>16000||!Number.isInteger(o.maxEvaluations)||o.maxEvaluations<1||o.maxEvaluations>200000||!Number.isInteger(o.maxOperations)||o.maxOperations<1||o.maxOperations>20000000||!Number.isInteger(o.maxDepth)||o.maxDepth<0||o.maxDepth>26||!Number.isFinite(o.minPixelSize)||o.minPixelSize<.5||o.minPixelSize>64||!Number.isFinite(o.probePixelSize)||o.probePixelSize<o.minPixelSize||o.probePixelSize>128)return bad();
 const input=JSON.parse(JSON.stringify(request)) as PredicateSamplingRequest;freeze(input);
 const compiled=compilePredicate(input.region.source);if(!compiled.ok)return compiled;let bound:BoundPredicate;
 try{bound=compiled.value.bind(input.region.parameters);}catch(e){return {ok:false,diagnostic:diagnosticOf(e,'domain')};}
 const interval=compileIntervalRegion(input.region.source),root:Box=[input.view[0],input.view[2],input.view[3],input.view[1]],queue:{box:Box;depth:number}[]=[{box:root,depth:0}];
 const data:PredicateTiling={semantics:'source-viewport',view:[...input.view],exclusions:{points:[],segments:[]},verifiedInside:[],verifiedOutside:[],approximateInside:[],approximateOutside:[],unresolved:[],contours:[],method:interval.ok?'hybrid':'numeric',truncated:false,maxUncertaintyPx:0,diagnostics:[],cellVerification:INTERVAL_EVIDENCE,resources:{cells:0,evaluations:0,operations:0},limits:o};
 let intervalUsable=interval.ok;
 const samples=new Map<string,PredicateTruth>(),surfaceValues=new Map<string,number|null>();let annotationIndex=0,annotationStep=0;
 // Exclusion marks are numerical annotations, clipped only for presentation.
 const excluded=bound.excludedSegments.flatMap(segment=>{let lo=0,hi=1;const a=segment.start,b=segment.end;for(const [origin,delta,min,max] of [[a.re,b.re-a.re,root[0],root[1]],[a.im,b.im-a.im,root[2],root[3]]]){if(delta===0){if(origin<min||origin>max)return [];}else{const t0=(min-origin)/delta,t1=(max-origin)/delta;lo=Math.max(lo,Math.min(t0,t1));hi=Math.min(hi,Math.max(t0,t1));}}if(lo>hi)return [];const start={re:a.re+(b.re-a.re)*lo,im:a.im+(b.im-a.im)*lo},end={re:a.re+(b.re-a.re)*hi,im:a.im+(b.im-a.im)*hi};return [{start,end,count:Math.max(1,Math.min(256,Math.ceil(Math.hypot(end.re-start.re,end.im-start.im)*input.unit/4)))}];});
 let head=0,final:TaskStep<PredicateTiling>|undefined,cancelled:string|undefined,problem:Diagnostic|undefined;
 const issue=(kind:Diagnostic['kind'],code:string,message:string)=>diagnosis(kind,code,message);
 function charge(cost:number){if(data.resources.evaluations>=o.maxEvaluations)throw new Stop(issue('budget','predicate-evaluation-budget','Исчерпан бюджет численных вычислений.'));if(data.resources.operations+cost>o.maxOperations)throw new Stop(issue('budget','predicate-operation-budget','Исчерпан бюджет операций AST.'));data.resources.evaluations++;data.resources.operations+=cost;}
 function test(z:ComplexCoordinate,override?:number):PredicateTruth {
  const key=z.re+','+z.im+','+(override??'all'),cached=samples.get(key);if(cached)return cached;charge(bound.cost);
  const issues:Diagnostic[]=[];const result=bound.test(z,override,issues);if(issues.some(d=>d.kind==='budget'))throw new Stop(issues.find(d=>d.kind==='budget')!);samples.set(key,result);if(result==='unknown')problem??=issue('domain','predicate-undefined','Есть неопределённые участки: полюс, разрез, переполнение или недостаточная численная точность.');return result;
 }
 function value(b:PredicateBoundary,z:ComplexCoordinate){const key=b.index+':'+z.re+','+z.im;if(surfaceValues.has(key))return surfaceValues.get(key)!;charge(b.cost);const v=b.value(z);surfaceValues.set(key,v);return v;}
 function surface(b:PredicateBoundary,corners:ComplexCoordinate[],vals:(number|null)[],size:number){
  if(vals.some(v=>v===null))return;
  const v=vals as number[],scale=Math.max(...v.map(Math.abs));if(scale===0){problem??=issue('uncertain','degenerate-level-set','Вырожденный нулевой уровень: локальная размерность множества не установлена.');return;}
  const crossing=(A:ComplexCoordinate,B:ComplexCoordinate,va:number,vb:number):ComplexCoordinate|null=>{
   if(va===0)return A;if(vb===0)return B;if((va>0)===(vb>0))return null;
   const initialScale=Math.min(Math.abs(va),Math.abs(vb));
   let best=Math.abs(va)<Math.abs(vb)?A:B,residual=initialScale;
   for(let i=0;i<12;i++){const m={re:A.re/2+B.re/2,im:A.im/2+B.im/2},vm=value(b,m);if(vm===null)return null;if(Math.abs(vm)<residual){best=m;residual=Math.abs(vm);}if(vm===0)return m;if((vm>0)===(va>0)){A=m;va=vm;}else{B=m;vb=vm;}}
   // This is an approximate continuity/residual screen, never a root certificate.
   // A secant candidate helps genuine roots near grid vertices without accepting a sign jump.
   const fraction=va/(va-vb);if(Number.isFinite(fraction)&&fraction>=0&&fraction<=1){const candidate={re:A.re+(B.re-A.re)*fraction,im:A.im+(B.im-A.im)*fraction},v=value(b,candidate);if(v!==null&&Math.abs(v)<residual){best=candidate;residual=Math.abs(v);}}
   return residual<=initialScale*1e-3?best:null;
  };
  const hits:(ComplexCoordinate|null)[]=corners.map((A,i)=>crossing(A,corners[(i+1)%4],v[i],v[(i+1)%4]));
  const indices=hits.flatMap((p,i)=>p?[i]:[]),unique=[...new Map(indices.map(i=>[hits[i]!.re+','+hits[i]!.im,i])).values()];if(unique.length<2)return;
  const center={re:corners[0].re/2+corners[2].re/2,im:corners[0].im/2+corners[2].im/2},vc=value(b,center);if(vc===null)return;
 let pairs:number[][]=[];
  if(unique.length===2)pairs=[unique];else if(unique.length===4)pairs=(vc>0)===(v[0]>0)?[[0,1],[2,3]]:[[0,3],[1,2]];
  for(const [a,d] of pairs){const A=hits[a]!,B=hits[d]!,mid={re:A.re/2+B.re/2,im:A.im/2+B.im/2},vm=value(b,mid);if(vm===null||Math.abs(vm)>scale*.3||test(mid,b.index)!=='inside')continue;
   const dx=B.re-A.re,dy=B.im-A.im,norm=Math.hypot(dx,dy);if(norm===0)continue;
   if(!b.equality){const step=.3/input.unit,left=test({re:mid.re-dy/norm*step,im:mid.im+dx/norm*step}),right=test({re:mid.re+dy/norm*step,im:mid.im-dx/norm*step});if(left==='unknown'||right==='unknown'||left===right)continue;}
   if(data.contours.length>=Math.min(20000,o.budget*4))throw new Stop(issue('budget','predicate-contour-budget','Достигнут бюджет сегментов границы.'));
   data.contours.push({start:A,end:B,strict:b.strict});
  }
 }
 function finish():TaskStep<PredicateTiling>{
  for(;head<queue.length;head++)data.unresolved.push(queue[head].box);queue.length=0;head=0;
  data.maxUncertaintyPx=Math.max(0,...data.unresolved.map(b=>Math.max(b[1]-b[0],b[3]-b[2])*input.unit));
  if(problem)data.diagnostics.push(problem);
  const approximateCells=data.approximateInside.length+data.approximateOutside.length,verified=data.verifiedInside.length+data.verifiedOutside.length;
  data.method=approximateCells||data.contours.length||!intervalUsable?verified?'hybrid':'numeric':'interval';
  const budget={limit:o.budget,used:data.resources.cells,unit:'cells' as const,exhausted:data.resources.cells>=o.budget&&data.truncated};let result:MathResult<PredicateTiling>;
  if(data.unresolved.length||data.truncated){const reason=problem??issue('uncertain','predicate-boundary','Пограничные ячейки не подтверждены. Мелкие компоненты могут быть пропущены.');result={kind:'uncertain',partial:data,reason,diagnostics:[reason],budget};}
  else if(approximateCells||data.contours.length||data.exclusions.points.length||data.exclusions.segments.length){result={...approximate(data),budget,diagnostics:[issue('uncertain','predicate-approximation','Численная дискретизация не доказывает принадлежность всей ячейки; мелкие компоненты могут быть пропущены.')]};}
  else result={kind:'interval-confirmed',enclosure:data,verification:INTERVAL_EVIDENCE,diagnostics:[],budget};
  return final={id:input.id,state:'completed',result};
 }
 return {ok:true,value:{id:input.id,input,cancel:(reason='Расчёт отменён.')=>{if(!final)cancelled=reason;},step:(work=16)=>{
  if(final)return final;
  if(cancelled!==undefined){for(;head<queue.length;head++)data.unresolved.push(queue[head].box);queue.length=0;head=0;const reason=issue('cancelled','predicate-task-cancelled',cancelled);return final={id:input.id,state:'cancelled',result:{kind:'uncertain',partial:data,reason,diagnostics:[reason]}};}
  if(bound.region.dimension==='unsupported-equality'){const reason=issue('operation','source-equality-dimension','Формула условия корректна. Общее комплексное равенство или пересечение нескольких неявных равенств может задавать отдельные точки или кривые; построение такого множества ещё не реализовано. Это ограничение визуализатора.');return final={id:input.id,state:'completed',result:{kind:'unsupported',reason,diagnostics:[reason]}};}
  const quota=Math.max(1,Math.min(32,Math.floor(4096/Math.max(1,bound.cost)),Number.isFinite(work)?Math.floor(work):16));let done=0;
  while(head<queue.length&&done++<quota&&data.resources.cells<o.budget){const entry=queue[head++],box=entry.box;data.resources.cells++;
   try{
    if(interval.ok&&intervalUsable){charge(bound.cost*4);try{const classification=interval.value.classify(boxRectangle(box),input.region.parameters);if(classification!=='unknown'){data[classification==='inside'?'verifiedInside':'verifiedOutside'].push(box);continue;}}catch(e){if(diagnosticOf(e).kind==='operation')intervalUsable=false;/* Never promote an unsupported interval operation. */}}
    const mx=box[0]/2+box[1]/2,my=box[2]/2+box[3]/2,size=Math.max(box[1]-box[0],box[3]-box[2])*input.unit,corners=[{re:box[0],im:box[2]},{re:box[1],im:box[2]},{re:box[1],im:box[3]},{re:box[0],im:box[3]}],center={re:mx,im:my};
    const results=[...corners,center].map(z=>test(z,bound.region.dimension==='area'?-1:undefined)),uniform=results.every(v=>v===results[0]&&v!=='unknown');
    let boundaryValues:(number|null)[][]|undefined;
    const nearBoundary=()=>{boundaryValues=bound.boundaries.map(b=>corners.map(z=>value(b,z)));return boundaryValues.some(v=>v.some(x=>x===null)||v.some(x=>x!==null&&x<=0)&&v.some(x=>x!==null&&x>=0));};
    const canSplit=entry.depth<o.maxDepth&&mx>box[0]&&mx<box[1]&&my>box[2]&&my<box[3];
    if(canSplit&&size>o.minPixelSize&&(!uniform||size>o.probePixelSize||nearBoundary())){
     queue.push(...([[box[0],mx,box[2],my],[mx,box[1],box[2],my],[box[0],mx,my,box[3]],[mx,box[1],my,box[3]]] as Box[]).map(box=>({box,depth:entry.depth+1})));continue;
    }
    if(results.some(v=>v==='unknown'))data.unresolved.push(box);
    else if(bound.region.dimension==='area'){
     data[results[4]==='inside'?'approximateInside':'approximateOutside'].push(box);if(!uniform)data.unresolved.push(box);
    }else data.unresolved.push(box);
    bound.boundaries.forEach((boundary,i)=>surface(boundary,corners,boundaryValues?.[i]??corners.map(z=>value(boundary,z)),size));
   }catch(e){if(e instanceof Stop){problem=e.reason;data.truncated=true;data.unresolved.push(box);return finish();}problem??=diagnosticOf(e,'numeric');data.unresolved.push(box);}
  }
  if(head<queue.length&&data.resources.cells<o.budget)return {id:input.id,state:'pending',evaluations:data.resources.evaluations};
  if(head<queue.length){data.truncated=true;problem=issue('budget','predicate-cell-budget','Достигнут бюджет ячеек; часть окна не исследована.');return finish();}
  // Annotation probes share the same budgets and cooperative stepping contract.
  try{for(let work=0;work<quota&&annotationIndex<bound.excludedPoints.length+excluded.length;work++){
   if(annotationIndex<bound.excludedPoints.length){const p=bound.excludedPoints[annotationIndex++];if(p.re>=root[0]&&p.re<=root[1]&&p.im>=root[2]&&p.im<=root[3]&&test(p)==='outside')data.exclusions.points.push(p);continue;}
   const segment=excluded[annotationIndex-bound.excludedPoints.length],at=(t:number)=>({re:segment.start.re+(segment.end.re-segment.start.re)*t,im:segment.start.im+(segment.end.im-segment.start.im)*t}),start=at(annotationStep/segment.count),end=at((annotationStep+1)/segment.count),mid=at((annotationStep+.5)/segment.count);
   if(test(mid)==='outside'&&test(start)==='outside'&&test(end)==='outside')data.exclusions.segments.push({start,end});
   if(++annotationStep>=segment.count){annotationStep=0;annotationIndex++;}
  }}catch(e){if(e instanceof Stop){problem=e.reason;data.truncated=true;}else problem??=diagnosticOf(e,'numeric');return finish();}
  if(annotationIndex<bound.excludedPoints.length+excluded.length)return {id:input.id,state:'pending',evaluations:data.resources.evaluations};
  return finish();
 }}};
}
