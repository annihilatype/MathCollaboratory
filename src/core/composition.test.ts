import {describe,it,expect} from 'vitest';
import {ConstantNode,SymbolNode,OperatorNode,FunctionNode,complex,type MathNode,type Complex} from 'mathjs';
import {compileMapping,evaluateMapping,bindMapping} from './compile';
import {valueOf,type Validation} from './results';
import {MATH_OPERATIONS} from './operations';
import {sampleImage} from './mapping/sample';
import {parameterize} from './geometry/parameterize';
import {decodeState,initialState} from '../state/store';
import {EXPRESSION_LIMITS} from './limits';
import {syntaxCacheStats} from './syntax/ast';
import {mathAlgorithms} from './algorithms';
import {compilePredicate} from './regions/predicate';
import {prepareRegionImageTask} from './tasks';
const ok=<T>(v:Validation<T>):T=>{if(!v.ok)throw new Error(JSON.stringify(v.diagnostic));return v.value;};
const number=(n:number)=>new ConstantNode(n),fn=(name:string,a:MathNode)=>new FunctionNode(new SymbolNode(name),[a]);
const op=(symbol:'+'|'*'|'/'|'^',name:'add'|'multiply'|'divide'|'pow',a:MathNode,b:MathNode)=>new OperatorNode(symbol,name,[a,b]);
const close=(actual:{re:number;im:number},expected:Complex|number)=>{const e=typeof expected==='number'?complex(expected,0):expected,scale=Math.max(1,Math.hypot(e.re,e.im));expect(Math.hypot(actual.re-e.re,actual.im-e.im)/scale).toBeLessThan(3e-12);};
// Actual AST generation, not a string-template list. Safe argument scaling keeps
// independent mathjs reference values away from overflow and branch endpoints.
function generated(seed:number,depth:number):MathNode {
 let state=seed>>>0;const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};let node:MathNode=new SymbolNode('z');
 for(let j=0;j<depth;j++){
  const scaled=op('*','multiply',number(.1),node);
  switch(next()%8){
   case 0:node=fn('sin',scaled);break;
   case 1:node=fn('cosh',scaled);break;
   case 2:node=fn('exp',scaled);break;
   case 3:node=op('/','divide',node,op('+','add',number(1),fn('abs',new SymbolNode('z'))));break;
   case 4:node=op('+','add',fn('conj',scaled),op('*','multiply',new SymbolNode('a'),new SymbolNode('z')));break;
   case 5:node=fn('sqrt',op('+','add',number(2),scaled));break;
   case 6:node=op('^','pow',op('+','add',number(1),scaled),number(.5));break;
   default:node=op('+','add',scaled,fn('sin',new SymbolNode('z')));
  }
 }return node;
}
describe('deterministic compositional and compatibility properties',()=>{
 it.each([5,10,20,40])('agrees with an independent AST evaluator at depth %i',depth=>{
  for(const seed of [1,17,12345,0xdeadbeef]){
   const ast=generated(seed,depth),source=ast.toString(),program=ok(compileMapping({text:source,notation:'expression',role:'mapping'}));
   for(const z of [complex(-.5,.1),complex(0,0),complex(.2,-.3)])for(const a of [.01,.2])close(valueOf(evaluateMapping(program,z,{a}))!,ast.evaluate({z,a}) as Complex|number);
  }
 });
 it('every registered complex operation composes within numeric points and mappings',()=>{
  for(const operation of MATH_OPERATIONS.filter(o=>o.complex)){
   const source=`${operation.name}(sin(z/10)+1+i/10)+z^2/(z+3)`,program=ok(compileMapping(source));
   const z=complex(.3,.2),argument=complex(1+Math.sin(.03)*Math.cosh(.02),.1+Math.cos(.03)*Math.sinh(.02));
   const first=operation.complex!(argument),term=ok(bindMapping(ok(compileMapping('z^2/(z+3)')))).evaluate(z)!;
   const expected=typeof first==='number'?complex(first+term.re,term.im):complex(first.re+term.re,first.im+term.im);
   close(valueOf(evaluateMapping(program,z))!,expected);
  }
 });
 it('separates numerical work allowances from proof criteria and caches compiled structure',()=>{
  const source=generated(17,30).toString(),program=ok(compileMapping({text:source,notation:'expression',role:'mapping'})),parses=syntaxCacheStats().parses;
  expect(evaluateMapping(program,{re:.1,im:.2},{a:.1},{maxWork:4})).toMatchObject({kind:'uncertain',reason:{kind:'budget',code:'evaluation-work-budget'}});
  expect(evaluateMapping(program,{re:.1,im:.2},{a:.2},{maxWork:20000}).kind).toBe('approximate');expect(syntaxCacheStats().parses).toBe(parses);
  for(const source of ['1e-200*1e-200','exp(-1000)','(1e-200)^2'])expect(evaluateMapping(ok(compileMapping(source)),{re:0,im:0})).toMatchObject({kind:'uncertain',reason:{kind:'numeric'}});
 });
 it.each(['sqrt(z)','ln(z)','z^.5'])('does not bridge the principal cut of %s even at a very small screen scale',source=>{
  const curve=parameterize({kind:'segment',start:{re:-1,im:-.3},end:{re:-1,im:.3}})!,map=ok(bindMapping(ok(compileMapping(source)))),path=sampleImage(curve,map,[-2,2,2,-2],.01);
  expect(path.xs.some(Number.isNaN)).toBe(true);
  for(let j=1;j<path.xs.length;j++)if(Number.isFinite(path.xs[j])&&Number.isFinite(path.xs[j-1]))expect(path.ys[j]*path.ys[j-1]).toBeGreaterThanOrEqual(0);
 });
 it('migrates only ambiguous old iz parameter spelling once and preserves every saved mode',()=>{
  const state=initialState();delete state.syntaxVersion;state.parameters.iz={value:2,min:0,max:4,step:1};state.complex.expressions[0].latex='z=iz+i';state.mapping.latex='iz*z';state.mapping.enabled=true;
  const recovered=decodeState(JSON.stringify(state));expect(recovered.mapping.latex).toBe('\\mathrm{iz}*z');expect(recovered.complex.expressions[0].latex).toBe('z=\\mathrm{iz}+i');expect(recovered.parameters).toEqual(state.parameters);expect(recovered.expressions).toEqual(state.expressions);
  close(valueOf(evaluateMapping(ok(compileMapping(recovered.mapping.latex)),{re:1,im:1},{iz:2}))!,complex(2,2));expect(decodeState(JSON.stringify(recovered))).toEqual(recovered);
  state.mapping.latex='\\mathrm{iz}*z';expect(decodeState(JSON.stringify(state)).mapping.latex).toBe(state.mapping.latex);
 });
 it('round trips long accepted sources and retains invalid records without affecting healthy ones',()=>{
  const state=initialState(),source=Array(100).fill('(z/1000)').join('+');state.mapping.latex=source;state.complex.expressions[0].latex=`{Re(${source})<1}`;state.complex.expressions[1].latex='z'.repeat(EXPRESSION_LIMITS.sourceLength+1);
  const restored=decodeState(JSON.stringify(state));expect(restored).toEqual(state);expect(compileMapping(restored.mapping.latex).ok).toBe(true);expect(compilePredicate(restored.complex.expressions[0].latex).ok).toBe(true);expect(decodeState(JSON.stringify(restored))).toEqual(restored);
 });
 it('reports the full-image algorithm limitation separately from a valid universal predicate',()=>{
  const region=ok(compilePredicate('{Re(z^2)<1}')).bind({}).region,mapping=ok(bindMapping(ok(compileMapping('sin(exp(z^2))+z'))));
  expect(mathAlgorithms.regionMembership.execute({region,point:{re:0,im:0}})).toMatchObject({kind:'approximate',value:true});
  expect(mathAlgorithms.regionImage.execute({region,mapping})).toMatchObject({kind:'unsupported',reason:{code:'predicate-image-algorithm'}});
  expect(prepareRegionImageTask({schema:1,id:'valid-predicate',kind:'region-image',region,mapping:{source:{text:'z^2',notation:'expression',role:'mapping'},parameters:{}},view:[-2,2,2,-2],unit:20,budget:100,pixelSize:4})).toMatchObject({ok:false,diagnostic:{code:'predicate-image-algorithm'}});
 });
});
