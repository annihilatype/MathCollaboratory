import type { MathNode } from 'mathjs';
import type { RealScope, ComplexCoordinate } from '../types';
import { readIntervalAst } from '../interval/syntax';
import * as R from '../interval/real';
import * as C from '../interval/complex';
import * as Q from './exact';
import type { HolomorphicProgram } from './holomorphic';
import type { RootOptions, RootBox } from './types';
export type Polynomial = Q.Gaussian[];
interface Fraction {
    numerator: Polynomial;
    denominator: Polynomial;
    guards: Polynomial[];
    guardSources: string[];
}
export interface PolynomialModel extends Fraction {
    equation: Polynomial;
    degree: number;
    rootBound: RootBox | null;
    domainRestrictions: string[];
}
export const trim = (p: Polynomial): Polynomial => { while (p.length > 1 && Q.zero(p[p.length - 1]))
    p.pop(); return p; };
export const isZero = (p: Polynomial) => p.length === 1 && Q.zero(p[0]);
/** Each yielded unit is a bounded coefficient update or AST node. */
export function* extractPolynomial(program: HolomorphicProgram, parameters: RealScope, target: ComplexCoordinate, kind: 'polynomial-roots' | 'rational-roots', options: RootOptions): Generator<void, PolynomialModel> {
    const syntax = readIntervalAst(program.document), limits = { maxCoefficientBits: options.maxCoefficientBits };
    const restriction = (n: MathNode) => `(${n.toString().replace(/\b__interval_literal_\d+\b/g, key => syntax.texts.get(key) ?? key)}) != 0`;
    function* plus(a: Polynomial, b: Polynomial, sign = 1): Generator<void, Polynomial> { const out: Polynomial = []; for (let i = 0; i < Math.max(a.length, b.length); i++) {
        yield;
        out.push(Q.add(a[i] ?? Q.g(0n), sign === 1 ? (b[i] ?? Q.g(0n)) : Q.neg(b[i] ?? Q.g(0n)), limits));
    } return trim(out); }
    function* times(a: Polynomial, b: Polynomial): Generator<void, Polynomial> {
        if (isZero(a) || isZero(b))
            return [Q.g(0n)];
        if (a.length + b.length - 2 > options.maxDegree)
            throw new R.IntervalFailure('budget', 'polynomial-degree-budget', 'Промежуточная степень превышает maxDegree.');
        const out = Array.from({ length: a.length + b.length - 1 }, () => Q.g(0n));
        for (let i = 0; i < a.length; i++)
            for (let j = 0; j < b.length; j++) {
                yield;
                out[i + j] = Q.add(out[i + j], Q.multiply(a[i], b[j], limits), limits);
            }
        return trim(out);
    }
    function* power(a: Polynomial, n: number): Generator<void, Polynomial> { let r = [Q.g(1n)]; while (n) {
        if (n % 2)
            r = yield* times(r, a);
        n = Math.floor(n / 2);
        if (n)
            a = yield* times(a, a);
    } return r; }
    function* visit(root: MathNode): Generator<void, Fraction> {
        yield;
        const n = Q.unwrap(root);
        if (!Q.hasZ(n))
            return { numerator: [Q.scalar(n, syntax, parameters, limits)], denominator: [Q.g(1n)], guards: [], guardSources: [] };
        if (n.type === 'SymbolNode' && n.name === 'z')
            return { numerator: [Q.g(0n), Q.g(1n)], denominator: [Q.g(1n)], guards: [], guardSources: [] };
        if (n.type !== 'OperatorNode')
            throw new R.IntervalFailure('operation', 'not-rational', 'Выражение не является поддерживаемой рациональной функцией.');
        const a = yield* visit(n.args[0]);
        if (n.args.length === 1 && ['+', '-'].includes(n.op))
            return { ...a, numerator: n.op === '-' ? a.numerator.map(Q.neg) : a.numerator };
        if (n.op === '^') {
            const exponent = Q.exponent(Q.scalar(n.args[1], syntax, parameters, limits)), guards = [...a.guards], guardSources = [...a.guardSources];
            if (exponent <= 0) {
                guards.push(a.numerator);
                guardSources.push(restriction(n.args[0]));
            }
            return { numerator: yield* power(exponent < 0 ? a.denominator : a.numerator, Math.abs(exponent)), denominator: yield* power(exponent < 0 ? a.numerator : a.denominator, Math.abs(exponent)), guards, guardSources };
        }
        const b = yield* visit(n.args[1]), guards = [...a.guards, ...b.guards], guardSources = [...a.guardSources, ...b.guardSources];
        if (n.op === '+' || n.op === '-')
            return { numerator: yield* plus(yield* times(a.numerator, b.denominator), yield* times(b.numerator, a.denominator), n.op === '+' ? 1 : -1), denominator: yield* times(a.denominator, b.denominator), guards, guardSources };
        if (n.op === '*')
            return { numerator: yield* times(a.numerator, b.numerator), denominator: yield* times(a.denominator, b.denominator), guards, guardSources };
        if (n.op === '/')
            return { numerator: yield* times(a.numerator, b.denominator), denominator: yield* times(a.denominator, b.numerator), guards: [...guards, b.numerator], guardSources: [...guardSources, restriction(n.args[1])] };
        throw new R.IntervalFailure('operation', 'not-rational', 'Не поддерживается операция в рациональном полиномиальном представлении.');
    }
    const fraction = yield* visit(syntax.root);
    if (kind === 'polynomial-roots' && (fraction.denominator.length > 1 || fraction.guards.some(g => g.length > 1)))
        throw new R.IntervalFailure('operation', 'not-polynomial', 'Исходное выражение имеет исключённые точки; используйте rational-roots.');
    const w: Q.Gaussian = { re: Q.fromNumber(target.re, limits), im: Q.fromNumber(target.im, limits) }, equation = yield* plus(fraction.numerator, yield* times([w], fraction.denominator), -1), degree = isZero(equation) ? -1 : equation.length - 1;
    const domainRestrictions = fraction.guardSources;
    let rootBound: RootBox | null = null;
    if (degree > 0) {
        // |a_k| <= |Re a_k|+|Im a_k| and |a_n| >= max(|Re a_n|,|Im a_n|).
        const lead = equation[degree], re = Q.qabs(lead.re), im = Q.qabs(lead.im), lower = Q.qcmp(re, im) > 0 ? re : im;
        let max = Q.rat(0n);
        for (let k = 0; k < degree; k++) {
            yield;
            const upper = Q.qadd(Q.qabs(equation[k].re), Q.qabs(equation[k].im), limits), ratio = Q.qdiv(upper, lower, limits);
            if (Q.qcmp(ratio, max) > 0)
                max = ratio;
        }
        const radius = Q.qadd(Q.rat(1n), max, limits), upper = R.rational(radius.n, radius.d).upper;
        if (Number.isFinite(upper))
            rootBound = C.rectangle(R.interval(-upper, upper), R.interval(-upper, upper));
    }
    return { ...fraction, equation, degree, rootBound, domainRestrictions };
}
/** Float64 coefficients only seed the search. They carry no root guarantee. */
export function numericalCoefficients(p: Polynomial): ComplexCoordinate[] | null {
    try {
        const lead = p[p.length - 1], values = p.map(a => Q.enclose(Q.divide(a, lead, { maxCoefficientBits: 16384 })));
        if (values.some(z => ![z.re.lower, z.re.upper, z.im.lower, z.im.upper].every(Number.isFinite)))
            return null;
        return values.map(z => ({ re: z.re.lower / 2 + z.re.upper / 2, im: z.im.lower / 2 + z.im.upper / 2 }));
    }
    catch {
        return null;
    }
}
