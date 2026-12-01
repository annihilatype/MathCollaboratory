import {MathDiagnostic} from '../diagnostics';
/** Float64 evaluation must not silently replace a nonzero tiny literal with zero.
 * Verified algorithms instead use interval/syntax and exact decimal coefficients. */
export function checkNumericLiterals(source:string):void {
 let i=0;
 while(i<source.length){const rest=source.slice(i),identifier=/^[A-Za-z_][A-Za-z0-9_]*/.exec(rest),number=/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
  if(identifier)i+=identifier[0].length;
  else if(number){const value=Number(number[0]);if(!Number.isFinite(value)||value===0&&/[1-9]/.test(number[0].split(/[eE]/)[0]))throw new MathDiagnostic('numeric','literal-precision',`Число ${number[0]} нельзя представить ненулевым конечным float64. Проверяемый интервальный API сохраняет точные литералы.`);i+=number[0].length;}
  else i++;
 }
}
