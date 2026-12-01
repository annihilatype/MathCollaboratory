import {checkNumericLiterals} from '../syntax/numericLiterals';
import {compilePredicate} from '../regions/predicate';
import {MathDiagnostic} from '../diagnostics';
import type {Diagnostic} from '../diagnostics';
import { geometrySource } from '../parameters';
import { type MathNode } from 'mathjs';
import { circleOffset } from './offset';
import { setConditions,legacySetHeader } from '../regions/setNotation';
import { parseRegion } from '../regions/parse';
import type { Region, RegionTransform } from '../regions/model';
import { complexSource, evaluateComplex, evaluateComplexNode, parseComplexAst } from '../evaluation/complex';
export type {ComplexCoordinate} from '../types';
export type {ComplexGeometry} from './types';
export type {ComplexMapping} from '../mapping/types';
import type {ComplexGeometry} from './types';
export type GeometryProgram=(parameters:Readonly<Record<string,number>>)=>ComplexGeometry;
const programs=new Map<string,GeometryProgram>();
export function parseComplexGeometry(latex:string,parameters:Readonly<Record<string,number>>={}):ComplexGeometry{return prepareGeometry(latex)(parameters);}
export function prepareGeometry(latex:string):GeometryProgram {
 const cached=programs.get(latex);if(cached){programs.delete(latex);programs.set(latex,cached);return cached;}
 const program=buildGeometry(latex);programs.set(latex,program);if(programs.size>128)programs.delete(programs.keys().next().value!);return program;
}
function buildGeometry(latex:string):GeometryProgram {
 const conditions=setConditions(latex),source=complexSource(conditions??latex,conditions!==null).trim();
 checkNumericLiterals(source);
 if(!source)throw new Error('Введите комплексное число или уравнение объекта.');
 if(conditions!==null||/[<>!]/.test(source)||/\b(?:and|or|notin)\b/.test(source)){
  const root=parseComplexAst(geometrySource(latex).source),generic=compilePredicate(latex);
  if(generic&&!generic.ok)throw new MathDiagnostic(generic.diagnostic.kind,generic.diagnostic.code,generic.diagnostic.message);
  return p=>{
   const bound=generic?.ok?generic.value.bind(p):undefined;
   if(bound?.region.dimension==='unsupported-equality'&&!legacySetHeader(latex))return bound.region;
   let angular=false;root.traverse(n=>{if(n.type==='FunctionNode'&&['arg','Arg'].includes((n as MathNode&{name:string}).name))angular=true;});
   // Primary predicates use principal Arg. Legacy angular windows keep their saved convention.
   if(bound&&conditions!==null&&angular&&!legacySetHeader(latex))return bound.region;
   try{return parseRegion(root,p);}catch(e){if(bound&&conditions!==null&&bound.region.dimension!=='unsupported-equality')return bound.region;if(conditions===null&&e instanceof Error&&/разрешено только z|Допустимы сравнения/.test(e.message))throw new MathDiagnostic('syntax','region-braces','Для общей области заключите условия в фигурные скобки: {Re(z^2)<1}.');throw e;}
  };
 }
 const parts=source.split('=');if(parts.length>2)throw new Error('Ожидается одно равенство.');const left=parts[0].trim();
 if(parts.length===2&&left!=='z'){
  const rhs=parseComplexAst(parts[1]),line=/^(Re|Im|re|im)\s*\(\s*z\s*\)$/.exec(left);
  const real=(p:Readonly<Record<string,number>>)=>{const r=evaluateComplexNode(rhs,p);if(r.im!==0)throw new Error('Правая часть геометрического уравнения должна быть вещественной.');return r.re;};
  if(line)return p=>({kind:'line',axis:line[1].toLowerCase() as 're'|'im',value:real(p)});
  const node=parseComplexAst(left) as MathNode&{name:string;args:MathNode[];fn:MathNode};
  if(node.type==='FunctionNode'&&node.fn.type==='SymbolNode'&&node.name==='abs'&&node.args.length===1)return p=>{const radius=real(p);if(radius<0)throw new Error('Радиус должен быть неотрицательным.');const offset=circleOffset(node.args[0],p);return {kind:'circle',center:{re:offset.re===0?0:-offset.re,im:offset.im===0?0:-offset.im},radius};};
  throw new Error('Поддерживаются z = число, |z − (центр)| = радиус, Re(z) = число и Im(z) = число.');
 }
 const node=parseComplexAst(parts.length===2?parts[1]:source) as MathNode&{name:string;fn:MathNode;args:MathNode[]};
 if(parts.length===1&&node.type==='FunctionNode'&&node.fn.type==='SymbolNode'&&node.name==='segment'&&node.args.length===2)return p=>{const start=evaluateComplexNode(node.args[0],p),end=evaluateComplexNode(node.args[1],p);return {kind:'segment',start:{re:start.re,im:start.im},end:{re:end.re,im:end.im}};};
 let dependsOnZ=false;node.traverse(n=>{if(n.type==='SymbolNode'&&(n as MathNode&{name:string}).name==='z')dependsOnZ=true;});
 if(dependsOnZ)throw new MathDiagnostic('operation','function-editor-context','Это функция от z. Задайте её в поле w=f(z) режима «Отображение»; условие области запишите в {…}.');
 return p=>{const value=evaluateComplexNode(node,p);return {kind:'point',value:{re:value.re,im:value.im},modulus:Math.hypot(value.re,value.im),argument:value.re===0&&value.im===0?null:Math.atan2(value.im,value.re)};};
}
