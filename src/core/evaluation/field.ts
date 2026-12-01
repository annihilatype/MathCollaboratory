import * as Q from '../roots/exact';
import type {MathNode} from 'mathjs';
import {MATH_OPERATIONS,canonicalName} from '../operations';
import type {RealScope} from '../types';
import * as R from '../interval/real';
import * as C from '../interval/complex';
export interface ValueFacts {field:'real'|'complex';range:R.Interval;constant?:C.ComplexInterval}
type Node=MathNode&{content:MathNode;args:MathNode[];op:string;name:string;value:number};
const real=(range=R.whole(),constant?:C.ComplexInterval):ValueFacts=>({field:'real',range,...(constant?{constant}:{})});
const nonreal=(constant?:C.ComplexInterval):ValueFacts=>({field:'complex',range:R.whole(),...(constant?{constant}:{})});
const unwrap=(n:MathNode):Node=>n.type==='ParenthesisNode'?unwrap((n as Node).content):n as Node;
/** Semantic field/range facts, never numerical probes or a result certificate. */
export function valueFacts(root:MathNode,parameters:RealScope={},literals:ReadonlyMap<string,R.Interval>=new Map(),texts:ReadonlyMap<string,string>=new Map()):ValueFacts {
 const memo=new Map<MathNode,ValueFacts>();
 const literalKey=(text:string)=>{const [mantissa,e='0']=text.toLowerCase().split('e'),parts=mantissa.split('.'),all=(parts.join('').replace(/^0+/,''));if(!all)return '0';const digits=all.replace(/0+$/,'');return digits+'e'+(Number(e)-(parts[1]?.length??0)+all.length-digits.length);};
 const key=(n:MathNode)=>n.toString().replace(/__interval_literal_\d+/g,t=>texts.has(t)?'literal('+literalKey(texts.get(t)!)+')':t);
 const same=(a:MathNode,b:MathNode)=>key(a)===key(b);
 const constant=(z:C.ComplexInterval):ValueFacts=>R.singleton(z.im,0)?real(z.re,z):nonreal(z);
 function visit(root:MathNode):ValueFacts {
  const old=memo.get(root);if(old)return old;const n=unwrap(root);let result=nonreal();
  if(n.type==='OperatorNode'&&!Q.hasZ(n))try{const exact=Q.scalar(n,{root:n,literals,texts},parameters);result=constant(Q.enclose(exact));memo.set(root,result);return result;}catch{/* A semantic type fact may stay conservative without exact coefficient support. */}
  if(n.type==='ConstantNode')result=real(); // Without retained decimal text, never infer a precise range from a rounded literal.
  else if(n.type==='SymbolNode'){
   if(literals.has(n.name))result=constant(C.rectangle(literals.get(n.name)!));
   else if(n.name==='i')result=constant(C.point(0,1));
   else if(n.name==='pi'||n.name==='e')result=real(R.interval(0,Infinity));
   else if(n.name!=='z'&&Object.hasOwn(parameters,n.name))result=constant(C.point(parameters[n.name]));
  }else if(n.type==='FunctionNode'){
   const operation=MATH_OPERATIONS.find(o=>o.name===canonicalName(n.name)),a=visit(n.args[0]);
   if(operation?.output==='real'||operation?.output==='same-field'&&a.field==='real'||operation?.output==='branch'&&a.field==='real'&&(operation.realDomain==='unit'?a.range.lower>=-1&&a.range.upper<=1:a.range.lower>=0))result=real(operation?.realRange?R.interval(...operation.realRange):R.whole());
  }else if(n.type==='OperatorNode'){
   const a=visit(n.args[0]),b=n.args[1]?visit(n.args[1]):undefined;
   if(!b){if(a.constant)result=constant(n.op==='-'?C.negate(a.constant):a.constant);else if(a.field==='real')result=real(n.op==='-'?R.negate(a.range):a.range);}
   else {
    const A=unwrap(n.args[0]),B=unwrap(n.args[1]);
    const conjugates=A.type==='FunctionNode'&&canonicalName(A.name)==='conj'&&same(A.args[0],B)||B.type==='FunctionNode'&&canonicalName(B.name)==='conj'&&same(B.args[0],A);
    let exponent:number|undefined;if(b.constant&&R.singleton(b.constant.im,0)&&b.constant.re.lower===b.constant.re.upper)exponent=b.constant.re.lower;
    if(conjugates&&['+','*'].includes(n.op))result=real(n.op==='*'?R.interval(0,Infinity):R.whole());
    else if(same(A,B)&&['-','/'].includes(n.op))result=real(R.interval(n.op==='-'?0:1));
    else if(n.op==='^'){
     if(exponent===0)result=real(R.interval(1));
     else if(a.field==='real'&&b.field==='real'&&(exponent!==undefined&&Number.isInteger(exponent)||a.range.lower>=0)){
      try{result=real(exponent!==undefined&&Number.isSafeInteger(exponent)&&Math.abs(exponent)<=1024?R.integerPower(a.range,exponent):a.range.lower>=0?R.interval(0,Infinity):R.whole());}catch{result=real();}
     }
    }else if(a.field==='real'&&b.field==='real'){
     try{result=real(n.op==='+'?R.add(a.range,b.range):n.op==='-'?R.subtract(a.range,b.range):n.op==='*'?R.multiply(a.range,b.range):R.divide(a.range,b.range));}catch{result=real();}
    }
    if(a.constant&&b.constant)try{result=constant(n.op==='+'?C.add(a.constant,b.constant):n.op==='-'?C.subtract(a.constant,b.constant):n.op==='*'?C.multiply(a.constant,b.constant):n.op==='/'?C.divide(a.constant,b.constant):exponent!==undefined&&Number.isInteger(exponent)?C.integerPower(a.constant,exponent):(()=>{throw new Error();})());}catch{/* Preserve the conservative field fact when no constant enclosure is available. */}
   }
  }
  memo.set(root,result);return result;
 }return visit(root);
}
