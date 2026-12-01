import {describe,it,expect} from 'vitest';
import {compilePredicate} from './predicate';
import {preparePredicateTiling,type PredicateSamplingRequest} from './samplePredicate';
import {valueOf,type Validation} from '../results';
import {syntaxCacheStats} from '../syntax/ast';
import {isSerializable} from '../serialization';
const ok=<T>(v:Validation<T>):T=>{if(!v.ok)throw new Error(JSON.stringify(v.diagnostic));return v.value;};
const request=(text:string,patch:Partial<PredicateSamplingRequest>={}):PredicateSamplingRequest=>({schema:1,id:'source',kind:'source-predicate',region:ok(compilePredicate(text)).bind({}).region,view:[-2,2,2,-2],unit:30,...patch});
function finish(input:PredicateSamplingRequest){const task=ok(preparePredicateTiling(input));for(let j=0;j<20000;j++){const s=task.step(16);if(s.state!=='pending')return s.result;}throw new Error('Unbounded source task');}
const includes=(b:number[],x:number,y:number)=>b[0]<=x&&x<=b[1]&&b[2]<=y&&y<=b[3];
describe('automatic bounded source-predicate visualization',()=>{
 it('confirms whole cells only with the outward interval backend',()=>{
  const r=finish(request('{Re(z^2)<1}')),data=valueOf(r)!;expect(data.verifiedInside.length).toBeGreaterThan(0);expect(data.verifiedOutside.length).toBeGreaterThan(0);expect(data.contours.length).toBeGreaterThan(0);
  // Analytic extrema of x²-y² on every certified dyadic rectangle.
  for(const [x0,x1,y0,y1] of data.verifiedInside){const maximum=Math.max(x0*x0,x1*x1)-(y0<=0&&y1>=0?0:Math.min(y0*y0,y1*y1));expect(maximum).toBeLessThan(1);}
  for(const [x0,x1,y0,y1] of data.verifiedOutside){const minimum=(x0<=0&&x1>=0?0:Math.min(x0*x0,x1*x1))-Math.max(y0*y0,y1*y1);expect(minimum).toBeGreaterThanOrEqual(1);}
  expect(r.kind).not.toBe('interval-confirmed');expect(data.semantics).toBe('source-viewport');expect(JSON.parse(JSON.stringify(r))).toEqual(r);expect(isSerializable(r,{maxEntries:1000000,maxDepth:40})).toBe(true);expect(isSerializable(r,{maxEntries:10,maxDepth:40})).toBe(false);
 });
 it('never promotes transcendental probes to confirmed cells and preserves holes',()=>{
  const r=finish(request('{abs(sin(z))<0.7}')),d=valueOf(r)!;expect(d.method).toBe('numeric');expect(d.verifiedInside).toHaveLength(0);expect(d.verifiedOutside).toHaveLength(0);expect(d.approximateInside.length).toBeGreaterThan(0);expect(r.kind).not.toBe('interval-confirmed');
  const ring=finish(request('{abs(z^2)<2,abs(z^2)>0.25}')),cells=valueOf(ring)!;expect([...cells.verifiedInside,...cells.approximateInside].some(b=>includes(b,0,0))).toBe(false);expect([...cells.verifiedInside,...cells.approximateInside].some(b=>includes(b,1,0))).toBe(true);
 });
 it('uses the same mathematical region after viewport changes and handles disconnected components',()=>{
  const input=request('{abs((z-1)*(z+1))<0.4}'),r=finish(input),d=valueOf(r)!;
  for(const x of [-1,1])expect([...d.verifiedInside,...d.approximateInside].some(b=>includes(b,x,0))).toBe(true);
  const next=finish({...input,view:[10,12,12,10]});expect(valueOf(next)!.verifiedInside).toHaveLength(0);expect(input.region.source.text).toBe('{abs((z-1)*(z+1))<0.4}');
 });
 it('keeps strict and inclusive numerical contours distinct and does not fill a 1D equality',()=>{
  const a=valueOf(finish(request('{Re(z^2)<1}')))!;expect(a.contours.some(s=>s.strict)).toBe(true);
  const b=valueOf(finish(request('{Re(z^2)<=1}')))!;expect(b.contours.some(s=>!s.strict)).toBe(true);
  const eq=valueOf(finish(request('{Re(z^2)=1}')))!;expect(eq.approximateInside).toHaveLength(0);expect(eq.verifiedInside).toHaveLength(0);expect(eq.contours.length).toBeGreaterThan(0);
  expect(finish(request('{z^2=1}'))).toMatchObject({kind:'unsupported',reason:{code:'source-equality-dimension'}});
 });
 it('keeps known poles and jump discontinuities as gaps rather than false contours',()=>{
  const d=valueOf(finish(request('{1/Re(z)>0}')))!;
  expect([...d.verifiedInside,...d.approximateInside].some(b=>includes(b,0,0))).toBe(false);
  // A sign jump at x=0 has no zero level. Residual screening must not draw it.
  expect(d.contours).toHaveLength(0);expect(d.unresolved.length).toBeGreaterThan(0);
 });
 it('bounds cell/operation/evaluation work and cancels without losing unexplored cells',()=>{
  const input=request('{Im(sin(z^2))>0}',{options:{budget:2}}),limited=finish(input);expect(limited).toMatchObject({kind:'uncertain',budget:{used:2,exhausted:true}});expect(valueOf(limited)!.truncated).toBe(true);expect(valueOf(limited)!.unresolved.length).toBeGreaterThan(0);
  const ops=finish(request('{Re(z^2)<1}',{options:{maxOperations:1}}));expect(ops).toMatchObject({kind:'uncertain',reason:{code:'predicate-operation-budget'}});
  const task=ok(preparePredicateTiling(request('{Re(z^2)<1}')));expect(task.step(1).state).toBe('pending');task.cancel('obsolete');const stopped=task.step();expect(stopped).toMatchObject({state:'cancelled',result:{kind:'uncertain',reason:{kind:'cancelled'}}});if(stopped.state==='pending')throw new Error();expect(valueOf(stopped.result)!.unresolved.length).toBeGreaterThan(0);expect(task.step()).toBe(stopped);
 });
 it('reuses ASTs, owns parameters, validates requests and keeps accepted long source data serializable',()=>{
  const program=ok(compilePredicate('{Re(z^2)<a}')),parameters={a:1},region={...program.bind(parameters).region,parameters},input=request('{Re(z^2)<1}',{region}),task=ok(preparePredicateTiling(input)),parses=syntaxCacheStats().parses;parameters.a=99;input.view[0]=-100;
  expect(task.input.region.parameters.a).toBe(1);expect(task.input.view[0]).toBe(-2);for(let i=0;i<5;i++)task.step(1);expect(syntaxCacheStats().parses).toBe(parses);expect(JSON.parse(JSON.stringify(task.input))).toEqual(task.input);
  expect(preparePredicateTiling(request('{Re(z^2)<1}',{view:[-1e308,1,1,-1]})).ok).toBe(false);expect(preparePredicateTiling(request('{Re(z^2)<1}',{unit:1e308})).ok).toBe(false);
  for(const patch of [{budget:0},{maxDepth:27},{minPixelSize:0},{maxEvaluations:0},{probePixelSize:1}])expect(preparePredicateTiling(request('{Re(z^2)<1}',{options:patch})).ok).toBe(false);
 });
});

it('keeps the Re(z²)<1 boundary at grid vertices and covers all quadrants before spending refinement work',()=>{
 const result=finish(request('{Re(z^2)<1}',{unit:64,options:{minPixelSize:4}})),data=valueOf(result)!;expect(data.truncated).toBe(false);
 const distance=(x:number,y:number,s:typeof data.contours[number])=>{const dx=s.end.re-s.start.re,dy=s.end.im-s.start.im,t=Math.max(0,Math.min(1,((x-s.start.re)*dx+(y-s.start.im)*dy)/(dx*dx+dy*dy)));return Math.hypot(x-s.start.re-t*dx,y-s.start.im-t*dy);};
 for(const y of [-.75,0,.75])for(const sign of [-1,1]){const x=sign*Math.sqrt(1+y*y);expect(Math.min(...data.contours.map(s=>distance(x,y,s)))*64).toBeLessThan(.7);}
 for(const [x,y] of [[-.5,-1],[.5,-1],[-.5,1],[.5,1]])expect([...data.verifiedInside,...data.approximateInside].some(b=>includes(b,x,y))).toBe(true);
});

it('marks explicit exclusions without inventing cuts in a union that fills them',()=>{
 const disk=valueOf(finish(request('{Re(z^2)<2,z!=0,z notin [0,1]}')))!;expect(disk.exclusions.points).toEqual([{re:0,im:0}]);expect(disk.exclusions.segments.length).toBeGreaterThan(0);
 const union=valueOf(finish(request('{Re(z^2)<2 or z notin [0,1]}')))!;expect(union.exclusions.segments).toHaveLength(0);
});
