import {it,expect} from 'vitest';
import * as C from './complex';
import * as R from './real';
// Independent Gaussian-integer arithmetic: do not compare an enclosure merely
// against another binary64 evaluation of the same expression.
function gaussianPower(re:bigint,im:bigint,n:number){let a=1n,b=0n;for(let j=0;j<n;j++){const next=a*re-b*im;b=a*im+b*re;a=next;}return [a,b];}
function compareBound(bound:number,n:bigint,d:bigint){const q=R.dyadic(bound),lhs=q.e>=0?q.n*(1n<<BigInt(q.e))*d:q.n*d,rhs=q.e>=0?n:n*(1n<<BigInt(-q.e));return lhs<rhs?-1:lhs>rhs?1:0;}
it('correlated complex squares and repeated squares enclose exact Gaussian rational powers across zero',()=>{
 for(const [x0,x1,y0,y1] of [[-2,3,-4,1],[-1,1,-1,1],[0,2,1,3],[-5,-2,-3,-1]])for(const power of [2,3,4,8]){
  const box=C.rectangle(R.interval(x0/8,x1/8),R.interval(y0/8,y1/8)),enclosure=C.integerPower(box,power),denominator=8n**BigInt(power);
  for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){
   const exact=gaussianPower(BigInt(x),BigInt(y),power);
   for(const [axis,n] of [[enclosure.re,exact[0]],[enclosure.im,exact[1]]] as const){expect(compareBound(axis.lower,n,denominator)).toBeLessThanOrEqual(0);expect(compareBound(axis.upper,n,denominator)).toBeGreaterThanOrEqual(0);}
  }
 }
 const squared=C.integerPower(C.rectangle(R.interval(-1,1),R.interval(2,3)),2);expect(squared.re.upper).toBeLessThan(0);expect(squared.re.lower).toBeLessThanOrEqual(-9);
});
