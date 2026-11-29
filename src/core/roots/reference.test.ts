import {it,expect,describe} from 'vitest';
import * as R from '../interval/real';
import * as C from '../interval/complex';
import {compileHolomorphic,encloseHolomorphic} from './holomorphic';
import {valueOf} from '../results';
import {inspectRootBox} from './krawczyk';
// Independent rational oracle: JS exact binary string, no implementation dyadic,
// scalar folding, derivative builder or floating mathjs evaluation.
type Q={n:bigint;d:bigint};type Z={re:Q;im:Q};
function q(x:number):Q {const [a,b='']=Math.abs(x).toString(2).split('.');return {n:BigInt('0b'+a+b)*(x<0?-1n:1n),d:1n<<BigInt(b.length)};}
const add=(a:Q,b:Q):Q=>({n:a.n*b.d+b.n*a.d,d:a.d*b.d});
const neg=(a:Q):Q=>({n:-a.n,d:a.d});
const sub=(a:Q,b:Q)=>add(a,neg(b));
const mul=(a:Q,b:Q):Q=>({n:a.n*b.n,d:a.d*b.d});
const div=(a:Q,b:Q):Q=>({n:a.n*b.d*(b.n<0n?-1n:1n),d:a.d*(b.n<0n?-b.n:b.n)});
const cmp=(a:Q,b:Q)=>a.n*b.d<b.n*a.d?-1:a.n*b.d>b.n*a.d?1:0;
const z=(a:number,b=0):Z=>({re:q(a),im:q(b)});
const za=(a:Z,b:Z):Z=>({re:add(a.re,b.re),im:add(a.im,b.im)});
const zs=(a:Z,b:Z):Z=>({re:sub(a.re,b.re),im:sub(a.im,b.im)});
const zm=(a:Z,b:Z):Z=>({re:sub(mul(a.re,b.re),mul(a.im,b.im)),im:add(mul(a.re,b.im),mul(a.im,b.re))});
function zd(a:Z,b:Z):Z{const d=add(mul(b.re,b.re),mul(b.im,b.im));return {re:div(add(mul(a.re,b.re),mul(a.im,b.im)),d),im:div(sub(mul(a.im,b.re),mul(a.re,b.im)),d)};}
function contain(a:R.Interval,v:Q){expect(a.lower===-Infinity||cmp(q(a.lower),v)<=0).toBe(true);expect(a.upper===Infinity||cmp(q(a.upper),v)>=0).toBe(true);}
const contains=(a:C.ComplexInterval,v:Z)=>{contain(a.re,v.re);contain(a.im,v.im);};
const p=(s:string)=>{const a=compileHolomorphic(s);if(!a.ok)throw new Error(a.diagnostic.message);return a.value;};
describe('independent exact checks of verified computations',()=>{
 it('converts exact rationals outward through overflow, subnormals and catastrophic cancellation',()=>{
  for(const n of [0n,1n,-1n,10n**400n,-(10n**400n),2n**1074n-1n])for(const d of [1n,3n,10n**400n,2n**1074n,2n**1075n])contain(R.rational(n,d),{n,d});
  expect(R.rational(1n,3n).lower).toBeLessThan(R.rational(1n,3n).upper);expect(()=>R.rational(1n,0n)).toThrow();
  const a=valueOf(encloseHolomorphic(p('(9007199254740993-9007199254740992)*z-1'),C.point(1)))!;contains(a.value,z(0));contains(a.derivative,z(1));
  const b=valueOf(encloseHolomorphic(p('z-0.100000000000000000000001'),C.point(.1)))!;
  contain(b.value.re,sub(q(.1),{n:100000000000000000000001n,d:10n**24n}));
  const latex=valueOf(encloseHolomorphic(p('\\frac{z}{2}-\\frac{1}{3}'),C.point(1)))!;
  contain(latex.value.re,{n:1n,d:6n});contain(latex.derivative.re,{n:1n,d:2n});
 });
 it('encloses every control value and formal derivative of independent rational formulas',()=>{
  const cases:[string,(x:Z)=>Z,(x:Z)=>Z][]=[
   ['z^3+z^2-2*z',x=>zs(za(zm(zm(x,x),x),zm(x,x)),zm(z(2),x)),x=>zs(za(zm(z(3),zm(x,x)),zm(z(2),x)),z(2))],
   ['(z^2+1)/(z+3)',x=>zd(za(zm(x,x),z(1)),za(x,z(3))),x=>zd(zs(za(zm(x,x),zm(z(6),x)),z(1)),zm(za(x,z(3)),za(x,z(3))))],
   ['(z-1)/(z+1)',x=>zd(zs(x,z(1)),za(x,z(1))),x=>zd(z(2),zm(za(x,z(1)),za(x,z(1))))],
   ['z^(-3)',x=>zd(z(1),zm(zm(x,x),x)),x=>zd(z(-3),zm(zm(x,x),zm(x,x)))],
  ];
  const X=C.rectangle(R.interval(.375,.5),R.interval(-.03125,.03125));
  for(const [source,f,derivative] of cases){const j=valueOf(encloseHolomorphic(p(source),X))!;expect(j).toBeDefined();for(const x of [.375,.4375,.5])for(const y of [-.03125,0,.03125]){contains(j.value,f(z(x,y)));contains(j.derivative,derivative(z(x,y)));}}
 });
 it('verifies an independently computed linear Krawczyk map with rational matrix entries',()=>{
  const program=p('(2+i)*z-(1-3*i)').bind(),X=C.rectangle(R.interval(-3,3),R.interval(-3,3)),c:[[number,number],[number,number]]=[[.375,.25],[-.25,.375]],r=inspectRootBox(program,X,{re:0,im:0},c);
  expect(r.status).toBe('unique-root');expect(r.proof!.criterion).toBe('krawczyk-contraction');
  expect(r.proof!.contractionUpper).toBeGreaterThanOrEqual(.125);expect(r.proof!.contractionUpper).toBeLessThan(.126);
  // Exact root (1-3i)/(2+i) = -1/5 - 7/5 i, not its rounded float.
  contain(r.enclosure!.re,{n:-1n,d:5n});contain(r.enclosure!.im,{n:-7n,d:5n});
  // Evaluate T(x) = x-C F(x) at every corner with independent exact rationals.
  const K=r.proof!.operator!;
  for(const x of [-3,3])for(const y of [-3,3]){const point=z(x,y),f=zs(zm(z(2,1),point),z(1,-3));const cr=sub(q(x),add(mul(q(.375),f.re),mul(q(.25),f.im))),ci=sub(q(y),add(mul(q(-.25),f.re),mul(q(.375),f.im)));contain(K.re,cr);contain(K.im,ci);}
 });
 it('does not infer existence from contraction alone, shrinking boxes, or exact zero residual',()=>{
  const z0=p('z-1').bind();for(const h of [.1,.01,1e-12]){const a=inspectRootBox(z0,C.rectangle(R.interval(1-h,1+h),R.interval(.01,.02)));expect(a.status).toBe('no-root');}
  for(const h of [.1,.01,1e-12,1e-150])expect(inspectRootBox(p('z^2').bind(),C.rectangle(R.interval(-h,h),R.interval(-h,h))).status).toBe('unknown');
  // The repeated root is on the edge; no unique-root or exclusion claim is allowed.
  expect(inspectRootBox(p('(z-1)^2').bind(),C.rectangle(R.interval(1,1.01),R.interval(-.01,.01))).status).toBe('unknown');
 });
});
