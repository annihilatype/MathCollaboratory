import type { MathNode } from 'mathjs';
import type { IntervalSyntax } from '../interval/syntax';
import type { RealScope } from '../types';
import * as R from '../interval/real';
import * as C from '../interval/complex';
export interface Rational {
    n: bigint;
    d: bigint;
}
export interface Gaussian {
    re: Rational;
    im: Rational;
}
export interface ExactLimits {
    maxCoefficientBits: number;
}
export const DEFAULT_EXACT: ExactLimits = Object.freeze({ maxCoefficientBits: 4096 });
const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; while (b) {
    const c = a % b;
    a = b;
    b = c;
} return a; };
export function rat(n: bigint, d = 1n, limit: ExactLimits = DEFAULT_EXACT): Rational {
    if (!d)
        throw new R.IntervalFailure('domain', 'exact-zero-denominator', 'Нулевой знаменатель исходного выражения.');
    if (d < 0n) {
        n = -n;
        d = -d;
    }
    const g = gcd(n, d);
    n /= g;
    d /= g;
    if ((n < 0n ? -n : n).toString(2).length > limit.maxCoefficientBits || d.toString(2).length > limit.maxCoefficientBits)
        throw new R.IntervalFailure('budget', 'coefficient-bit-budget', 'Превышен бюджет разрядности точных коэффициентов.');
    return { n, d };
}
export const qadd = (a: Rational, b: Rational, l = DEFAULT_EXACT) => rat(a.n * b.d + b.n * a.d, a.d * b.d, l);
export const qneg = (a: Rational): Rational => ({ n: -a.n, d: a.d });
export const qmul = (a: Rational, b: Rational, l = DEFAULT_EXACT) => rat(a.n * b.n, a.d * b.d, l);
export const qdiv = (a: Rational, b: Rational, l = DEFAULT_EXACT) => rat(a.n * b.d, a.d * b.n, l);
export const qabs = (a: Rational) => a.n < 0n ? qneg(a) : a;
export const qcmp = (a: Rational, b: Rational) => a.n * b.d < b.n * a.d ? -1 : a.n * b.d > b.n * a.d ? 1 : 0;
export const g = (re: bigint, im = 0n): Gaussian => ({ re: rat(re), im: rat(im) });
export const zero = (a: Gaussian) => a.re.n === 0n && a.im.n === 0n;
export const neg = (a: Gaussian): Gaussian => ({ re: qneg(a.re), im: qneg(a.im) });
export const add = (a: Gaussian, b: Gaussian, l = DEFAULT_EXACT): Gaussian => ({ re: qadd(a.re, b.re, l), im: qadd(a.im, b.im, l) });
export const subtract = (a: Gaussian, b: Gaussian, l = DEFAULT_EXACT) => add(a, neg(b), l);
export const multiply = (a: Gaussian, b: Gaussian, l = DEFAULT_EXACT): Gaussian => ({ re: qadd(qmul(a.re, b.re, l), qneg(qmul(a.im, b.im, l)), l), im: qadd(qmul(a.re, b.im, l), qmul(a.im, b.re, l), l) });
export function divide(a: Gaussian, b: Gaussian, l = DEFAULT_EXACT): Gaussian {
    const norm = qadd(qmul(b.re, b.re, l), qmul(b.im, b.im, l), l);
    return { re: qdiv(qadd(qmul(a.re, b.re, l), qmul(a.im, b.im, l), l), norm, l), im: qdiv(qadd(qmul(a.im, b.re, l), qneg(qmul(a.re, b.im, l)), l), norm, l) };
}
export function power(a: Gaussian, n: number, l = DEFAULT_EXACT): Gaussian {
    if (n === 0) {
        if (zero(a))
            throw new R.IntervalFailure('domain', 'exact-zero-power', 'Неопределённое исходное 0^0.');
        return g(1n);
    }
    if (n < 0)
        return divide(g(1n), power(a, -n, l), l);
    let r = g(1n), b = a;
    while (n) {
        if (n % 2)
            r = multiply(r, b, l);
        n = Math.floor(n / 2);
        if (n)
            b = multiply(b, b, l);
    }
    return r;
}
export function decimal(text: string, l = DEFAULT_EXACT): Rational {
    const [mantissa, exponent = '0'] = text.toLowerCase().split('e'), [whole, fraction = ''] = mantissa.split('.'), e = Number(exponent) - fraction.length;
    if (!Number.isInteger(e) || Math.abs(e) > 4096)
        throw new R.IntervalFailure('budget', 'literal-budget', 'Слишком большой порядок точного литерала.');
    return rat(BigInt((whole || '0') + fraction) * (e > 0 ? 10n ** BigInt(e) : 1n), e < 0 ? 10n ** BigInt(-e) : 1n, l);
}
export function fromNumber(x: number, l = DEFAULT_EXACT): Rational { if (!Number.isFinite(x))
    throw new R.IntervalFailure('syntax', 'root-parameter', 'Требуются конечные вещественные параметры.'); const { n, e } = R.dyadic(x); return e >= 0 ? rat(n << BigInt(e), 1n, l) : rat(n, 1n << BigInt(-e), l); }
export const enclose = (a: Gaussian): C.ComplexInterval => C.rectangle(R.rational(a.re.n, a.re.d), R.rational(a.im.n, a.im.d));
export const serialize = (a: Gaussian) => ({ re: { n: String(a.re.n), d: String(a.re.d) }, im: { n: String(a.im.n), d: String(a.im.d) } });
export type Node = MathNode & {
    content: MathNode;
    name: string;
    op: string;
    args: MathNode[];
    fn: MathNode;
};
export const unwrap = (n: MathNode): Node => n.type === 'ParenthesisNode' ? unwrap((n as Node).content) : n as Node;
export function hasZ(n: MathNode): boolean { let yes = false; n.traverse(v => { if (v.type === 'SymbolNode' && (v as Node).name === 'z')
    yes = true; }); return yes; }
export function exponent(value: Gaussian): number {
    if (value.im.n !== 0n || value.re.d !== 1n || value.re.n < -1024n || value.re.n > 1024n)
        throw new R.IntervalFailure('operation', 'root-integer-power', 'Нужна целая степень от −1024 до 1024, независимая от z.');
    return Number(value.re.n);
}
export function scalar(root: MathNode, syntax: IntervalSyntax, p: RealScope, l = DEFAULT_EXACT): Gaussian {
    const n = unwrap(root);
    if (n.type === 'SymbolNode') {
        const text = syntax.texts.get(n.name);
        if (text !== undefined)
            return { re: decimal(text, l), im: rat(0n) };
        if (n.name === 'i')
            return g(0n, 1n);
        if (n.name === 'z' || ['pi', 'e'].includes(n.name) || !Object.hasOwn(p, n.name))
            throw new R.IntervalFailure('operation', 'root-constant', 'Нужен точный алгебраический коэффициент или заданный вещественный параметр.');
        return { re: fromNumber(p[n.name], l), im: rat(0n) };
    }
    if (n.type === 'OperatorNode') {
        const a = scalar(n.args[0], syntax, p, l);
        if (n.args.length === 1 && ['+', '-'].includes(n.op))
            return n.op === '-' ? neg(a) : a;
        if (n.args.length === 2) {
            const b = scalar(n.args[1], syntax, p, l);
            if (n.op === '+')
                return add(a, b, l);
            if (n.op === '-')
                return subtract(a, b, l);
            if (n.op === '*')
                return multiply(a, b, l);
            if (n.op === '/')
                return divide(a, b, l);
            if (n.op === '^')
                return power(a, exponent(b), l);
        }
    }
    throw new R.IntervalFailure('operation', 'unsupported-root-operation', 'Точный алгебраический коэффициент не поддерживает эту операцию.');
}
