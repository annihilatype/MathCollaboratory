import { diagnosis } from '../diagnostics';
import type { Validation } from '../results';
import type { RootOptions } from './types';
export const DEFAULT_ROOT_OPTIONS: Readonly<RootOptions> = Object.freeze({ maxEvaluations: 20000, maxIterations: 80, maxDepth: 24, targetWidth: 1e-8, approximateTolerance: 1e-12, maxDegree: 16, maxCoefficientBits: 4096, maxAlgebraOperations: 20000 });
/** Hard caps bound each task, exact coefficient work, and per-step latency. */
export function validateRootOptions(input: Partial<RootOptions> = {}): Validation<RootOptions> {
    const bad = () => ({ ok: false as const, diagnostic: diagnosis('syntax', 'invalid-root-options', 'Недопустимые параметры решателя: см. пределы и значения по умолчанию в документации v0.6.2.') });
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !Object.hasOwn(DEFAULT_ROOT_OPTIONS, k)))
        return bad();
    const o = { ...DEFAULT_ROOT_OPTIONS, ...input };
    const integer = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi;
    if (!integer(o.maxEvaluations, 1, 50000) || !integer(o.maxIterations, 1, 200) || !integer(o.maxDepth, 0, 32) || !integer(o.maxDegree, 1, 32) || !integer(o.maxCoefficientBits, 64, 8192) || !integer(o.maxAlgebraOperations, 1, 100000) || !Number.isFinite(o.targetWidth) || o.targetWidth < 1e-300 || o.targetWidth > 1e100 || !Number.isFinite(o.approximateTolerance) || o.approximateTolerance < 1e-16 || o.approximateTolerance > 1e-2)
        return bad();
    return { ok: true, value: Object.freeze(o) };
}
