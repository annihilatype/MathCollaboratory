import {readIntervalAst} from '../interval/syntax';
import {checkNumericLiterals} from '../syntax/numericLiterals';
import {complex,type MathNode} from 'mathjs';
import {buildComplexProgram,type ComplexProgram} from '../evaluation/complex';
import {valueFacts} from '../evaluation/field';
import {readDocument,type MathDocument,type ExpressionSource} from '../syntax/document';
import {MathDiagnostic,diagnosis,type Diagnostic} from '../diagnostics';
import {approximate,diagnosticOf,uncertain,type Validation,type MathResult} from '../results';
import type {RealScope,ComplexCoordinate} from '../types';
import type {ExcludedSegment} from './model';
export type PredicateTruth='inside'|'outside'|'unknown';
export interface PredicateRegion {kind:'predicate-region';source:ExpressionSource;parameters:RealScope;dimension:'area'|'implicit'|'unsupported-equality'}
export interface PredicateBoundary {index:number;cost:number;strict:boolean;equality:boolean;value:(z:ComplexCoordinate)=>number|null}
export interface BoundPredicate {
 region:PredicateRegion;cost:number;boundaries:readonly PredicateBoundary[];excludedSegments:readonly ExcludedSegment[];excludedPoints:readonly ComplexCoordinate[];
 test:(z:ComplexCoordinate,overrideEquality?:number,issues?:Diagnostic[])=>PredicateTruth;
}
export interface PredicateProgram {document:MathDocument;bind:(parameters:RealScope)=>BoundPredicate}
type Node=MathNode&{content:MathNode;args:MathNode[];params:MathNode[];conditionals:string[];op:string;name:string;fn:MathNode};
type Test=(z:ComplexCoordinate,override:number|undefined,issues?:Diagnostic[])=>PredicateTruth;
const programs=new WeakMap<MathDocument,PredicateProgram>();
const unwrap=(n:MathNode):Node=>n.type==='ParenthesisNode'?unwrap((n as Node).content):n as Node;
const operators:Record<string,string>={smaller:'<',smallerEq:'<=',larger:'>',largerEq:'>=',equal:'==',unequal:'!='};
const error=(code:string,message:string)=>new MathDiagnostic('operation',code,message);
function combine(a:Test,b:Test,op:'and'|'or'):Test{return (z,o,d)=>{const A=a(z,o,d);if(op==='and'&&A==='outside'||op==='or'&&A==='inside')return A;const B=b(z,o,d);return op==='and'?(B==='outside'?'outside':A==='inside'&&B==='inside'?'inside':'unknown'):(B==='inside'?'inside':A==='outside'&&B==='outside'?'outside':'unknown');};}
export function compilePredicate(source:string|ExpressionSource):Validation<PredicateProgram>{
 if(typeof source!=='string'&&source?.role!=='geometry')return {ok:false,diagnostic:diagnosis('syntax','predicate-role','Ожидается выражение области типа geometry.')};
 const read=readDocument(typeof source==='string'?{text:source,notation:'latex',role:'geometry'}:source);if(!read.ok)return read;const document=read.value,old=programs.get(document);if(old)return {ok:true,value:old};
 try{
  // Compile numeric operands now; parameter-dependent realness is checked at binding.
  checkNumericLiterals(document.normalized);
  let exact:ReturnType<typeof readIntervalAst>|undefined;try{exact=readIntervalAst(document);}catch{/* Optional interval precision must not disable numerical predicates. */}
  const correspondence=new Map<MathNode,MathNode>();
  function correlate(a:MathNode,b:MathNode){a=unwrap(a);b=unwrap(b);correspondence.set(a,b);const A:MathNode[]=[],B:MathNode[]=[];a.forEach(n=>A.push(n));b.forEach(n=>B.push(n));A.forEach((v,i)=>{if(B[i])correlate(v,B[i]);});}
  if(exact)correlate(document.ast,exact.root);
  const scalars=new Map<MathNode,ComplexProgram>();
  const scalar=(n:MathNode)=>{const old=scalars.get(n);if(old)return old;const p=buildComplexProgram(n,true);scalars.set(n,p);return p;};
  function validate(root:MathNode):void{
   const n=unwrap(root);
   if(n.type==='OperatorNode'&&['and','or'].includes(n.op)&&n.args.length===2){n.args.forEach(validate);return;}
   if(n.type==='RelationalNode'){if(n.conditionals.some(op=>!['smaller','smallerEq','larger','largerEq'].includes(op)))throw error('ambiguous-comparison-chain','Разделите равенства и неравенства через and или запятую.');n.params.forEach(scalar);return;}
   if(n.type==='OperatorNode'&&['<','<=','>','>=','==','!='].includes(n.op)&&n.args.length===2){n.args.forEach(scalar);return;}
   if(n.type==='FunctionNode'&&n.name==='excludeSegment'&&n.args.length===3){n.args.slice(1).forEach(scalar);return;}
   throw error('expected-predicate','В области требуется логическое условие, например {Re(z)<1, abs(z)>2}.');
  }validate(document.ast);
  const program:PredicateProgram={document,bind:(parameters)=>{
   if(!parameters||typeof parameters!=='object'||Array.isArray(parameters))throw error('invalid-parameters','Ожидается словарь конечных вещественных параметров.');
   for(const name of document.parameters)if(!Object.hasOwn(parameters,name)||!Number.isFinite(parameters[name]))throw error('missing-parameters',`Создайте конечный вещественный параметр ${name}.`);
   const p=Object.freeze(Object.fromEntries(document.parameters.map(n=>[n,parameters[n]]))),boundaries:PredicateBoundary[]=[],excludedSegments:ExcludedSegment[]=[],excludedPoints:ComplexCoordinate[]=[];let equalityCount=0,complexEquality=false;
   function comparison(left:MathNode,right:MathNode,op:string):Test {
    const a=scalar(left),b=scalar(right),real=valueFacts(correspondence.get(unwrap(left))??left,p,exact?.literals,exact?.texts).field==='real'&&valueFacts(correspondence.get(unwrap(right))??right,p,exact?.literals,exact?.texts).field==='real',equality=op==='==';
    if(!['==','!='].includes(op)&&!real)throw error('complex-order','Сравнения <, >, ≤, ≥ определены только для вещественных значений. Используйте Re(…), Im(…) или abs(…).');
    if(op==='!='){const constant=unwrap(left).type==='SymbolNode'&&unwrap(left).name==='z'?right:unwrap(right).type==='SymbolNode'&&unwrap(right).name==='z'?left:null;if(constant){let variable=false;constant.traverse(n=>{if(n.type==='SymbolNode'&&(n as Node).name==='z')variable=true;});if(!variable){const value=scalar(constant)(undefined,p);excludedPoints.push({re:value.re,im:value.im});}}}
    const index=boundaries.length,values=(z:ComplexCoordinate)=>{const point=complex(z.re,z.im),A=a(point,p),B=b(point,p);if(!['==','!='].includes(op)&&(A.im!==0||B.im!==0))throw error('non-real-comparison','Значение сравнения оказалось комплексным; возможна потеря точности или выход из вещественной области определения.');return [A,B];};
    if(equality){equalityCount++;complexEquality ||= !real;}
    let cost=0;left.traverse(()=>cost++);right.traverse(()=>cost++);
    if(real)boundaries.push({index,cost,strict:['<','>','!='].includes(op),equality,value:z=>{try{const [A,B]=values(z),v=A.re-B.re;return Number.isFinite(v)?v:null;}catch{return null;}}});
    return (z,override,issues)=>{
     if(equality&&override===-1)return 'outside';
     if(override===index&&real)return 'inside';
     try{const [A,B]=values(z),same=A.re===B.re&&A.im===B.im,yes=op==='=='?same:op==='!='?!same:op==='<'?A.re<B.re:op==='<='?A.re<=B.re:op==='>'?A.re>B.re:A.re>=B.re;return yes?'inside':'outside';}
     catch(e){issues?.push(diagnosticOf(e,'numeric'));return 'unknown';}
    };
   }
   function build(root:MathNode):Test {
    const n=unwrap(root);
    if(n.type==='OperatorNode'&&['and','or'].includes(n.op))return combine(build(n.args[0]),build(n.args[1]),n.op as 'and'|'or');
    if(n.type==='RelationalNode'){
     const tests=n.conditionals.map((op,i)=>comparison(n.params[i],n.params[i+1],operators[op]));return tests.reduce((a,b)=>combine(a,b,'and'));
    }
    if(n.type==='FunctionNode'&&n.name==='excludeSegment'){
     if(unwrap(n.args[0]).name!=='z')throw error('segment-variable','Исключение отрезка задаётся для z.');
     const A=scalar(n.args[1])(undefined,p),B=scalar(n.args[2])(undefined,p),segment={start:{re:A.re,im:A.im},end:{re:B.re,im:B.im}};excludedSegments.push(segment);
     return z=>{const dx=B.re-A.re,dy=B.im-A.im,x=z.re-A.re,y=z.im-A.im,norm=dx*dx+dy*dy;if(norm===0)return x===0&&y===0?'outside':'inside';const cross=dx*y-dy*x,t=(x*dx+y*dy)/norm;if(!Number.isFinite(cross)||!Number.isFinite(t))return 'unknown';return cross===0&&t>=0&&t<=1?'outside':'inside';};
    }
    return comparison(n.args[0],n.args[1],n.op);
   }
   const test=build(document.ast);
   function dimensionOf(root:MathNode):PredicateRegion['dimension']{const n=unwrap(root);if(n.type==='OperatorNode'&&['and','or'].includes(n.op)){const a=dimensionOf(n.args[0]),b=dimensionOf(n.args[1]);if(a==='unsupported-equality'||b==='unsupported-equality')return 'unsupported-equality';return n.op==='or'?(a==='area'||b==='area'?'area':'implicit'):a==='implicit'&&b==='implicit'?'unsupported-equality':a==='implicit'||b==='implicit'?'implicit':'area';}return n.type==='OperatorNode'&&n.op==='=='?'implicit':'area';}
   const dimension=complexEquality?'unsupported-equality':equalityCount?dimensionOf(document.ast):'area';
   return {region:{kind:'predicate-region',source:{...document.source},parameters:p,dimension},cost:document.cost,boundaries,excludedSegments,excludedPoints,test};
  }};Object.freeze(program);programs.set(document,program);return {ok:true,value:program};
 }catch(e){return {ok:false,diagnostic:diagnosticOf(e,'syntax')};}
}
export function predicateMembership(program:PredicateProgram,z:ComplexCoordinate,parameters:RealScope={}):MathResult<PredicateTruth>{
 try{if(!z||![z.re,z.im].every(Number.isFinite))throw new Error('Координаты должны быть конечными.');const issues:Diagnostic[]=[],value=program.bind(parameters).test(z,undefined,issues);return value==='unknown'?uncertain(issues[0]??diagnosis('uncertain','predicate-undefined','Условие не определено в этой точке.'),value):approximate(value);}
 catch(e){const reason=diagnosticOf(e,'domain');return {kind:'input-error',reason,diagnostics:[reason]};}
}
