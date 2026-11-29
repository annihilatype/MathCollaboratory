import { diagnosis } from '../diagnostics';
import { diagnosticOf, type MathResult, type IntervalEvidence } from '../results';
import type { ComplexCoordinate } from '../types';
import * as R from '../interval/real';
import * as C from '../interval/complex';
import type { BoundHolomorphic } from './holomorphic';
import type { RootBox, RootBoxAnalysis, Matrix2 } from './types';
export const ROOT_EVIDENCE: IntervalEvidence = Object.freeze({ backend: R.BACKEND, method: 'outward-rounded-intervals', proofReference: 'docs/verified-root-solvers-v0.6.2.md#krawczyk-criteria' });
export function finiteBox(x: RootBox): boolean { return !!x && [x.re?.lower, x.re?.upper, x.im?.lower, x.im?.upper].every(Number.isFinite) && x.re.lower <= x.re.upper && x.im.lower <= x.im.upper; }
export const midpoint = (a: R.Interval) => Math.max(a.lower, Math.min(a.upper, a.lower / 2 + a.upper / 2));
export const boxWidth = (x: RootBox) => Math.max(
    R.subtract(R.interval(x.re.upper), R.interval(x.re.lower)).upper,
    R.subtract(R.interval(x.im.upper), R.interval(x.im.lower)).upper,
);
export function validMatrix(c: Matrix2): boolean { return Array.isArray(c) && c.length === 2 && c.every(row => Array.isArray(row) && row.length === 2 && row.every(Number.isFinite)); }
function preconditioner(d: C.ComplexInterval): Matrix2 | null {
    const a = midpoint(d.re), b = midpoint(d.im), s = Math.max(Math.abs(a), Math.abs(b));
    if (!s || !Number.isFinite(s))
        return null;
    const u = a / s, v = b / s, n = u * u + v * v, p = (u / n) / s, q = (v / n) / s, c: Matrix2 = [[p || 0, q || 0], [-q || 0, p || 0]];
    return validMatrix(c) ? c : null;
}
const dot = (a: readonly R.Interval[], b: readonly R.Interval[]) =>
    R.add(R.multiply(a[0], b[0]), R.multiply(a[1], b[1]));
/** At most two jets; tick is used by stepped tasks to account for each evaluation. */
export function inspectRootBox(bound: BoundHolomorphic, box: RootBox, target: ComplexCoordinate = { re: 0, im: 0 }, inverse?: Matrix2, tick: () => void = () => { }): RootBoxAnalysis {
    let evaluations = 0;
    const run = (z: RootBox) => { tick(); evaluations++; return bound.jet(z); };
    const unknown = (code: string, message: string): RootBoxAnalysis => ({ status: 'unknown', enclosure: null, diagnostics: [diagnosis('uncertain', code, message)], evaluations });
    if (!finiteBox(box) || box.re.lower === box.re.upper || box.im.lower === box.im.upper || !target || ![target.re, target.im].every(Number.isFinite) || inverse !== undefined && !validMatrix(inverse))
        return unknown('invalid-root-box', 'Для проверки нужен конечный прямоугольник положительной площади, конечная цель и матрица 2×2.');
    box = C.rectangle(R.interval(box.re.lower, box.re.upper), R.interval(box.im.lower, box.im.upper));
    if (inverse)
        inverse = inverse.map(row => row.map(v => v === 0 ? 0 : v)) as Matrix2;
    try {
        const jet = run(box), range = C.subtract(jet.value, C.point(target.re, target.im));
        if (!C.containsZero(range))
            return { status: 'no-root', enclosure: null, proof: { criterion: 'range-exclusion', verification: ROOT_EVIDENCE, box }, diagnostics: [], evaluations };
        const x = C.point(midpoint(box.re), midpoint(box.im)), center = run(x), c = inverse ?? preconditioner(center.derivative);
        if (!c)
            return unknown('singular-preconditioner', 'Не удалось построить конечную невырожденную приближённую обратную матрицу.');
        const p = c.map(row => row.map(v => R.interval(v))), det = R.subtract(R.multiply(p[0][0], p[1][1]), R.multiply(p[0][1], p[1][0]));
        if (R.containsZero(det))
            return unknown('unverified-preconditioner', 'Невырожденность выбранной матрицы не подтверждена.');
        // Cauchy–Riemann structure: J = [[Re f', -Im f'], [Im f', Re f']].
        const a = jet.derivative.re, b = jet.derivative.im;
        const j = [[a, R.negate(b)], [b, a]];
        const m = [0, 1].map(r => [0, 1].map(s =>
            R.subtract(R.interval(r === s ? 1 : 0), dot(p[r], [j[0][s], j[1][s]]))));
        const delta = [R.subtract(box.re, x.re), R.subtract(box.im, x.im)], f = C.subtract(center.value, C.point(target.re, target.im)), v = [f.re, f.im], xv = [x.re, x.im];
        // K = x0 - C F(x0) + (I - C J(X)) (X - x0).
        const k = m.map((row, r) => R.add(R.subtract(xv[r], dot(p[r], v)), dot(row, delta)));
        const operator = C.rectangle(k[0], k[1]);
        if (!finiteBox(operator))
            return unknown('krawczyk-overflow', 'Оператор Кравчика не имеет конечного ограждения binary64.');
        const q = Math.max(...m.map(row => R.add(R.absolute(row[0]), R.absolute(row[1])).upper)), intersection = C.intersection(box, operator), common = { verification: ROOT_EVIDENCE, box, operator, inverse: c, ...(Number.isFinite(q) ? { contractionUpper: q } : {}) };
        if (!intersection)
            return { status: 'no-root', enclosure: null, proof: { ...common, criterion: 'krawczyk-exclusion' }, diagnostics: [], evaluations };
        // Self-map gives existence. Only the additional contraction gives uniqueness.
        if (C.includes(box, operator))
            return { status: q < 1 ? 'unique-root' : 'exists', enclosure: intersection, proof: { ...common, criterion: q < 1 ? 'krawczyk-contraction' : 'krawczyk-self-map' }, diagnostics: [], evaluations };
        return { status: 'unknown', enclosure: intersection, diagnostics: [diagnosis('uncertain', 'krawczyk-boundary', 'Включение Кравчика не доказано: граница, недостаточная точность или несколько корней.')], evaluations };
    }
    catch (error) {
        return { status: 'unknown', enclosure: null, diagnostics: [diagnosticOf(error, 'numeric')], evaluations };
    }
}
export function verifyRootBox(bound: BoundHolomorphic, box: RootBox, target?: ComplexCoordinate, inverse?: Matrix2): MathResult<RootBoxAnalysis> {
    const result = inspectRootBox(bound, box, target, inverse);
    return result.proof ? { kind: 'interval-confirmed', enclosure: result, verification: ROOT_EVIDENCE, diagnostics: result.diagnostics } : { kind: 'uncertain', partial: result, reason: result.diagnostics[0], diagnostics: result.diagnostics };
}
