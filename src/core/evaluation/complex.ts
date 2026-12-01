import {checkNumericLiterals} from '../syntax/numericLiterals';
import {EXPRESSION_LIMITS,complexityError} from '../limits';
import {MathDiagnostic} from '../diagnostics';
import {COMPLEX_FUNCTIONS, canonicalName} from '../operations';
import { complex, add, subtract, multiply, divide, exp, pow, type Complex, type MathNode } from 'mathjs';

import {complexSource} from '../syntax/complexLatex';
import {parseComplexAst,isEuler} from '../syntax/ast';
import type {RealScope} from '../types';
export {complexSource} from '../syntax/complexLatex';
export {parseComplexAst} from '../syntax/ast';
export function evaluateComplex(source: string,parameters:Readonly<Record<string,number>>={}): Complex { checkNumericLiterals(source);return evaluateComplexNode(parseComplexAst(source),parameters); }
export function evaluateComplexNode(root: MathNode,parameters:Readonly<Record<string,number>>={}): Complex { return buildComplexEvaluator(root,false,parameters)(); }

// Build only our allowlisted closures from the mathjs AST. This is not
// MathNode.compile/evaluate: no dynamic code, scopes, assignments or accessors.
export interface NumericalEvaluationOptions {maxWork:number}
export const DEFAULT_NUMERICAL_EVALUATION:Readonly<NumericalEvaluationOptions>=Object.freeze({maxWork:20000});
export type ComplexProgram=(z:Complex|undefined,parameters:RealScope,options?:NumericalEvaluationOptions)=>Complex;
interface Work {used:number;limit:number}
function charge(work:Work){if(++work.used>work.limit)throw new MathDiagnostic('budget','evaluation-work-budget',`Превышен бюджет ${work.limit} операций одного численного вычисления.`);}
const parameterValues=new WeakMap<RealScope,Map<string,{number:number;value:Complex}>>();
function parameterValue(p:RealScope,name:string):Complex {
 if(!Object.hasOwn(p,name))throw new Error(`Не задан параметр ${name}.`);const number=p[name];if(!Number.isFinite(number))throw new Error(`Параметр ${name} должен быть конечным вещественным числом.`);
 const values=parameterValues.get(p)??new Map<string,{number:number;value:Complex}>(),old=values.get(name);if(old?.number===number)return old.value;
 const value=Object.freeze(complex(number,0));values.set(name,{number,value});parameterValues.set(p,values);return value;
}
const programs=new WeakMap<MathNode,Map<boolean,ComplexProgram>>();
export function buildComplexEvaluator(root:MathNode,mapping=false,parameters:RealScope={}):(z?:Complex)=>Complex {
  const run=buildComplexProgram(root,mapping);
  // Keep the legacy eager missing-parameter error; public compile/bind is separate.
  root.traverse((node,_path,parent)=>{const n=node as MathNode&{name:string},p=parent as MathNode&{fn:MathNode};
    if(node.type!=='SymbolNode'||(p?.type==='FunctionNode'&&p.fn===node)||['pi','e','i',...(mapping?['z']:[])].includes(n.name))return;
    if(!Object.hasOwn(parameters,n.name))throw new Error('Недопустимое выражение. Не задан параметр '+n.name+'.');
    if(!Number.isFinite(parameters[n.name]))throw new Error(`Параметр ${n.name} должен быть конечным вещественным числом.`);
  });
  // Internal cached constants are immutable; preserve mutable legacy return values.
  return z=>{const value=run(z,parameters);return Object.isFrozen(value)?complex(value.re,value.im):value;};
}
export function buildComplexProgram(root:MathNode,mapping=false):ComplexProgram {
  const cached=programs.get(root)?.get(mapping);if(cached)return cached;
  let count = 0;
  type Evaluate = (z:Complex|undefined,p:RealScope,work:Work)=>Complex;
  const finite = (z: Complex): Complex => {
    if (!Number.isFinite(z.re) || !Number.isFinite(z.im)) throw new MathDiagnostic('numeric','complex-overflow','Результат не определён или слишком велик для float64.');
    return z;
  };
  const product=(a:Complex,b:Complex)=>{const v=finite(multiply(a,b) as Complex);if(v.re===0&&v.im===0&&(a.re!==0||a.im!==0)&&(b.re!==0||b.im!==0))throw new MathDiagnostic('numeric','complex-underflow','Произведение округлилось до нуля: недостаточная точность float64.');return v;};
  function build(node:MathNode):Evaluate {
    if (++count > EXPRESSION_LIMITS.astNodes) throw complexityError();
    const evaluate=buildNode(node);return (z,p,work)=>{charge(work);return evaluate(z,p,work);};
  }
  function buildNode(node: MathNode): Evaluate {
    const n = node as MathNode & { value: number; name: string; content: MathNode; args: MathNode[]; op: string; fn: MathNode };
    if (node.type === 'ConstantNode' && typeof n.value === 'number') { const value=Object.freeze(finite(complex(n.value,0))); return ()=>value; }
    if (node.type === 'SymbolNode') {
      if(n.name==='pi')return ()=>complex(Math.PI,0);
      if(n.name==='e')return ()=>complex(Math.E,0);
      if(n.name==='i')return ()=>complex(0,1);
      if(mapping&&n.name==='z')return (z,p,work)=>{if(!z)throw new Error('Не задано z.');return z;};
      if(!['z','w','i','pi','e'].includes(n.name))return (_z,p)=>parameterValue(p,n.name);
    }
    if (node.type === 'ParenthesisNode') return build(n.content);
    if (node.type === 'OperatorNode' && ['+', '-', '*', '/', '^'].includes(n.op) && n.args.length <= 2) {
      const a = build(n.args[0]);
      if (n.args.length === 1 && ['+', '-'].includes(n.op)) return (z,p,work)=>{const v=a(z,p,work);return n.op==='-'?complex(-v.re,-v.im):v;};
      if (n.args.length !== 2) throw new Error('Оператор не поддерживается.');
      const b = build(n.args[1]);
      return (z,p,work)=>{
        const u=a(z,p,work),v=b(z,p,work);
        if(n.op==='/' && v.re===0 && v.im===0)throw new MathDiagnostic('domain','zero-denominator','Деление на ноль в исходном выражении.');
        if(n.op==='^'){
          if(isEuler(n.args[0])){const result=finite(exp(v) as Complex);if(result.re===0&&result.im===0)throw new MathDiagnostic('numeric','complex-underflow','Экспонента округлилась до нуля: недостаточная точность float64.');return result;}
          if(u.re===0 && u.im===0){if(v.re>0)return complex(0,0);throw new MathDiagnostic('domain','undefined-zero-power','Степень нуля не определена при Re показателя ≤ 0.');}
          if(v.im!==0 || !Number.isInteger(v.re)){const value=pow(complex(u.re===0?0:u.re,u.im===0?0:u.im),v);const result=finite(typeof value==='number'?complex(value,0):value as Complex);if(result.re===0&&result.im===0)throw new MathDiagnostic('numeric','complex-underflow','Степень ненулевого числа округлилась до нуля.');return result;}
          // Integer powers avoid polar-form roundoff such as (1+i)^2
          // acquiring a spurious real part. All arithmetic stays in mathjs.
          let power=Math.abs(v.re),base=v.re<0?finite(divide(complex(1,0),u) as Complex):u,result=complex(1,0);
          if(base.re===0&&base.im===0)throw new MathDiagnostic('numeric','complex-underflow','Обратное ненулевое число округлилось до нуля.');
          while(power>0){charge(work);if(power%2)result=product(result,base);power=Math.floor(power/2);if(power)base=product(base,base);}
          return result;
        }
        const result=finite((n.op==='+'?add(u,v):n.op==='-'?subtract(u,v):n.op==='*'?multiply(u,v):divide(u,v)) as Complex);
        if(['*','/'].includes(n.op)&&result.re===0&&result.im===0&&(u.re!==0||u.im!==0)&&(v.re!==0||v.im!==0))throw new MathDiagnostic('numeric','complex-underflow','Ненулевой результат округлился до нуля: недостаточная точность float64.');return result;
      };
    }
    if (node.type === 'FunctionNode' && n.fn.type === 'SymbolNode' && n.args.length === 1) {
      const name=canonicalName(n.name),fn=COMPLEX_FUNCTIONS[name];
      if(!fn)throw new Error(`Операция ${name} не поддерживается для комплексных чисел.`);
      const a=build(n.args[0]);return (z,p,work)=>{const u=a(z,p,work),v=fn(complex(u.re===0?0:u.re,u.im===0?0:u.im));const result=finite(typeof v==='number'?complex(v,0):v);if(name==='exp'&&result.re===0&&result.im===0)throw new MathDiagnostic('numeric','complex-underflow','Экспонента округлилась до нуля: недостаточная точность float64.');return result;};
    }
    throw new Error('Недопустимое выражение. Ожидается числовое выражение из зарегистрированных операций. Условия области запишите в {…}.');
  }
  const evaluate=build(root),run:ComplexProgram=(z,p,options=DEFAULT_NUMERICAL_EVALUATION)=>{if(!Number.isInteger(options.maxWork)||options.maxWork<1||options.maxWork>1000000)throw new MathDiagnostic('syntax','invalid-evaluation-budget','Бюджет одного вычисления должен быть целым от 1 до 1000000.');return evaluate(z,p,{used:0,limit:options.maxWork});},modes=programs.get(root)??new Map<boolean,ComplexProgram>();modes.set(mapping,run);programs.set(root,modes);return run;
}

export {isEuler} from '../syntax/ast';
