import {describe,it,expect} from 'vitest';
import {compileHolomorphic,encloseHolomorphic,bindHolomorphic} from './holomorphic';
import {verifyRootBox,boxWidth} from './krawczyk';
import {prepareRootIsolationTask} from './tasks';
import {DEFAULT_ROOT_OPTIONS,validateRootOptions} from './options';
import type {RootRequest,RootIsolationData} from './types';
import {valueOf,type Validation,type MathResult} from '../results';
import {isSerializable} from '../tasks';
import {syntaxCacheStats} from '../syntax/ast';
import {mathAlgorithms} from '../algorithms';
import * as R from '../interval/real';
import * as C from '../interval/complex';
const ok=<T>(v:Validation<T>):T=>{if(!v.ok)throw new Error(v.diagnostic.message);return v.value;};
const program=(s:string)=>ok(compileHolomorphic(s));
const bound=(s:string)=>ok(bindHolomorphic(program(s)));
const box=(lo:number,hi:number,l=lo,h=hi)=>C.rectangle(R.interval(lo,hi),R.interval(l,h));
function encloses(x:R.Interval,v:number){expect(x.lower).toBeLessThanOrEqual(v);expect(x.upper).toBeGreaterThanOrEqual(v);}
const request=(s:string,patch:Partial<RootRequest>={}):RootRequest=>({schema:1,id:'roots',kind:'polynomial-roots',source:s,...patch});
function solve(s:string,patch:Partial<RootRequest>={}):MathResult<RootIsolationData>{const task=ok(prepareRootIsolationTask(request(s,patch)));for(let i=0;i<20000;i++){const r=task.step(64);if(r.state!=='pending')return r.result;}throw new Error('Unbounded solver');}
function roots(r:MathResult<RootIsolationData>){const d=valueOf(r);if(!d)throw new Error(JSON.stringify(r));return d;}
function assertComplete(r:MathResult<RootIsolationData>,degree:number){
 expect(r.kind).toBe('interval-confirmed');const d=roots(r);expect(d.complete).toBe(true);expect(d.degree).toBe(degree);expect(d.confirmed).toHaveLength(degree);
 expect(d.completeness.criterion).toBe('degree-and-disjoint-simple-roots');
 for(let i=0;i<d.confirmed.length;i++){
  const cert=d.confirmed[i];expect(cert.proof.criterion).toBe('krawczyk-contraction');expect(cert.proof.contractionUpper).toBeLessThan(1);expect(C.includes(cert.proof.box,cert.proof.operator!)).toBe(true);expect(boxWidth(cert.enclosure)).toBeLessThanOrEqual(DEFAULT_ROOT_OPTIONS.targetWidth);
  for(let j=0;j<i;j++)expect(C.intersection(cert.enclosure,d.confirmed[j].enclosure)).toBeNull();
 }
 expect(isSerializable(r)).toBe(true);expect(JSON.parse(JSON.stringify(r))).toEqual(r);return d;
}
describe('interval automatic differentiation preserves the original algebraic AST',()=>{
 it('encloses polynomial and quotient derivatives without finite differences',()=>{
  const a=valueOf(encloseHolomorphic(program('z^3+2*z'),C.point(1,1)))!;
  encloses(a.value.re,0);encloses(a.value.im,4);encloses(a.derivative.re,2);encloses(a.derivative.im,6);
  const b=valueOf(encloseHolomorphic(program('(z-1)/(z+1)'),C.point(1,1)))!;
  // 2/(2+i)^2 = (6-8i)/25.
  encloses(b.derivative.re,6/25);encloses(b.derivative.im,-8/25);
  const c=valueOf(encloseHolomorphic(program('(z^2+1)^3'),C.point(1)))!;encloses(c.derivative.re,24);
  const d=valueOf(encloseHolomorphic(program('z^(-2)'),C.point(2)))!;encloses(d.value.re,.25);encloses(d.derivative.re,-.25);
  const edge=valueOf(encloseHolomorphic(program('z^(-1024)'),C.point(1)))!;encloses(edge.value.re,1);encloses(edge.derivative.re,-1024);
 });
 it('binds parameters without reparsing and owns parameter snapshots',()=>{
  const p=program('a*z^n+0.1'),parses=syntaxCacheStats().parses,scope={a:2,n:3},b=ok(bindHolomorphic(p,scope));scope.a=99;
  for(let a=1;a<5;a++){expect(program('a*z^n+0.1')).toBe(p);const j=valueOf(encloseHolomorphic(p,C.point(1),{a,n:2}))!;encloses(j.derivative.re,2*a);}
  encloses(b.jet(C.point(1)).derivative.re,6);expect(syntaxCacheStats().parses).toBe(parses);
  expect(bindHolomorphic(p,{a:2})).toMatchObject({ok:false,diagnostic:{code:'missing-root-parameter'}});
 });
 it('retains removable singularities, zero powers, and zero times undefined',()=>{
  for(const s of ['z/z','1/(1/z)','0*(1/z)','z^0','(z-z)^0'])expect(encloseHolomorphic(program(s),box(-.01,.01))).toMatchObject({kind:'uncertain',reason:{kind:'domain'}});
  expect(encloseHolomorphic(program('z^1'),C.point(0)).kind).toBe('interval-confirmed');
 });
 it('never uses holomorphic derivatives for nonholomorphic or unverified operations',()=>{
  for(const s of ['Re(z)','Im(z)','conj(z)','abs(z)','arg(z)'])expect(compileHolomorphic(s)).toMatchObject({ok:false,diagnostic:{code:'non-holomorphic-jacobian-required'}});
  for(const s of ['exp(z)','sin(z)','cos(z)','sqrt(z)'])expect(compileHolomorphic(s)).toMatchObject({ok:false,diagnostic:{kind:'operation'}});
  expect(encloseHolomorphic(program('z^.5'),C.point(2))).toMatchObject({kind:'uncertain',reason:{code:'root-integer-power'}});
  expect(encloseHolomorphic(program('pi*z'),C.point(2)).kind).not.toBe('interval-confirmed');
 });
});
describe('sufficient real 2D Krawczyk criteria',()=>{
 it('proves unique roots and exclusion, with explicit interval evidence',()=>{
  const a=verifyRootBox(bound('z^2-1'),box(.9,1.1,-.1,.1));expect(a).toMatchObject({kind:'interval-confirmed',enclosure:{status:'unique-root',proof:{criterion:'krawczyk-contraction'}}});
  expect(C.includes(valueOf(a)!.enclosure!,C.point(1))).toBe(true);
  expect(verifyRootBox(bound('z^2-1'),box(2,3,1,2))).toMatchObject({kind:'interval-confirmed',enclosure:{status:'no-root',proof:{criterion:'range-exclusion'}}});
  // Natural interval dependency contains 0, whereas K is close to 1, outside X.
  expect(verifyRootBox(bound('z-z+z-1'),box(2,3,-.1,.1))).toMatchObject({kind:'interval-confirmed',enclosure:{status:'no-root',proof:{criterion:'krawczyk-exclusion'}}});
 });
 it('can prove existence separately from contraction uniqueness',()=>{
  const r=verifyRootBox(bound('z'),box(-10,10,-1,1),{re:0,im:0},[[.5,1],[0,.5]]);
  expect(r).toMatchObject({kind:'interval-confirmed',enclosure:{status:'exists',proof:{criterion:'krawczyk-self-map'}}});expect(valueOf(r)!.proof!.contractionUpper).toBeGreaterThan(1);
 });
 it('does not mistake residual, singular matrices, boundary roots or poles for proofs',()=>{
  expect(verifyRootBox(bound('z^2'),box(-1e-10,1e-10))).toMatchObject({kind:'uncertain',partial:{status:'unknown'}});
  expect(verifyRootBox(bound('z'),box(-1,1),undefined,[[0,0],[0,0]])).toMatchObject({kind:'uncertain',reason:{code:'unverified-preconditioner'}});
  expect(verifyRootBox(bound('z-1'),box(1,2,-.1,.1))).toMatchObject({kind:'uncertain'});
  expect(verifyRootBox(bound('1/z'),box(-.1,.1))).toMatchObject({kind:'uncertain',reason:{kind:'domain'}});
  expect(verifyRootBox(bound('z'),box(0,0))).toMatchObject({kind:'uncertain'});
  expect(verifyRootBox(bound('z^2'),box(1e200,2e200))).not.toMatchObject({kind:'interval-confirmed',enclosure:{status:'unique-root'}});
 });
});
describe('global polynomial isolation and original rational domain',()=>{
 it.each([1,2,3,5])('proves completeness for z^%i-1 from disjoint simple root certificates',n=>{
  const d=assertComplete(solve(`z^${n}-1`),n);expect(d.rootBound).not.toBeNull();
  for(const cert of d.confirmed){const z={re:(cert.enclosure.re.lower+cert.enclosure.re.upper)/2,im:(cert.enclosure.im.lower+cert.enclosure.im.upper)/2};expect(Math.abs(Math.hypot(z.re,z.im)-1)).toBeLessThan(1e-7);}
  expect(d.confirmed.some(c=>C.includes(c.enclosure,C.point(1)))).toBe(true);
 });
 it('isolates a quadratic and complex coefficients against analytic roots',()=>{
  const a=assertComplete(solve('z^2+1'),2);for(const v of [C.point(0,1),C.point(0,-1)])expect(a.confirmed.some(c=>C.includes(c.enclosure,v))).toBe(true);
  const b=assertComplete(solve('(z-(1+i))*(z-(2-i))'),2);for(const v of [C.point(1,1),C.point(2,-1)])expect(b.confirmed.some(c=>C.includes(c.enclosure,v))).toBe(true);
 });
 it('handles parameters and exact vanishing leading coefficients',()=>{
  assertComplete(solve('a*z^2+b*z+1',{parameters:{a:1,b:0}}),2);
  expect(roots(solve('a*z-1',{parameters:{a:2}})).parameters).toEqual({a:2});
  assertComplete(solve('a*z^2+b*z+1',{parameters:{a:0,b:2}}),1);
  expect(solve('a*z^2+b*z+1',{parameters:{a:0,b:0}})).toMatchObject({kind:'analytic',value:{degree:0,complete:true,confirmed:[]}});
  expect(solve('(0.1+0.2-0.3)*z^2+z-1')).toMatchObject({kind:'interval-confirmed',enclosure:{degree:1,complete:true}});
 });
 it('distinguishes zero and nonzero constants and an empty original domain',()=>{
  expect(solve('0')).toMatchObject({kind:'analytic',value:{degree:-1,solutionKind:'identity-on-domain',complete:true}});
  expect(solve('3')).toMatchObject({kind:'analytic',value:{degree:0,solutionKind:'finite',complete:true}});
  expect(solve('z/(z-z)',{kind:'rational-roots'})).toMatchObject({kind:'analytic',value:{solutionKind:'empty-domain',complete:true}});
  expect(solve('z/z',{kind:'rational-roots',target:{re:1,im:0}})).toMatchObject({kind:'analytic',value:{solutionKind:'identity-on-domain',complete:true}});
 });
 it('is conservative for multiple and very close roots',()=>{
  const repeated=solve('(z-1)^2',{options:{maxEvaluations:300,maxDepth:8}});expect(repeated.kind).toBe('uncertain');expect(roots(repeated).complete).toBe(false);expect(roots(repeated).confirmed).toHaveLength(0);
  const close=solve('(z-1)*(z-1.00000001)',{options:{maxEvaluations:1000,maxDepth:8}}),d=roots(close);
  if(d.complete)assertComplete(close,2);else expect(close.kind).toBe('uncertain');
  const unresolved=solve('(z-1)*(z-1.00000000000000000001)',{options:{maxEvaluations:200,maxDepth:8,targetWidth:1e-25}});expect(unresolved.kind).toBe('uncertain');expect(roots(unresolved).confirmed.length).toBeLessThan(2);
 });
 it('solves rational equations and Joukowski while keeping original poles',()=>{
  const a=assertComplete(solve('1/z',{kind:'rational-roots',target:{re:.5,im:0}}),1);expect(C.includes(a.confirmed[0].enclosure,C.point(2))).toBe(true);
  const b=assertComplete(solve('(z+1/z)/2',{kind:'rational-roots',target:{re:0,im:0}}),2);for(const z of [C.point(0,1),C.point(0,-1)])expect(b.confirmed.some(c=>C.includes(c.enclosure,z))).toBe(true);
  for(const s of ['z/z','1/(1/z)','(z^2-1)/(z-1)']){
   const r=solve(s,{kind:'rational-roots',options:{maxEvaluations:200,maxDepth:8},target:{re:s.includes('z^2')?2:0,im:0}});expect(r.kind).toBe('uncertain');expect(roots(r).complete).toBe(false);expect(roots(r).confirmed).toHaveLength(0);
  }
 });
 it('keeps individually proved roots when cleared denominators prevent completeness',()=>{
  const r=solve('(z^2-1)/(z-1)',{kind:'rational-roots',options:{maxEvaluations:300,maxDepth:8}}),d=roots(r);
  expect(r.kind).toBe('uncertain');expect(d.complete).toBe(false);expect(d.degree).toBe(2);expect(d.confirmed).toHaveLength(1);expect(C.includes(d.confirmed[0].enclosure,C.point(-1))).toBe(true);
  expect(d.domainRestrictions.some(s=>s.includes('z - (1)'))).toBe(true);
  const critical=solve('(z+1/z)/2',{kind:'rational-roots',target:{re:1,im:0},options:{maxEvaluations:200,maxDepth:8}});expect(critical.kind).toBe('uncertain');expect(roots(critical).confirmed).toHaveLength(0);
 });
 it('checks negative powers, complex targets and duplicate seeds against the original equation',()=>{
  assertComplete(solve('z^(-2)',{kind:'rational-roots',target:{re:.25,im:0}}),2);
  const a=assertComplete(solve('z^2',{target:{re:0,im:2},initialGuesses:[{re:1,im:1},{re:1,im:1}]}),2);
  for(const z of [C.point(1,1),C.point(-1,-1)])expect(a.confirmed.some(c=>C.includes(c.enclosure,z))).toBe(true);
 });
 it('does not promote overflow or unattainable binary64 precision',()=>{
  const r=solve('z^2+1e400',{options:{maxCoefficientBits:8192,maxEvaluations:100,maxDepth:2}});expect(r.kind).toBe('uncertain');expect(roots(r).confirmed).toHaveLength(0);
  const narrow=solve('z^2-2',{options:{targetWidth:1e-25,maxEvaluations:300,maxDepth:4}});expect(narrow.kind).toBe('uncertain');expect(roots(narrow).confirmed.every(c=>c.targetMet)).toBe(false);
 });
});
describe('resource-controlled serializable tasks and registry',()=>{
 it('validates options and bounded polynomial complexity',()=>{
  for(const patch of [{maxEvaluations:0},{maxEvaluations:50001},{maxDepth:33},{maxDegree:33},{targetWidth:NaN},{approximateTolerance:0},{maxCoefficientBits:10}])expect(validateRootOptions(patch).ok).toBe(false);
  expect(prepareRootIsolationTask({...request('z'),target:{re:Infinity,im:0}}).ok).toBe(false);
  expect(prepareRootIsolationTask({...request('z'),parameters:{constructor:1}}).ok).toBe(false);
  expect(prepareRootIsolationTask({...request('z'),parameters:null} as unknown as RootRequest).ok).toBe(false);
  expect(solve('z^33',{options:{maxDegree:16}})).toMatchObject({kind:'uncertain',diagnostics:expect.arrayContaining([expect.objectContaining({code:'polynomial-degree-budget'})])});
  expect(solve('z^2-1',{options:{maxAlgebraOperations:1}})).toMatchObject({kind:'uncertain',diagnostics:expect.arrayContaining([expect.objectContaining({code:'root-algebra-budget'})])});
 });
 it('keeps steps bounded, snapshots inputs, cancels and respects evaluation budgets',()=>{
  const parameters={a:1},input=request('a*z^5-1',{parameters}),task=ok(prepareRootIsolationTask(input));parameters.a=9;input.source='z';expect(task.input.source).toBe('a*z^5-1');expect(task.input.parameters!.a).toBe(1);
  expect(task.step(1)).toMatchObject({state:'pending',evaluations:0});task.cancel('');const stopped=task.step();expect(stopped).toMatchObject({state:'cancelled',result:{kind:'uncertain',reason:{kind:'cancelled'}}});expect(task.step()).toBe(stopped);
  const r=solve('z^5-1',{options:{maxEvaluations:1}});expect(r).toMatchObject({kind:'uncertain',budget:{used:1,exhausted:true}});expect(isSerializable(r)).toBe(true);
  const long=ok(prepareRootIsolationTask(request('(z-1)^3',{options:{maxEvaluations:200}})));let last=0;for(let i=0;i<1000;i++){const s=long.step(1);if(s.state!=='pending')break;expect(s.evaluations-last).toBeLessThanOrEqual(2);last=s.evaluations;if(last>10){long.cancel('obsolete');expect(long.step().state).toBe('cancelled');break;}}
 });
 it('serializes requests/results and registers only implemented methods',()=>{
  const input=request('z^3-1'),restored=JSON.parse(JSON.stringify(input));expect(isSerializable(restored)).toBe(true);const task=ok(mathAlgorithms.verifiedRootIsolation.execute(restored));expect(task.input).toEqual(input);
  expect(mathAlgorithms.verifiedHolomorphicDerivative.execute({program:program('z^2'),box:box(1,2)}).kind).toBe('interval-confirmed');
  expect(mathAlgorithms.verifiedComplexRootBox.execute({program:bound('z'),box:box(-1,1)})).toMatchObject({kind:'interval-confirmed',enclosure:{status:'unique-root'}});
 });
 it('keeps cancellation metadata consistent and result messages bounded for large shared scopes',()=>{
  const task=ok(prepareRootIsolationTask(request('(z-1)^2*(z+1)',{initialGuesses:[{re:-1,im:0}],options:{maxIterations:1,maxDepth:32,maxEvaluations:1000}})));
  for(let i=0;i<1000;i++){const next=task.step(1);expect(next.state).toBe('pending');if(next.state==='pending'&&next.evaluations>=30)break;}
  task.cancel('new parameters');const cancelled=task.step();expect(cancelled.state).toBe('cancelled');if(cancelled.state==='pending')throw new Error('not cancelled');
  const d=roots(cancelled.result);expect(d.confirmed.length).toBeGreaterThan(0);expect(d.complete).toBe(false);expect(d.completeness.confirmedSimpleRoots).toBe(d.confirmed.length);
  const parameters={...Object.fromEntries(Array.from({length:11900},(_,j)=>['a'+j,j])),a:2},input=request('a*z-1',{parameters});expect(isSerializable(input)).toBe(true);
  const r=solve('a*z-1',{parameters});expect(roots(r).parameters).toEqual({a:2});expect(isSerializable(r)).toBe(true);
 });
});
