/** JSON-safe data only: no AST instances, closures, NaN/Infinity or cycles. */
export function isSerializable(value:unknown):boolean {
 const seen=new Set<object>();let size=0;
 function visit(v:unknown,depth:number):boolean {
  if(++size>12000||depth>40)return false;
  if(v===null||typeof v==='string'||typeof v==='boolean')return true;
  if(typeof v==='number')return Number.isFinite(v);
  if(typeof v!=='object'||seen.has(v))return false;
  if(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)return false;
  seen.add(v);const valid=Object.values(v).every(x=>visit(x,depth+1));seen.delete(v);return valid;
 }return visit(value,0);
}
