import {EXPRESSION_LIMITS,complexityError} from '../limits';
import {parse,type MathNode} from 'mathjs';
// Bounded immutable syntax cache. Parameter values never participate in its key.
const cache=new Map<string,MathNode>();let parses=0;
export function parseAst(source:string):MathNode {
 if(source.length>EXPRESSION_LIMITS.normalizedLength)throw complexityError();
 let nesting=0;for(const c of source){if('([{'.includes(c)&&++nesting>EXPRESSION_LIMITS.delimiters)throw complexityError();if(')]}'.includes(c))nesting--;}
 const cached=cache.get(source);if(cached){cache.delete(source);cache.set(source,cached);return cached;}
 let root:MathNode;try{root=parse(source);}catch(error){if(error instanceof RangeError)throw complexityError();throw error;}let nodes=0;
 const queue:{node:MathNode;depth:number}[]=[{node:root,depth:0}];
 while(queue.length){const {node,depth}=queue.pop()!;if(++nodes>EXPRESSION_LIMITS.astNodes||depth>EXPRESSION_LIMITS.depth)throw complexityError();node.forEach(child=>queue.push({node:child,depth:depth+1}));for(const value of Object.values(node))if(Array.isArray(value))Object.freeze(value);Object.freeze(node);}
 parses++;cache.set(source,root);if(cache.size>256)cache.delete(cache.keys().next().value!);return root;
}
export function parseComplexAst(source:string):MathNode {
 let open=false;source=source.replace(/\|/g,()=>{open=!open;return open?'abs(':')';});
 if(open)throw new Error('Не закрыт знак модуля.');
 try{return parseAst(source);}catch(e){if((e as Error).message.includes('сложное'))throw e;throw new Error('Проверьте скобки и операторы комплексного выражения.');}
}
export function syntaxCacheStats(){return {parses,size:cache.size,capacity:256};}

export function isEuler(node:MathNode):boolean {if(node.type==='ParenthesisNode')return isEuler((node as MathNode&{content:MathNode}).content);return node.type==='SymbolNode'&&(node as MathNode&{name:string}).name==='e';}

/** mathjs traverse reports child-local paths; semantic references need full paths. */
export function walkAst(root:MathNode,visit:(node:MathNode,path:string)=>void):void {
 function walk(node:MathNode,path:string){visit(node,path);node.forEach((child,key)=>walk(child,path?path+'.'+key:key));}walk(root,'');
}
