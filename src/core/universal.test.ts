import {describe,it,expect} from 'vitest';
import {complex,evaluate as referenceEvaluate,log as naturalLog,divide,type Complex} from 'mathjs';
import {compileMapping,bindMapping,evaluateMapping,compileGeometry,bindGeometry,compileReal,evaluateReal} from './compile';
import {compilePredicate,predicateMembership} from './regions/predicate';
import {complexSource} from './syntax/complexLatex';
import {valueOf,type Validation} from './results';
import {EXPRESSION_LIMITS} from './limits';
import {syntaxCacheStats} from './syntax/ast';
const ok=<T>(v:Validation<T>):T=>{if(!v.ok)throw new Error(JSON.stringify(v.diagnostic));return v.value;};
const p=(s:string)=>ok(compilePredicate(s));
const at=(s:string,re:number,im=0,parameters={})=>valueOf(predicateMembership(p(s),{re,im},parameters));
function close(a:{re:number;im:number},b:Complex){const scale=Math.max(1,Math.hypot(b.re,b.im));expect(Math.abs(a.re-b.re)/scale).toBeLessThan(2e-12);expect(Math.abs(a.im-b.im)/scale).toBeLessThan(2e-12);}
const cases=[
 ['z³+2z²-iz+1','z^3+2*z^2-i*z+1'],
 ['(z^3+2z^2-i)/(z^2+1)','(z^3+2*z^2-i)/(z^2+1)'],
 ['sin(exp(z^2)+iz)','sin(exp(z^2)+i*z)'],
 ['sqrt((z^2+1)/(z-1))+cos(z)','sqrt((z^2+1)/(z-1))+cos(z)'],
 ['exp(sin(z^2))+z^3/(z+i)','exp(sin(z^2))+z^3/(z+i)'],
 ['log(1+exp(z^2-iz))','log(1+exp(z^2-i*z))'],
 ['abs(sin(z^2)+cos(z))/(1+abs(z))','abs(sin(z^2)+cos(z))/(1+abs(z))'],
 ['Re(exp(z^2)+1/(z+i))','re(exp(z^2)+1/(z+i))'],
 ['conj(sin(z))+z^2','conj(sin(z))+z^2'],
 ['sin(cos(exp(z^2+1)))','sin(cos(exp(z^2+1)))'],
 ['(z+1)^(1/2+i/3)','(z+1)^(1/2+i/3)'],
 ['\\sqrt{\\sqrt{z^2+1}}','sqrt(sqrt(z^2+1))'],
 ['\\left|\\left|z\\right|+z^2\\right|','abs(abs(z)+z^2)'],
];
describe('universal compositions use the existing controlled evaluator',()=>{
 it.each(cases)('%s', (input,reference)=>{
  const program=ok(compileMapping(input)),map=ok(bindMapping(program));
  for(const [re,im] of [[-.5,.25],[0,0],[.3,-.2]]){
   const z=complex(re,im),expected=referenceEvaluate(reference,{z,log:(v:Complex)=>divide(naturalLog(v),Math.LN10)}) as Complex|number;
   close(valueOf(evaluateMapping(program,{re,im}))!,typeof expected==='number'?complex(expected,0):expected);close(map.evaluate({re,im})!,typeof expected==='number'?complex(expected,0):expected);
  }
 });
 it.each([5,10,20,30])('supports %i nested composition layers without changing AST on parameter binding',count=>{
  let source='z';for(let j=0;j<count;j++)source=`exp(0.01*sin(${source}))+a*z`;
  const program=ok(compileMapping(source)),parses=syntaxCacheStats().parses;
  for(const a of [.001,.01,.1]){const value=valueOf(evaluateMapping(program,{re:.2,im:.1},{a}))!,expected=referenceEvaluate(source,{z:complex(.2,.1),a}) as Complex;close(value,expected);expect(ok(compileMapping(source))).toBe(program);}
  expect(syntaxCacheStats().parses).toBe(parses);
 });
 it('keeps principal powers/logs and original holes, with no certification of transcendental values',()=>{
  const power=ok(compileMapping('z^.5'));close(valueOf(evaluateMapping(power,{re:-4,im:0}))!,complex(0,2));
  expect(evaluateMapping(ok(compileMapping('1/(1/z)')),{re:0,im:0})).toMatchObject({kind:'uncertain',reason:{kind:'domain'}});
  expect(evaluateMapping(ok(compileMapping('z^0')),{re:0,im:0})).toMatchObject({kind:'uncertain'});
  expect(evaluateMapping(ok(compileMapping('z^(1+i)')),{re:0,im:0})).toMatchObject({kind:'approximate',value:{re:0,im:0}});
  expect(evaluateMapping(ok(compileMapping('ln(z)')),{re:0,im:0})).toMatchObject({kind:'uncertain'});
  expect(compileMapping('z+1e-400')).toMatchObject({ok:false,diagnostic:{code:'literal-precision'}});
 });
});
describe('typed standalone predicate regions',()=>{
 it.each(['Re','\\Re','\\operatorname{Re}','\\operatorname{\\Re}','\\operatorname{\\mathrm{\\Re}}','\\mathrm{Re}'])('accepts actual wrapper variants %s',name=>{
  expect(at(`{${name}(z)<1}`,0)).toBe('inside');expect(at(`\\left\\{${name}(z)<1\\right\\}`,2)).toBe('outside');
 });
 it('separates comma intersections, unions, groups, chains and excluded segments',()=>{
  expect(at('{Re(z)<1,abs(z)>2}',0,3)).toBe('inside');expect(at('{Re(z)<1,abs(z)>2}',0,1)).toBe('outside');
  expect(at('{(abs(z)<2 or abs(z-4)<1),Im(z)>0}',4,.5)).toBe('inside');expect(at('{(abs(z)<2 or abs(z-4)<1),Im(z)>0}',4,-.5)).toBe('outside');
  expect(at('{1<abs(z)<3}',2)).toBe('inside');expect(at('{1<abs(z)<3}',1)).toBe('outside');
  expect(at('{abs(z)<2,z notin [0,1]}',.5)).toBe('outside');expect(at('{abs(z)<2,z notin [0,1]}',.5,.1)).toBe('inside');
  expect(at('{z:1<abs(z)<3}',2)).toBe('inside');
 });
 it.each(['{Re(z²+iz)<2}','{abs(z³-2z+1)<3}','{Im(sin(z²+1))>0}','{abs((z²+1)/(z-2))<4}','{Re(exp(z²)+1/(z+i))>1}','{abs(1/sqrt(z))>1}','{Re(z²)<1,Im(z³)>0}','{abs(sin(z)+cos(z²))<2,Re(z)>0}'])('compiles and binds a general source region %s',source=>{
  const geometry=ok(bindGeometry(ok(compileGeometry(source))));expect(geometry.kind).toBe('predicate-region');expect(predicateMembership(p(source),{re:.4,im:.2}).kind).toBe('approximate');
 });
 it('evaluates nonlinear predicates against independent analytic controls',()=>{
  expect(at('{Re(z^2+iz)<2}',0,2)).toBe('inside');expect(at('{Re(z^2+iz)<2}',2,0)).toBe('outside');
  expect(at('{abs(z^3-2z+1)<3}',0)).toBe('inside');expect(at('{abs(z^3-2z+1)<3}',2)).toBe('outside');expect(at('{abs(z^3-2z+1)<3}',-2)).toBe('outside');
  expect(at('{abs(1/sqrt(z))>1}',.25)).toBe('inside');expect(at('{Re(1/sqrt(z))>1}',4)).toBe('outside');expect(at('{abs(1/sqrt(z))>1}',0)).toBe('unknown');
  expect(at('{z:Re(z^2)<1}',.2)).toBe('inside');
 });
 it('checks realness structurally and never samples a point to approve a complex order',()=>{
  expect(()=>p('{1/sqrt(z)>1}').bind({})).toThrow(/только для вещественных/);
  expect(()=>p('{z^2>1}').bind({})).toThrow(/вещественных/);
  expect(at('{z*conj(z)>1}',2)).toBe('inside');expect(at('{(z+1)*conj(z+1)>1}',1)).toBe('inside');
  expect(at('{sqrt(abs(z))>1}',4)).toBe('inside');expect(at('{asin(sin(Re(z)))>0}',.5)).toBe('inside');
 });
 it('uses principal Arg for the new syntax and separates equality geometry from area',()=>{
  expect(at('{arg(z)>pi}',-1,-1)).toBe('outside');expect(at('{arg(z)>0}',-1,0)).toBe('inside');expect(at('{arg(z)>0}',0,0)).toBe('unknown');
  expect(p('{Re(z^2)=1}').bind({}).region.dimension).toBe('implicit');expect(p('{Re(z^2)=1 or Re(z)=0}').bind({}).region.dimension).toBe('implicit');
  expect(p('{Re(z^2)=1 or abs(z)<1}').bind({}).region.dimension).toBe('area');expect(p('{z^2=1}').bind({}).region.dimension).toBe('unsupported-equality');
 });
 it('keeps TeX groups distinct from standalone regions and rejects unknown commands',()=>{
  expect(complexSource('\\frac{z+1}{\\frac{1}{z}}')).toContain('/');
  for(const s of ['{Re(z)<1,}','{Re(z)<1}extra','{Re(z)<1','{\\unknown(z)<1}','{\\operatorname{import}(z)<1}'])expect(compilePredicate(s).ok).toBe(false);
  expect(compilePredicate('z^2+1').ok).toBe(false);
 });
 it('shares generous ingress limits and keeps valid longer expressions compilable',()=>{
  const source=Array.from({length:200},()=>'(z/1000)').join('+');expect(source.length).toBeGreaterThan(500);expect(source.length).toBeLessThan(EXPRESSION_LIMITS.sourceLength);
  expect(compileMapping(source).ok).toBe(true);expect(compileMapping('z'.repeat(EXPRESSION_LIMITS.sourceLength+1)).ok).toBe(false);
 });
});

it('normalizes nested single-token TeX roots consistently in real and complex expressions',()=>{
 for(const source of ['\\sqrt\\sqrt{16}','\\frac{\\sqrt\\sqrt{16}}{1}']){expect(valueOf(evaluateReal(ok(compileReal(source)),0))).toBe(2);expect(valueOf(evaluateMapping(ok(compileMapping(source)),{re:0,im:0}))).toEqual({re:2,im:0});}
});
