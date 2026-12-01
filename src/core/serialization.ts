/** JSON-safe data only: no AST instances, closures, NaN/Infinity or cycles. */
export interface SerializationBudget {maxEntries:number;maxDepth:number}
// Small requests keep their old allowance. A bounded tiling response can contain
// many more scalar entries than its request; callers may validate that separately.
export const DEFAULT_SERIALIZATION_BUDGET:Readonly<SerializationBudget>=Object.freeze({maxEntries:12000,maxDepth:40});
export function isSerializable(value:unknown,budget:SerializationBudget=DEFAULT_SERIALIZATION_BUDGET):boolean {
 if(!Number.isInteger(budget.maxEntries)||budget.maxEntries<1||budget.maxEntries>1000000||!Number.isInteger(budget.maxDepth)||budget.maxDepth<1||budget.maxDepth>128)return false;
 const seen=new Set<object>();let size=0;
 function visit(v:unknown,depth:number):boolean {
  if(++size>budget.maxEntries||depth>budget.maxDepth)return false;
  if(v===null||typeof v==='string'||typeof v==='boolean')return true;
  if(typeof v==='number')return Number.isFinite(v);
  if(typeof v!=='object'||seen.has(v))return false;
  if(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)return false;
  seen.add(v);const valid=Object.values(v).every(x=>visit(x,depth+1));seen.delete(v);return valid;
 }return visit(value,0);
}
