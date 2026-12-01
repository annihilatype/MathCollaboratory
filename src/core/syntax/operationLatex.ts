import {OPERATION_NAMES,canonicalName} from '../operations';
import {EXPRESSION_LIMITS,complexityError} from '../limits';
const aliases:Record<string,string>={real:'Re',imag:'Im',imaginaryI:'i',exponentialE:'e'};
const registered=(n:string)=>OPERATION_NAMES.has(n)||['e','i','pi'].includes(n);
/** Decode only a single registered name, even inside nested MathLive wrappers. */
export function normalizeOperationLatex(source:string,identifier?:(name:string)=>string):string {
 function name(text:string,depth=0):string|null {
  if(depth>EXPRESSION_LIMITS.delimiters)throw complexityError();text=text.trim();
  const direct=/^\\?([A-Za-z][A-Za-z0-9_]*)$/.exec(text);
  if(direct)return aliases[direct[1]]??canonicalName(direct[1]);
  const wrapper=/^\\(?:operatorname|mathrm|mathop|mathit|mathbf|mathsf)\s*\{([\s\S]*)\}$/.exec(text);
  return wrapper?name(wrapper[1],depth+1):null;
 }
 let result='',last=0;const commands=/\\(operatorname|mathrm|mathop|mathit|mathbf|mathsf)\s*\{/g;let match:RegExpExecArray|null;
 while((match=commands.exec(source))){
  let end=commands.lastIndex,depth=1;
  for(;end<source.length&&depth;end++){if(source[end]==='{')depth++;if(source[end]==='}')depth--;if(depth>EXPRESSION_LIMITS.delimiters)throw complexityError();}
  if(depth)throw new Error('Не закрыта группа имени функции.');
  const raw=source.slice(commands.lastIndex,end-1),n=name(raw),replacement=n&&registered(n)?n:n&&identifier&&!['operatorname','mathop'].includes(match[1])&&/^[A-Za-z][A-Za-z0-9_]{0,15}$/.test(n)?identifier(n):null;
  result+=source.slice(last,match.index)+(replacement??source.slice(match.index,end));last=end;commands.lastIndex=end;
 }
 return (result+source.slice(last)).replace(/\\(arcsin|arccos|arctan)(?![a-zA-Z])/g,(_m,n:string)=>`\\${canonicalName(n)}`);
}
