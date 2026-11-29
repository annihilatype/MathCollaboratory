import type { MathNode } from 'mathjs';
import { readDocument, type MathDocument, type ExpressionSource } from '../syntax/document';
import { readIntervalAst } from '../interval/syntax';
import { diagnosticOf, type MathResult, type Validation, type IntervalEvidence } from '../results';
import type { RealScope } from '../types';
import * as R from '../interval/real';
import * as C from '../interval/complex';
import * as Q from './exact';
const AD_EVIDENCE: IntervalEvidence = Object.freeze({backend:R.BACKEND, method:'outward-rounded-intervals', proofReference:'docs/verified-root-solvers-v0.6.2.md#interval-automatic-differentiation'});
export interface HolomorphicJet {
    value: C.ComplexInterval;
    derivative: C.ComplexInterval;
}
export interface BoundHolomorphic {
    document: MathDocument;
    jet: (z: C.ComplexInterval) => HolomorphicJet;
}
export interface HolomorphicProgram {
    readonly document: MathDocument;
    bind: (parameters?: RealScope, limits?: Q.ExactLimits) => BoundHolomorphic;
}
type Run = (z: C.ComplexInterval) => HolomorphicJet;
type Factory = (p: RealScope, l: Q.ExactLimits) => Run;
const cache = new WeakMap<MathDocument, HolomorphicProgram>();
export function compileHolomorphic(input: string | ExpressionSource): Validation<HolomorphicProgram> {
    const read = readDocument(typeof input === 'string' ? { text: input, notation: 'latex', role: 'mapping' } : input);
    if (!read.ok)
        return read;
    const document = read.value, old = cache.get(document);
    if (old)
        return { ok: true, value: old };
    try {
        const syntax = readIntervalAst(document);
        syntax.root.traverse(n => { if (n.type === 'FunctionNode') {
            const name = (n as Q.Node).name;
            throw new R.IntervalFailure('operation', ['Re', 're', 'Im', 'im', 'conj', 'abs', 'arg', 'Arg'].includes(name) ? 'non-holomorphic-jacobian-required' : 'unsupported-verified-derivative', `Операция ${name}: нет подтверждённой голоморфной производной; вещественный якобиан/трансцендентный backend не реализован.`);
        } });
        function build(root: MathNode): Factory {
            const n = Q.unwrap(root);
            if (!Q.hasZ(n))
                return (p, l) => { const value = Q.enclose(Q.scalar(n, syntax, p, l)); return () => ({ value: C.rectangle({ ...value.re }, { ...value.im }), derivative: C.point(0) }); };
            if (n.type === 'SymbolNode' && n.name === 'z')
                return () => z => ({ value: C.rectangle({ ...z.re }, { ...z.im }), derivative: C.point(1) });
            if (n.type === 'OperatorNode' && n.args.length === 1 && ['+', '-'].includes(n.op)) {
                const a = build(n.args[0]);
                return (p, l) => { const run = a(p, l); return z => { const A = run(z); return n.op === '-' ? { value: C.negate(A.value), derivative: C.negate(A.derivative) } : A; }; };
            }
            if (n.type === 'OperatorNode' && n.op === '^' && n.args.length === 2) {
                if (Q.hasZ(n.args[1]))
                    throw new R.IntervalFailure('operation', 'variable-root-power', 'Степень для подтверждения должна быть независимой от z.');
                const a = build(n.args[0]);
                return (p, l) => {
                    const k = Q.exponent(Q.scalar(n.args[1], syntax, p, l)), run = a(p, l);
                    return z => {
                        const A = run(z);
                        // Avoid introducing 0^0 in the derivative of z^1.
                        if (k === 1) return A;
                        const value = C.integerPower(A.value, k);
                        if (k === 0) return {value, derivative: C.point(0)};
                        // For negative k use k*a^k*a'/a, including k=-1024,
                        // without requesting an unsupported exponent -1025.
                        const chain = k < 0
                            ? C.multiply(value, C.divide(A.derivative, A.value))
                            : C.multiply(C.integerPower(A.value, k - 1), A.derivative);
                        return {value, derivative: C.multiply(C.point(k), chain)};
                    };
                };
            }
            if (n.type === 'OperatorNode' && n.args.length === 2 && ['+', '-', '*', '/'].includes(n.op)) {
                const a = build(n.args[0]), b = build(n.args[1]);
                return (p, l) => {
                    const ar = a(p, l), br = b(p, l);
                    return z => {
                        const A = ar(z), B = br(z);
                        if (n.op === '+')
                            return { value: C.add(A.value, B.value), derivative: C.add(A.derivative, B.derivative) };
                        if (n.op === '-')
                            return { value: C.subtract(A.value, B.value), derivative: C.subtract(A.derivative, B.derivative) };
                        if (n.op === '*')
                            return { value: C.multiply(A.value, B.value), derivative: C.add(C.multiply(A.derivative, B.value), C.multiply(A.value, B.derivative)) };
                        const value = C.divide(A.value, B.value);
                        return { value, derivative: C.divide(C.subtract(C.multiply(A.derivative, B.value), C.multiply(A.value, B.derivative)), C.integerPower(B.value, 2)) };
                    };
                };
            }
            throw new R.IntervalFailure('operation', 'unsupported-verified-derivative', `Не поддерживается узел ${n.type} в голоморфном AD.`);
        }
        const factory = build(syntax.root), program: HolomorphicProgram = Object.freeze({ document, bind: (parameters: RealScope = {}, limits = Q.DEFAULT_EXACT) => {
                if (!Number.isInteger(limits.maxCoefficientBits) || limits.maxCoefficientBits < 64 || limits.maxCoefficientBits > 8192)
                    throw new R.IntervalFailure('syntax', 'invalid-coefficient-limits', 'Бюджет коэффициентов должен быть целым от 64 до 8192 бит.');
                for (const name of document.parameters)
                    if (!Object.hasOwn(parameters, name) || !Number.isFinite(parameters[name]))
                        throw new R.IntervalFailure('syntax', 'missing-root-parameter', `Задайте конечный параметр ${name}.`);
                const snapshot = Object.freeze({ ...parameters });
                return { document, jet: factory(snapshot, limits) };
            } });
        cache.set(document, program);
        return { ok: true, value: program };
    }
    catch (error) {
        return { ok: false, diagnostic: diagnosticOf(error, 'operation') };
    }
}
export function encloseHolomorphic(program: HolomorphicProgram, z: C.ComplexInterval, parameters: RealScope = {}): MathResult<HolomorphicJet> {
    try {
        R.interval(z.re.lower, z.re.upper);
        R.interval(z.im.lower, z.im.upper);
        return { kind: 'interval-confirmed', enclosure: program.bind(parameters).jet(z), verification: AD_EVIDENCE, diagnostics: [] };
    }
    catch (error) {
        const reason = diagnosticOf(error, 'numeric');
        return { kind: 'uncertain', reason, diagnostics: [reason] };
    }
}
export function bindHolomorphic(program: HolomorphicProgram, parameters: RealScope = {}, limits = Q.DEFAULT_EXACT): Validation<BoundHolomorphic> { try {
    return { ok: true, value: program.bind(parameters, limits) };
}
catch (error) {
    return { ok: false, diagnostic: diagnosticOf(error) };
} }
