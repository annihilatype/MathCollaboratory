import {complex,type MathNode} from 'mathjs';
import {buildComplexProgram,type ComplexProgram} from '../evaluation/complex';
import {canonicalName} from '../operations';
import type {RealScope,ComplexCoordinate} from '../types';
type N=MathNode&{name:string;op:string;args:MathNode[]};
/** Conservative numerical jump guard. Not a proof that a sampled curve is continuous. */
export function branchContinuity(root:MathNode,parameters:RealScope):((a:ComplexCoordinate,b:ComplexCoordinate)=>boolean)|undefined {
 const guards:{program:ComplexProgram;cut:'negative-real'|'exterior-real'|'exterior-imaginary'}[]=[];
 root.traverse(node=>{
  const n=node as N;if(node.type==='FunctionNode'){
   const name=canonicalName(n.name),cut=['sqrt','ln','log','arg'].includes(name)?'negative-real':['asin','acos'].includes(name)?'exterior-real':name==='atan'?'exterior-imaginary':null;
   if(cut)guards.push({program:buildComplexProgram(n.args[0],true),cut});
  }
  if(node.type==='OperatorNode'&&n.op==='^'){
   let integer=false;try{const p=buildComplexProgram(n.args[1],true)(undefined,parameters);integer=p.im===0&&Number.isInteger(p.re);}catch{/* variable exponent */}
   if(!integer)guards.push({program:buildComplexProgram(n.args[0],true),cut:'negative-real'});
  }
 });
 if(!guards.length)return undefined;
 return (a,b)=>{try{return guards.every(({program,cut})=>{
  const A=program(complex(a.re,a.im),parameters),B=program(complex(b.re,b.im),parameters);
  if((A.re===0&&A.im===0)||(B.re===0&&B.im===0))return true;
  if(cut==='negative-real')return !((A.im<0)!==(B.im<0)&&Math.min(A.re,B.re)<=0);
  if(cut==='exterior-real')return !((A.im<0)!==(B.im<0)&&(Math.min(A.re,B.re)<=-1||Math.max(A.re,B.re)>=1));
  return !((A.re<0)!==(B.re<0)&&(Math.min(A.im,B.im)<=-1||Math.max(A.im,B.im)>=1));
 });}catch{return false;}};
}
